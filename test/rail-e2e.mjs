// End-to-end check of the narrow section rail in the real app: Electron with
// this folder's code against a site on the loopback — a preview of the site
// (`npm run preview` in the repository) behind a throwaway HTTPS proxy that
// answers as fire.bothub.chat (--host-resolver-rules). Pages are read over the
// DevTools protocol, menu items clicked in the main process (--inspect).
// Nothing goes to the real site; Linux only. Screenshots of both modes go to --out.
//
//   node test/rail-e2e.mjs --site http://127.0.0.1:<preview port> [--out /tmp/rail-e2e]
//
// Env: ELECTRON, APP_LD, XVFB, XVFB_LD, XVFB_CWD — as in test/account-e2e.mjs. Needs openssl.
//
// Checks: the toggle at the bottom of the rail makes the terminal's rail narrow
// and the terminal moves left with it at once (no reload); the News section
// opened next is narrow from the start; View → Narrow sidebar brings both back
// at once and its tick follows; the choice survives a restart.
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
const OUT = path.resolve(opt('--out', '') || fs.mkdtempSync(path.join(os.tmpdir(), 'rail-e2e-')));
fs.mkdirSync(OUT, { recursive: true });
const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = process.env.ELECTRON || (await import('electron')).default;
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'fire-rail-e2e-'));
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
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'rail-home-'));
const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'rail-bin-'));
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
const MEASURE = `(() => { const r = document.querySelector('.app-rail'); const tg = document.querySelector('[data-app-rail-toggle]'); const right = document.getElementById('trading') || document.body; const lab = document.querySelector('.app-rail-i span'); const on = document.querySelector('.app-rail-i.on');
  return { narrow: document.documentElement.classList.contains('app-rail-narrow'), fd: document.documentElement.classList.contains('fd-rail'), rail: r ? Math.round(r.getBoundingClientRect().width) : null,
    left: Math.round(document.getElementById('trading') ? right.getBoundingClientRect().left : parseFloat(getComputedStyle(document.body).paddingLeft)),
    toggleShown: tg ? getComputedStyle(tg).display !== 'none' : false, toggleBottom: tg ? Math.round(innerHeight - tg.getBoundingClientRect().bottom) : null,
    labels: lab ? getComputedStyle(lab).display !== 'none' : null, active: on?.dataset.appSection || null, tip: on?.title || null, mark: window.__railMark || null }; })()`;
const { t: tr } = await import(path.join(APP, 'src/i18n.js'));
async function mainEval(expr) {
  const t = (await (await fetch(`http://127.0.0.1:${INSPECT}/json/list`)).json())[0];
  return evalIn(t, `Promise.resolve(process.getBuiltinModule('module').createRequire(process.execPath)('electron')).then(({ Menu }) => { const walk = (m) => { for (const i of m.items) { if (i.label === LABEL) return i; const s = i.submenu && walk(i.submenu); if (s) return s; } return null; }; ${expr} })`);
}
const clickMenu = (key) => mainEval(`const LABEL = ${JSON.stringify(tr('ru', key))}; const i = walk(Menu.getApplicationMenu()); if (!i) return 'no item'; i.click(); return 'clicked';`);
const menuChecked = (key) => mainEval(`const LABEL = ${JSON.stringify(tr('ru', key))}; return walk(Menu.getApplicationMenu())?.checked;`);

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok });
  log(ok ? 'OK  ' : 'FAIL', name, JSON.stringify(detail));
};
const TERM = /\/ru\/app\/desktop\/trading/;
const NEWS = /\/ru\/app\/desktop\/news/;

try {
  startApp();
  let term = await waitFor(async () => {
    const t = await pageOf(TERM);
    return t && (await evalIn(t, `document.readyState === 'complete' && Boolean(document.querySelector('.app-rail'))`)) ? t : null;
  }, 'terminal', 90000);
  await sleep(6000); // the chart draws
  await evalIn(term, 'window.__railMark = "kept"');
  let m = await evalIn(term, MEASURE);
  check('wide at first start: labels, toggle at the bottom, terminal right of the rail', !m.narrow && m.fd && m.labels && m.toggleShown && m.toggleBottom < 20 && m.rail >= 70 && m.left === m.rail, m);
  await shot(term, 'terminal-wide.png');

  // The toggle at the bottom of the rail
  await evalIn(term, `document.querySelector('[data-app-rail-toggle]').click()`);
  await sleep(1200);
  m = await evalIn(term, MEASURE);
  check('toggle → narrow at once, no labels, terminal moved, no reload', m.narrow && !m.labels && m.rail < 60 && m.left === m.rail && m.mark === 'kept' && m.active === 'trading' && m.tip === 'FiRe Trading', m);
  check('View → Narrow sidebar is ticked', (await menuChecked('railNarrow')) === true, null);
  await shot(term, 'terminal-narrow.png');

  // News from the View menu: narrow from its first paint
  await clickMenu('secNews');
  const news = await waitFor(async () => {
    const t = await pageOf(NEWS);
    return t && (await evalIn(t, `document.readyState === 'complete'`)) ? t : null;
  }, 'news');
  await sleep(1500);
  m = await evalIn(news, MEASURE);
  check('News section opens narrow, active News highlighted with a tooltip', m.narrow && m.rail < 60 && m.left === m.rail && m.active === 'news' && m.tip === 'Новости', m);
  await shot(news, 'news-narrow.png');

  // View → Narrow sidebar: back to wide on both pages at once
  await clickMenu('railNarrow');
  await sleep(1200);
  const mn = await evalIn(news, MEASURE);
  term = await pageOf(TERM);
  const mt = await evalIn(term, MEASURE);
  check('menu → wide on News and on the terminal behind it, no reload', !mn.narrow && mn.labels && mn.rail >= 70 && mn.left === mn.rail && !mt.narrow && mt.left === mt.rail && mt.mark === 'kept', { mn, mt });
  check('menu tick follows', (await menuChecked('railNarrow')) === false, null);
  await shot(news, 'news-wide.png');

  // Narrow again (shortcut action through the menu), then restart: still narrow
  await clickMenu('railNarrow');
  await sleep(1000);
  await stopApp();
  const saved = JSON.parse(fs.readFileSync(path.join(home, '.config', 'BotHub FiRe', 'fire-settings.json'), 'utf8'));
  check('the choice is in the settings file', saved.railNarrow === true, { railNarrow: saved.railNarrow });
  startApp();
  term = await waitFor(async () => {
    const t = await pageOf(TERM);
    return t && (await evalIn(t, `document.readyState === 'complete' && Boolean(document.querySelector('.app-rail'))`)) ? t : null;
  }, 'terminal after restart', 90000);
  await sleep(4000);
  m = await evalIn(term, MEASURE);
  check('after a restart the rail is narrow', m.narrow && m.rail < 60 && m.left === m.rail, m);
  await shot(term, 'terminal-narrow-restart.png');
} catch (e) {
  check('run', false, String(e?.stack || e));
} finally {
  if (results.some((r) => !r.ok)) console.log(appLog.split('\n').filter((l) => !/dbus|libnotify|Fontconfig|^\s*$/.test(l)).slice(-15).join('\n'));
  await cleanup();
}
const bad = results.filter((r) => !r.ok);
log(bad.length ? `${bad.length} failed` : `all ${results.length} passed`, '— screenshots in', OUT);
process.exit(bad.length ? 1 : 0);
