// End-to-end check of signing in and out in the real app (src/account-sync.js):
// Electron with this folder's code against a fake site on the loopback
// (--host-resolver-rules maps our host to it, a throwaway certificate), the
// «system browser» — a fake xdg-open that the script answers itself, the pages
// read and driven over the DevTools protocol, menu items clicked in the main
// process (--inspect). Nothing goes to the real site; Linux only.
//
//   node test/account-e2e.mjs
//
// Env: ELECTRON — the Electron binary (default: the electron package of this
// folder), APP_LD — extra libraries for it on a headless server without
// GTK/CUPS; XVFB, XVFB_LD, XVFB_CWD — as in test/smoke-linux.mjs. Needs openssl.
//
// Scenarios (the bug of 0.1.3: after the browser sign-in «Me» kept showing the
// sign-in page): A — «Me» as a guest → Google → browser → «Me» signed in and in
// front, the terminal signed in; B — the site's «Log out» on «Me»; C — sign-in
// in the window, the page where it happened is not loaded twice; D — the
// terminal's sign-in page → the terminal it was going to; E — menu «Sign out»;
// F — menu «Sign in with the browser» with «Me» in front; G — «Log out on other
// devices» on «Me»; H — «Log out everywhere, here too»; I, J — the same «Log
// out» and «everywhere» the way the site sends them in the app window (fetch
// with redirect: 'manual', then «Me»: works in 0.1.2/0.1.3 too, where the window
// rules sent the form to the system browser). Every logout: the system browser
// is not opened.
import https from 'node:https';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const APP = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = process.env.ELECTRON || (await import('electron')).default;
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'fire-account-e2e-'));
if (spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${DIR}/key.pem`, '-out', `${DIR}/cert.pem`, '-days', '1', '-subj', '/CN=fire.bothub.chat', '-addext', 'subjectAltName=DNS:fire.bothub.chat'], { stdio: 'ignore' }).status !== 0) {
  console.error('openssl is needed');
  process.exit(2);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// ---------- fake site ----------
const SESSION = 'k1abc.0.zz.sig';
const SESSION2 = 'k1abc.1.zz.sig'; // the next generation: «Log out on other devices» keeps this device in
const hits = [];
const signed = (req) => /(?:^|;\s*)bd_session=k1abc/.test(req.headers.cookie || '');
const page = (title, req) => `<!doctype html><html><head><title>${title}</title></head><body><h1 id="t">${title}</h1><p id="s">${signed(req) ? 'SIGNED' : 'GUEST'}</p></body></html>`;
const site = https.createServer({ key: fs.readFileSync(`${DIR}/key.pem`), cert: fs.readFileSync(`${DIR}/cert.pem`) }, (req, res) => {
  const u = new URL(req.url, 'https://fire.bothub.chat');
  hits.push(`${req.method} ${u.pathname}${u.search} ${signed(req) ? 'S' : 'G'}`);
  const html = (t) => res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(page(t, req));
  const p = u.pathname;
  if (p === '/api/app/login' && req.method === 'POST') return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true, cookie: 'bd_session', session: SESSION, maxAge: 3600, nick: 'tester' }));
  if (p === '/api/app/me') return res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ nick: signed(req) ? 'tester' : '' }));
  if (p.startsWith('/api/')) return res.writeHead(200, { 'Content-Type': 'application/json' }).end('{}');
  if (p === '/ru/logout' && req.method === 'POST') return res.writeHead(303, { Location: '/ru', 'Set-Cookie': 'bd_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' }).end();
  if (p === '/ru/me/logout-all' && req.method === 'POST') {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      const all = new URLSearchParams(body).get('mode') === 'all';
      hits.push(`  mode=${all ? 'all' : 'others'}`);
      res.writeHead(303, all ? { Location: '/ru', 'Set-Cookie': 'bd_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' } : { Location: '/ru/me?ok=logout-all#me-sessions', 'Set-Cookie': `bd_session=${SESSION2}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=3600` }).end();
    });
    return;
  }
  if (p === '/ru/login' && req.method === 'POST') return res.writeHead(303, { Location: u.searchParams.get('next') ? `/ru${u.searchParams.get('next')}` : '/ru', 'Set-Cookie': `bd_session=${SESSION}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=3600` }).end();
  if (p === '/ru/me') return signed(req) ? html('ME') : res.writeHead(302, { Location: '/ru/login?next=%2Fme' }).end();
  if (p === '/ru/login') return html('LOGIN');
  if (p === '/ru/app/desktop/trading') return html('TERMINAL');
  if (p === '/ru/app/desktop/news') return html('NEWS');
  if (p === '/ru/alerts') return html('ALERTS');
  if (p === '/ru') return html('SITEHOME');
  return html('OTHER');
});
await new Promise((r) => site.listen(0, '127.0.0.1', r));
const PORT = site.address().port;

// ---------- the browser ----------
const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'dlr-bin-'));
const opened = path.join(bin, 'opened.txt');
fs.writeFileSync(path.join(bin, 'xdg-open'), `#!/bin/sh\necho "$1" >> ${opened}\n`, { mode: 0o755 });
const nextOpened = async (n) => {
  for (let i = 0; i < 100; i++) {
    const lines = fs.existsSync(opened) ? fs.readFileSync(opened, 'utf8').trim().split('\n').filter(Boolean) : [];
    if (lines.length >= n) return lines[n - 1];
    await sleep(100);
  }
  throw new Error('browser was not opened');
};
const openedCount = () => (fs.existsSync(opened) ? fs.readFileSync(opened, 'utf8').trim().split('\n').filter(Boolean).length : 0);
const CODE = 'C'.repeat(43);
async function browserReturns(n) {
  const u = new URL(await nextOpened(n));
  const back = `${u.searchParams.get('redirect')}?code=${CODE}&state=${encodeURIComponent(u.searchParams.get('state'))}`;
  const r = await fetch(back);
  return r.status;
}

// ---------- the app ----------
let display = 95;
while (fs.existsSync(`/tmp/.X11-unix/X${display}`)) display++;
const xvfb = spawn(process.env.XVFB || 'Xvfb', [`:${display}`, '-screen', '0', '1440x900x24', '-nolisten', 'tcp'], {
  cwd: process.env.XVFB_CWD || process.cwd(),
  stdio: 'ignore',
  env: { ...process.env, ...(process.env.XVFB_LD ? { LD_LIBRARY_PATH: process.env.XVFB_LD } : {}) },
});
for (let i = 0; i < 50 && !fs.existsSync(`/tmp/.X11-unix/X${display}`); i++) await sleep(100);
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dlr-home-'));
const CDP = 9300 + Math.floor(Math.random() * 500);
const INSPECT = CDP + 600;
const app = spawn(ELECTRON, [`--inspect=${INSPECT}`, '--no-sandbox', `--host-resolver-rules=MAP fire.bothub.chat 127.0.0.1:${PORT}`, '--ignore-certificate-errors', `--remote-debugging-port=${CDP}`, APP], {
  env: { PATH: `${bin}:${process.env.PATH}`, HOME: home, XDG_CONFIG_HOME: path.join(home, '.config'), DISPLAY: `:${display}`, LANG: 'ru_RU.UTF-8', LANGUAGE: 'ru', ELECTRON_DISABLE_SECURITY_WARNINGS: '1', ...(process.env.APP_LD ? { LD_LIBRARY_PATH: process.env.APP_LD } : {}) },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let appLog = '';
app.stdout.on('data', (d) => (appLog += d));
app.stderr.on('data', (d) => (appLog += d));
const cleanup = () => {
  try { app.kill('SIGKILL'); } catch {}
  try { xvfb.kill('SIGTERM'); } catch {}
  site.close();
  fs.rmSync(home, { recursive: true, force: true });
  fs.rmSync(bin, { recursive: true, force: true });
};
process.on('exit', () => fs.rmSync(DIR, { recursive: true, force: true }));

// ---------- CDP ----------
const targets = async () => {
  for (let i = 0; i < 50; i++) {
    try {
      return (await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json()).filter((t) => t.type === 'page');
    } catch {
      await sleep(200);
    }
  }
  throw new Error('no CDP');
};
async function evalIn(t, expr) {
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
  const res = await new Promise((r) => {
    ws.onmessage = (m) => r(JSON.parse(m.data));
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, returnByValue: true, awaitPromise: true } }));
  });
  ws.close();
  return res.result?.result?.value;
}
const state = async () => {
  const out = [];
  for (const t of await targets()) {
    if (!t.url.startsWith('https://fire.bothub.chat/')) continue;
    out.push({ url: t.url.replace('https://fire.bothub.chat', ''), ...(await evalIn(t, '({ title: document.getElementById("t")?.textContent, who: document.getElementById("s")?.textContent, vis: document.visibilityState })').catch(() => ({}))) });
  }
  return out.sort((a, b) => a.url.localeCompare(b.url));
};
const byTitle = async (title) => {
  for (const t of await targets()) if ((await evalIn(t, 'document.getElementById("t")?.textContent').catch(() => null)) === title) return t;
  return null;
};
const waitFor = async (fn, what, ms = 15000) => {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < ms) {
    last = await state();
    if (fn(last)) return last;
    await sleep(250);
  }
  throw new Error(`${what}: ${JSON.stringify(last)}`);
};
// The main process (menus): click a menu item by its label
const { t: tr } = await import(path.join(APP, 'src/i18n.js'));
async function clickMenu(key) {
  const t = (await (await fetch(`http://127.0.0.1:${INSPECT}/json/list`)).json())[0];
  const label = tr('ru', key);
  return evalIn(t, `Promise.resolve(process.getBuiltinModule('module').createRequire(process.execPath)('electron')).then(({ Menu }) => { const walk = (m) => { for (const i of m.items) { if (i.label === ${JSON.stringify(label)}) return i; const s = i.submenu && walk(i.submenu); if (s) return s; } return null; }; const i = walk(Menu.getApplicationMenu()); if (!i) return 'no item'; i.click(); return 'clicked'; })`);
}
const results = [];
const check = (name, ok, detail) => {
  results.push({ name, ok });
  log(ok ? 'OK  ' : 'FAIL', name, ok ? '' : JSON.stringify(detail));
};

try {
  await waitFor((s) => s.some((p) => p.title === 'TERMINAL'), 'terminal', 30000);
  // A. Guest presses «Me» (from the terminal's rail): the section → /me → the sign-in page
  await evalIn(await byTitle('TERMINAL'), 'location.href = "/ru/me"');
  await waitFor((s) => s.some((p) => p.title === 'LOGIN' && p.url.startsWith('/ru/login?next=')), 'me → login');
  // Google button on that page → the system browser
  await evalIn(await byTitle('LOGIN'), 'location.href = "/ru/login/google"');
  const st = await browserReturns(1);
  let s = await waitFor((s) => s.some((p) => p.title === 'ME' && p.who === 'SIGNED'), 'me signed in').catch((e) => (check('A: «Me» shows the account after the browser sign-in', false, String(e)), null));
  if (s) {
    const term = s.find((p) => p.title === 'TERMINAL');
    const me = s.find((p) => p.title === 'ME');
    check('A: «Me» shows the account after the browser sign-in', st === 200 && me?.url === '/ru/me', s);
    check('A: the terminal is drawn signed in too', term?.who === 'SIGNED', s);
    check('A: «Me» stays in front', me?.vis === 'visible' && term?.vis !== 'visible', s);
  }
  // B. The site's «Log out» on «Me»: «Me» stays a section (sign-in page), the terminal — guest
  hits.length = 0;
  let browserN = openedCount();
  await evalIn(await byTitle('ME'), 'const f = document.createElement("form"); f.method = "post"; f.action = "/ru/logout"; document.body.append(f); f.submit(); 1');
  s = await waitFor((s) => s.some((p) => p.title === 'TERMINAL' && p.who === 'GUEST') && s.some((p) => p.title === 'LOGIN'), 'logout').catch((e) => (check('B: the site’s «Log out» — terminal guest, «Me» → sign-in page', false, String(e)), null));
  if (s) check('B: the site’s «Log out» — terminal guest, «Me» → sign-in page', !s.some((p) => p.title === 'SITEHOME') && s.filter((p) => p.title === 'TERMINAL').length === 1, s);
  check('B: «Log out» does not open the system browser', openedCount() === browserN && hits.some((h) => h.startsWith('POST /ru/logout ')), { opened: openedCount() - browserN, hits });
  hits.length = 0;
  // C. Sign-in in the window: the form on the sign-in page of «Me» (phrase)
  await evalIn(await byTitle('LOGIN'), 'const f = document.createElement("form"); f.method = "post"; f.action = "/ru/login?next=/me"; document.body.append(f); f.submit(); 1');
  s = await waitFor((s) => s.some((p) => p.title === 'ME' && p.who === 'SIGNED') && s.some((p) => p.title === 'TERMINAL' && p.who === 'SIGNED'), 'in-window sign-in').catch((e) => (check('C: sign-in in the window — terminal follows', false, String(e)), null));
  if (s) check('C: sign-in in the window — terminal follows', true, s);
  await sleep(1500);
  const meLoads = hits.filter((h) => h.startsWith('GET /ru/me ')).length;
  check('C: the page where the sign-in happened is not loaded twice', meLoads <= 1, hits);
  // D. Back to the terminal, sign out by the site from «Me» again, then sign in from the terminal's sign-in page (Google) —
  //    the terminal goes where its sign-in page was taking it
  await evalIn(await byTitle('ME'), 'const f = document.createElement("form"); f.method = "post"; f.action = "/ru/logout"; document.body.append(f); f.submit(); 1');
  await waitFor((s) => s.some((p) => p.title === 'TERMINAL' && p.who === 'GUEST'), 'logout 2');
  await evalIn(await byTitle('LOGIN'), 'location.href = "/ru/app/desktop/trading"'); // «Me» view → the terminal (hides the section)
  await sleep(800);
  await evalIn(await byTitle('TERMINAL'), 'location.href = "/ru/login?next=%2Fru%2Fapp%2Fdesktop%2Ftrading%3Fs%3DSBER"');
  await waitFor((s) => s.some((p) => p.url.startsWith('/ru/login?next=%2Fru%2Fapp') && p.vis === 'visible'), 'terminal on sign-in page');
  await evalIn((await targets()).find((t) => t.url.includes('/ru/login?next=%2Fru%2Fapp')), 'location.href = "/ru/auth/google"');
  await browserReturns(2);
  s = await waitFor((s) => s.some((p) => p.url === '/ru/app/desktop/trading?s=SBER' && p.who === 'SIGNED'), 'terminal back').catch((e) => (check('D: terminal sign-in page → the terminal it was going to', false, String(e)), null));
  if (s) check('D: terminal sign-in page → the terminal it was going to; «Me» signed in behind', s.some((p) => p.title === 'ME' && p.who === 'SIGNED' && p.vis !== 'visible'), s);
  // E. Menu «Account → Sign out»: everything guest, «Me» in front stays «Me» (→ sign-in page)
  log('menu signOut:', await clickMenu('signOut'));
  s = await waitFor((s) => s.some((p) => p.title === 'TERMINAL' && p.who === 'GUEST') && s.some((p) => p.title === 'LOGIN' && p.url === '/ru/login?next=%2Fme'), 'menu logout').catch((e) => (check('E: menu «Sign out» — terminal and «Me» guest', false, String(e)), null));
  if (s) check('E: menu «Sign out» — terminal and «Me» guest', true, s);
  // F. «Me» in front, menu «Account → Sign in with the browser»: back to «Me», signed in
  await evalIn(await byTitle('TERMINAL'), 'location.href = "/ru/me"');
  await waitFor((s) => s.some((p) => p.title === 'LOGIN' && p.vis === 'visible' && p.url === '/ru/login?next=%2Fme'), 'me in front');
  log('menu signInBrowser:', await clickMenu('signInBrowser'));
  await browserReturns(3);
  s = await waitFor((s) => s.some((p) => p.title === 'ME' && p.who === 'SIGNED' && p.vis === 'visible'), 'menu login').catch((e) => (check('F: menu «Sign in with the browser» — «Me» in front, signed in', false, String(e)), null));
  if (s) check('F: menu «Sign in with the browser» — «Me» in front, signed in', s.some((p) => p.title === 'TERMINAL' && p.who === 'SIGNED' && p.vis !== 'visible'), s);
  // The two buttons of «Log out on all devices» on «Me» (one form, the button's mode)
  const postForm = (action, mode) => `const f = document.createElement("form"); f.method = "post"; f.action = ${JSON.stringify(action)}; ${mode ? `const b = document.createElement("button"); b.name = "mode"; b.value = ${JSON.stringify(mode)}; f.append(b); document.body.append(f); f.requestSubmit(b);` : 'document.body.append(f); f.submit();'} 1`;
  // The way the site sends them in the app window (a request, then «Me»)
  const postFetch = (action, mode, next) => `fetch(${JSON.stringify(action)}, { method: "POST", body: new URLSearchParams(${JSON.stringify(mode ? { mode } : {})}), credentials: "same-origin", redirect: "manual" }).then(() => { location.replace(${JSON.stringify(next)}); return 1; })`;
  // G. «Log out on other devices»: «Me» stays, signed in (a new generation of the cookie), the browser is not opened
  hits.length = 0;
  browserN = openedCount();
  await evalIn(await byTitle('ME'), postForm('/ru/me/logout-all', 'others'));
  s = await waitFor((s) => s.some((p) => p.url.startsWith('/ru/me?ok=logout-all') && p.who === 'SIGNED' && p.vis === 'visible'), 'logout others').catch((e) => (check('G: «Log out on other devices» — «Me» stays, signed in', false, String(e)), null));
  if (s) check('G: «Log out on other devices» — «Me» stays, signed in', s.some((p) => p.title === 'TERMINAL' && p.who === 'SIGNED'), s);
  check('G: the server got mode=others; the browser is not opened', openedCount() === browserN && hits.includes('  mode=others'), { opened: openedCount() - browserN, hits });
  // H. «Log out everywhere, here too»: terminal guest, «Me» → sign-in page (not the site's home, not a second terminal)
  hits.length = 0;
  browserN = openedCount();
  await evalIn(await byTitle('ME'), postForm('/ru/me/logout-all', 'all'));
  s = await waitFor((s) => s.some((p) => p.title === 'TERMINAL' && p.who === 'GUEST') && s.some((p) => p.title === 'LOGIN' && p.vis === 'visible'), 'logout all').catch((e) => (check('H: «Log out everywhere, here too» — terminal guest, «Me» → sign-in page', false, String(e)), null));
  if (s) check('H: «Log out everywhere, here too» — terminal guest, «Me» → sign-in page', !s.some((p) => p.title === 'SITEHOME') && s.filter((p) => p.title === 'TERMINAL').length === 1, s);
  check('H: the server got mode=all; the browser is not opened', openedCount() === browserN && hits.includes('  mode=all'), { opened: openedCount() - browserN, hits });
  // I. «Log out» the app-window way (fetch, then «Me»)
  browserN = openedCount();
  log('menu signInBrowser:', await clickMenu('signInBrowser'));
  await browserReturns(browserN + 1);
  await waitFor((s) => s.some((p) => p.title === 'ME' && p.who === 'SIGNED' && p.vis === 'visible'), 'signed in for I');
  hits.length = 0;
  browserN = openedCount();
  await evalIn(await byTitle('ME'), postFetch('/ru/logout', null, '/ru/me'));
  s = await waitFor((s) => s.some((p) => p.title === 'TERMINAL' && p.who === 'GUEST') && s.some((p) => p.title === 'LOGIN' && p.vis === 'visible'), 'fetch logout').catch((e) => (check('I: «Log out» by fetch — terminal guest, «Me» → sign-in page', false, String(e)), null));
  if (s) check('I: «Log out» by fetch — terminal guest, «Me» → sign-in page', !s.some((p) => p.title === 'SITEHOME') && s.filter((p) => p.title === 'TERMINAL').length === 1, s);
  check('I: the server got the POST; the browser is not opened', openedCount() === browserN && hits.some((h) => h.startsWith('POST /ru/logout ')), { opened: openedCount() - browserN, hits });
  // J. «Log out everywhere, here too» the app-window way
  browserN = openedCount();
  log('menu signInBrowser:', await clickMenu('signInBrowser'));
  await browserReturns(browserN + 1);
  await waitFor((s) => s.some((p) => p.title === 'ME' && p.who === 'SIGNED' && p.vis === 'visible'), 'signed in for J');
  hits.length = 0;
  browserN = openedCount();
  await evalIn(await byTitle('ME'), postFetch('/ru/me/logout-all', 'all', '/ru/me'));
  s = await waitFor((s) => s.some((p) => p.title === 'TERMINAL' && p.who === 'GUEST') && s.some((p) => p.title === 'LOGIN' && p.vis === 'visible'), 'fetch logout all').catch((e) => (check('J: «everywhere» by fetch — terminal guest, «Me» → sign-in page', false, String(e)), null));
  if (s) check('J: «everywhere» by fetch — terminal guest, «Me» → sign-in page', !s.some((p) => p.title === 'SITEHOME'), s);
  check('J: the server got mode=all; the browser is not opened', openedCount() === browserN && hits.includes('  mode=all'), { opened: openedCount() - browserN, hits });
} catch (e) {
  check('run', false, String(e?.stack || e));
} finally {
  if (results.some((r) => !r.ok)) console.log(appLog.split('\n').filter((l) => !/dbus|libnotify|Fontconfig|^\s*$/.test(l)).slice(-15).join('\n'));
  cleanup();
}
const bad = results.filter((r) => !r.ok);
log(bad.length ? `${bad.length} failed` : `all ${results.length} passed`);
process.exit(bad.length ? 1 : 0);
