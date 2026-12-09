// End-to-end check that navigation never leaves the app (0.1.6; the owner
// 09.12.2026: «← News» of a story opened the site's feed in the browser). The
// same harness as test/rail-e2e.mjs: Electron with this folder's code against a
// preview of the site behind a throwaway HTTPS proxy answering as
// fire.bothub.chat; pages over the DevTools protocol, menu items in the main
// process. The system browser is a fake xdg-open that writes what it got.
// Nothing goes to the real site; Linux only. Screenshots go to --out.
//
//   node test/nav-e2e.mjs --site http://127.0.0.1:<preview port> [--out /tmp/nav-e2e]
//
// Env: ELECTRON, APP_LD, XVFB, XVFB_LD, XVFB_CWD — as in test/account-e2e.mjs. Needs openssl.
//
// Checks: News → a story → «← News» comes back to the app feed (history back,
// the same scroll); a story → a symbol → the forum stay in the News view; a
// page of the site opened from the terminal goes over it and the terminal is
// not reloaded; a foreign source link goes to the system browser, nothing of
// our site ever does.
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
const OUT = path.resolve(opt('--out', '') || fs.mkdtempSync(path.join(os.tmpdir(), 'nav-e2e-')));
fs.mkdirSync(OUT, { recursive: true });
const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = process.env.ELECTRON || (await import('electron')).default;
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'fire-nav-e2e-'));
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
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'nav-home-'));
const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'nav-bin-'));
const OPENED = path.join(bin, 'opened.log');
fs.writeFileSync(path.join(bin, 'xdg-open'), `#!/bin/sh\necho "$1" >> '${OPENED}'\nexit 0\n`, { mode: 0o755 });
const opened = () => (fs.existsSync(OPENED) ? fs.readFileSync(OPENED, 'utf8').split('\n').filter(Boolean) : []);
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
const { t: tr } = await import(path.join(APP, 'src/i18n.js'));
async function mainEval(expr) {
  const t = (await (await fetch(`http://127.0.0.1:${INSPECT}/json/list`)).json())[0];
  return evalIn(t, `Promise.resolve(process.getBuiltinModule('module').createRequire(process.execPath)('electron')).then(({ Menu }) => { const walk = (m) => { for (const i of m.items) { if (i.label === LABEL) return i; const s = i.submenu && walk(i.submenu); if (s) return s; } return null; }; ${expr} })`);
}
const clickMenu = (key) => mainEval(`const LABEL = ${JSON.stringify(tr('ru', key))}; const i = walk(Menu.getApplicationMenu()); if (!i) return 'no item'; i.click(); return 'clicked';`);

const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok });
  log(ok ? 'OK  ' : 'FAIL', name, JSON.stringify(detail));
};
const TERM = /\/ru\/app\/desktop\/trading/;
const ours = (u) => /^https:\/\/fire\.bothub\.(chat|ru)\//.test(u);
const ready = (t) => evalIn(t, `document.readyState === 'complete'`);
// The page of the News view (the one target that is not the terminal)
const viewPage = (re) => waitFor(async () => {
  const t = (await targets()).find((x) => re.test(x.url) && !TERM.test(x.url));
  return t && (await ready(t)) ? t : null;
}, String(re));
// A click on a link of the page, as a person does it
const clickLink = (t, sel) => evalIn(t, `(() => { const a = document.querySelector(${JSON.stringify(sel)}); if (!a) return null; const h = a.href; a.click(); return h; })()`);

try {
  startApp();
  const term = await waitFor(async () => {
    const t = await pageOf(TERM);
    return t && (await evalIn(t, `document.readyState === 'complete' && Boolean(document.querySelector('.app-rail'))`)) ? t : null;
  }, 'terminal', 90000);
  await sleep(5000);
  await evalIn(term, 'window.__navMark = "kept"');

  await clickMenu('secNews');
  let feed = await viewPage(/\/ru\/app\/desktop\/news/);
  await sleep(800);
  // Scroll to the 6th story and open it
  const story = await evalIn(feed, `(() => { const a = [...document.querySelectorAll('main a[href*="/ru/news/"]')].filter((x) => !x.hash)[5]; a.scrollIntoView({ block: 'center' }); window.__feedMark = 'kept'; return a.getAttribute('href'); })()`);
  await sleep(1000); // smooth scrolling of the page
  const y0 = await evalIn(feed, 'scrollY');
  await evalIn(feed, `document.querySelector('main a[href="${story}"]').click()`);
  let page = await viewPage(new RegExp(story.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  await sleep(800);
  const back = await evalIn(page, `[...document.querySelectorAll('nav.ph-chips a')].find((a) => a.textContent.startsWith('←'))?.getAttribute('href')`);
  check('the story opens in the News view; «← News» leads to the app feed', back === '/ru/app/desktop/news', { story, back });
  await shot(page, 'story.png');
  await evalIn(page, `[...document.querySelectorAll('nav.ph-chips a')].find((a) => a.textContent.startsWith('←')).click()`);
  feed = await viewPage(/\/ru\/app\/desktop\/news$/);
  await sleep(1000);
  const y1 = await evalIn(feed, 'scrollY');
  check('«← News» → back in the app feed at the same place, nothing to the browser', y0 > 300 && Math.abs(y1 - y0) < 200 && opened().length === 0, { y0, y1, opened: opened() });
  await shot(feed, 'feed-back.png');

  // A story → a symbol → «All discussions» (the forum): all in the News view
  await evalIn(feed, `document.querySelector('main a[href="${story}"]').click()`);
  page = await viewPage(/\/ru\/news\//);
  await sleep(600);
  const sym = await clickLink(page, 'main a[href*="/ru/ticker/"]');
  if (sym) {
    page = await viewPage(/\/ru\/ticker\//);
    await sleep(800);
    check('a symbol of the story stays in the app (bare page, the rail)', (await evalIn(page, `document.documentElement.dataset.app === 'desktop' && Boolean(document.querySelector('.app-rail'))`)) === true, { sym });
    await shot(page, 'ticker.png');
  }
  await evalIn(page, 'history.back()');
  page = await viewPage(/\/ru\/news\//);
  await sleep(600);
  await evalIn(page, `[...document.querySelectorAll('nav.ph-chips a')].find((a) => /forum/.test(a.href)).click()`);
  page = await viewPage(/\/ru\/forum/);
  await sleep(600);
  check('«All discussions» — the forum in the app', (await evalIn(page, `document.documentElement.dataset.app`)) === 'desktop' && opened().length === 0, { url: page.url, opened: opened() });
  await shot(page, 'forum.png');

  // From the terminal: a page of the site goes over it, the terminal stays
  await clickMenu('secTrading');
  await sleep(800);
  await evalIn(term, `(() => { const a = document.createElement('a'); a.href = '/ru/blogs'; document.body.append(a); a.click(); })()`);
  page = await viewPage(/\/ru\/blogs$/);
  await sleep(800);
  const kept = await evalIn(await pageOf(TERM), 'window.__navMark');
  check('a site page from the terminal — over it, the terminal not reloaded', kept === 'kept' && opened().length === 0, { kept, url: page.url });
  await shot(page, 'blogs-over-terminal.png');

  // A foreign source — the system browser; still nothing of ours there
  await evalIn(page, `(() => { const a = document.createElement('a'); a.href = 'https://example.com/source'; a.target = '_blank'; a.rel = 'noopener'; document.body.append(a); a.click(); })()`);
  await sleep(1500);
  const got = opened();
  check('a foreign link — the system browser; our site — never', got.includes('https://example.com/source') && !got.some(ours), { opened: got });
} catch (e) {
  check('run', false, String(e?.stack || e));
} finally {
  if (results.some((r) => !r.ok)) console.log(appLog.split('\n').filter((l) => !/dbus|libnotify|Fontconfig|^\s*$/.test(l)).slice(-15).join('\n'));
  await cleanup();
}
const bad = results.filter((r) => !r.ok);
log(bad.length ? `${bad.length} failed` : `all ${results.length} passed`, '— screenshots in', OUT);
process.exit(bad.length ? 1 : 0);
