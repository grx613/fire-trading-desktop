// End-to-end check of the «Update to X» button at the bottom of the section
// rail in the real app (README, «Обновления — одной кнопкой» → «Кнопка на
// полосе разделов»): Electron with this folder's code against a preview of the
// site behind a throwaway HTTPS proxy that answers as fire.bothub.chat — the
// same harness as rail-e2e.mjs. The update is not downloaded: the script emits
// electron-updater's «update-downloaded» in the main process (--inspect) and
// stubs quitAndInstall, so nothing is installed and nothing leaves the loopback.
//
//   node test/update-e2e.mjs --site http://127.0.0.1:<preview port> [--out /tmp/update-e2e]
//
// Env: ELECTRON, APP_LD, XVFB, XVFB_LD, XVFB_CWD — as in test/account-e2e.mjs. Needs openssl.
//
// Checks: no button while there is nothing to update; «update downloaded» →
// the button appears at once on the open terminal (no reload), at the bottom
// above the toggle, with the menu item next to it; a section opened later has
// it from the start; narrow rail — the icon only; a script's .click() does
// nothing, a real press takes the menu item's path (quitAndInstall).
import https from 'node:https';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const SITE = new URL(opt('--site', 'http://127.0.0.1:3177'));
const OUT = path.resolve(opt('--out', '') || fs.mkdtempSync(path.join(os.tmpdir(), 'update-e2e-')));
fs.mkdirSync(OUT, { recursive: true });
const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = process.env.ELECTRON || (await import('electron')).default;
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'fire-update-e2e-'));
if (spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${DIR}/key.pem`, '-out', `${DIR}/cert.pem`, '-days', '1', '-subj', '/CN=fire.bothub.chat', '-addext', 'subjectAltName=DNS:fire.bothub.chat'], { stdio: 'ignore' }).status !== 0) {
  console.error('openssl is needed');
  process.exit(2);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// ---------- the site: HTTPS proxy to the preview ----------
const proxy = https.createServer({ key: fs.readFileSync(`${DIR}/key.pem`), cert: fs.readFileSync(`${DIR}/cert.pem`) }, (req, res) => {
  const up = http.request({ host: SITE.hostname, port: SITE.port, path: req.url, method: req.method, headers: { ...req.headers, host: `${SITE.hostname}:${SITE.port}` } }, (r) => {
    res.writeHead(r.statusCode, r.headers);
    r.pipe(res);
  });
  up.on('error', () => res.writeHead(502).end());
  req.pipe(up);
});
await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
const PORT = proxy.address().port;

// ---------- the app ----------
let display = 95;
while (fs.existsSync(`/tmp/.X11-unix/X${display}`)) display++;
const xvfb = spawn(process.env.XVFB || 'Xvfb', [`:${display}`, '-screen', '0', '1440x900x24', '-nolisten', 'tcp'], {
  cwd: process.env.XVFB_CWD || process.cwd(),
  stdio: 'ignore',
  env: { ...process.env, ...(process.env.XVFB_LD ? { LD_LIBRARY_PATH: process.env.XVFB_LD } : {}) },
});
for (let i = 0; i < 50 && !fs.existsSync(`/tmp/.X11-unix/X${display}`); i++) await sleep(100);
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'update-home-'));
const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'update-bin-'));
fs.writeFileSync(path.join(bin, 'xdg-open'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
const CDP = 9300 + Math.floor(Math.random() * 500);
const INSPECT = CDP + 600;
let app = null;
let appLog = '';
function startApp() {
  appLog = '';
  app = spawn(ELECTRON, [`--inspect=${INSPECT}`, '--no-sandbox', `--host-resolver-rules=MAP fire.bothub.chat 127.0.0.1:${PORT}`, '--ignore-certificate-errors', `--remote-debugging-port=${CDP}`, APP], {
    env: { PATH: `${bin}:${process.env.PATH}`, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), DISPLAY: `:${display}`, LANG: 'ru_RU.UTF-8', LANGUAGE: 'ru', ELECTRON_DISABLE_SECURITY_WARNINGS: '1', FIRE_DESKTOP_CHECK: '1', ...(process.env.APP_LD ? { LD_LIBRARY_PATH: process.env.APP_LD } : {}) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  app.stdout.on('data', (d) => (appLog += d));
  app.stderr.on('data', (d) => (appLog += d));
}
async function stopApp() {
  if (!app) return;
  const done = new Promise((r) => app.once('exit', r));
  app.kill('SIGTERM');
  await Promise.race([done, sleep(5000)]);
  try {
    app.kill('SIGKILL');
  } catch {}
  app = null;
}
const cleanup = async () => {
  await stopApp();
  try {
    xvfb.kill('SIGTERM');
  } catch {}
  proxy.close();
  fs.rmSync(home, { recursive: true, force: true });
  fs.rmSync(bin, { recursive: true, force: true });
  fs.rmSync(DIR, { recursive: true, force: true });
};

// ---------- CDP ----------
const targets = async () => {
  for (let i = 0; i < 100; i++) {
    try {
      return (await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json()).filter((t) => t.type === 'page');
    } catch {
      await sleep(200);
    }
  }
  throw new Error('no CDP');
};
async function cdp(t, method, params = {}) {
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
  const res = await new Promise((r) => {
    ws.onmessage = (m) => r(JSON.parse(m.data));
    ws.send(JSON.stringify({ id: 1, method, params }));
  });
  ws.close();
  return res.result;
}
const evalIn = async (t, expr) => (await cdp(t, 'Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }))?.result?.value;
const shot = async (t, name) => {
  const r = await cdp(t, 'Page.captureScreenshot', { format: 'png' });
  const f = path.join(OUT, name);
  fs.writeFileSync(f, Buffer.from(r.data, 'base64'));
  log('shot', f);
};
const pageOf = async (re) => (await targets()).find((t) => re.test(t.url));
const waitFor = async (fn, what, ms = 30000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const v = await fn().catch(() => null);
    if (v) return v;
    await sleep(300);
  }
  throw new Error(`timeout: ${what}`);
};
// The rail and what lies right of it, as the page sees them
const { t: tr } = await import(path.join(APP, 'src/i18n.js'));
async function mainEval(expr) {
  const t = (await (await fetch(`http://127.0.0.1:${INSPECT}/json/list`)).json())[0];
  return evalIn(t, `Promise.resolve(process.getBuiltinModule('module').createRequire(process.execPath)('electron')).then(({ Menu }) => { const walk = (m) => { for (const i of m.items) { if (i.label === LABEL) return i; const s = i.submenu && walk(i.submenu); if (s) return s; } return null; }; ${expr} })`);
}
const clickMenu = (key) => mainEval(`const LABEL = ${JSON.stringify(tr('ru', key))}; const i = walk(Menu.getApplicationMenu()); if (!i) return 'no item'; i.click(); return 'clicked';`);
// Any expression in the main process, with `req` — require from the app's folder
async function mainRun(expr) {
  const t = (await (await fetch(`http://127.0.0.1:${INSPECT}/json/list`)).json())[0];
  return evalIn(t, `(async () => { const req = process.getBuiltinModule('module').createRequire(${JSON.stringify(path.join(APP, 'package.json'))}); ${expr} })()`);
}
const menuHas = (label) => mainEval(`const LABEL = ${JSON.stringify(label)}; return Boolean(walk(Menu.getApplicationMenu()));`);
// A real press — the browser's own input, isTrusted
async function press(t, sel) {
  const r = await evalIn(t, `(() => { const b = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; })()`);
  for (const type of ['mousePressed', 'mouseReleased']) await cdp(t, 'Input.dispatchMouseEvent', { type, x: r.x, y: r.y, button: 'left', clickCount: 1 });
}

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok });
  log(ok ? 'OK  ' : 'FAIL', name, JSON.stringify(detail));
};
const TERM = /\/ru\/app\/desktop\/trading/;
const NEWS = /\/ru\/app\/desktop\/news/;
const V = '9.9.9';
const BUTTON = `(() => { const b = document.querySelector('[data-app-update]'); const tg = document.querySelector('[data-app-rail-toggle]'); if (!b) return { slot: false };
  const r = b.getBoundingClientRect(); const s = getComputedStyle(b); const lab = b.querySelector('.app-rail-upd-t');
  return { slot: true, shown: !b.hidden && s.display !== 'none', text: lab?.textContent || '', labelShown: lab ? getComputedStyle(lab).display !== 'none' : null, v: b.querySelector('.app-rail-upd-v')?.textContent || '',
    title: b.title, kind: b.dataset.kind || null, w: Math.round(r.width), aboveToggle: tg ? Math.round(tg.getBoundingClientRect().top - r.bottom) : null,
    rail: Math.round(document.querySelector('.app-rail').getBoundingClientRect().width), mark: window.__updMark || null }; })()`;

try {
  startApp();
  let term = await waitFor(async () => {
    const t = await pageOf(TERM);
    return t && (await evalIn(t, `document.readyState === 'complete' && Boolean(document.querySelector('.app-rail'))`)) ? t : null;
  }, 'terminal', 90000);
  await sleep(5000);
  await evalIn(term, 'window.__updMark = "kept"');
  let b = await evalIn(term, BUTTON);
  check('nothing to update — the slot is there and hidden', b.slot && !b.shown, b);

  // The update «downloaded»; the install is stubbed
  const emitted = await mainRun(`const au = req('electron-updater').autoUpdater; au.quitAndInstall = () => { globalThis.__updPressed = (globalThis.__updPressed || 0) + 1; }; au.emit('update-downloaded', { version: '${V}' }); return 'ok';`);
  await sleep(800);
  b = await evalIn(term, BUTTON);
  check('downloaded → the button on the open terminal at once, no reload', emitted === 'ok' && b.shown && b.text === 'Обновить' && b.v === V && b.kind === 'ready' && b.title === tr('ru', 'updateTo', { v: V }) && b.mark === 'kept', b);
  check('at the bottom, right above the toggle, within the rail', b.aboveToggle >= 0 && b.aboveToggle <= 8 && b.w < b.rail, b);
  check('the menu item is there too', (await menuHas(tr('ru', 'updateTo', { v: V }))) === true, null);
  await shot(term, 'terminal-update.png');

  // A section opened after: the button from the start
  await clickMenu('secNews');
  const news = await waitFor(async () => {
    const t = await pageOf(NEWS);
    return t && (await evalIn(t, `document.readyState === 'complete'`)) ? t : null;
  }, 'news');
  await sleep(1200);
  b = await evalIn(news, BUTTON);
  check('News opened later — the button is there', b.shown && b.v === V && b.text === 'Обновить', b);

  // Narrow rail: the icon only
  await evalIn(news, `document.querySelector('[data-app-rail-toggle]').click()`);
  await sleep(1000);
  b = await evalIn(news, BUTTON);
  check('narrow rail — icon only, fits', b.shown && b.labelShown === false && b.w < b.rail && b.rail < 60, b);
  await shot(news, 'news-narrow-update.png');

  // A script's click does nothing; a real press restarts into the update
  await evalIn(news, `document.querySelector('[data-app-update]').click()`);
  await sleep(500);
  check('a script’s .click() does nothing', !(await mainRun('return globalThis.__updPressed || 0;')), null);
  await press(news, '[data-app-update]');
  await sleep(800);
  check('a real press → quitAndInstall, as the menu item', (await mainRun('return globalThis.__updPressed || 0;')) === 1, null);
} catch (e) {
  check('run', false, String(e?.stack || e));
} finally {
  if (results.some((r) => !r.ok)) console.log(appLog.split('\n').filter((l) => !/dbus|libnotify|Fontconfig|^\s*$/.test(l)).slice(-15).join('\n'));
  await cleanup();
}
const bad = results.filter((r) => !r.ok);
log(bad.length ? `${bad.length} failed` : `all ${results.length} passed`, '— screenshots in', OUT);
process.exit(bad.length ? 1 : 0);
