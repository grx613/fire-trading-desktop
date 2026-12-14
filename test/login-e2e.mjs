// End-to-end check of signing in to the real app (Playwright for Electron,
// test/e2e-harness.mjs) against a fake site on the loopback: runs on macOS,
// Windows and Linux (CI) and needs neither the real site nor a browser. The
// «system browser» is the harness: it reads the address the app hands over
// (the loopback page that picks the host), takes the sign-in page from it and
// comes back to the app's loopback with a code, as the site does after
// «Sign in to the app». The fake site checks the PKCE pair (sha256 of the
// verifier = the challenge from the browser address) before it gives a session.
//
//   npm i --no-save playwright-core && node test/login-e2e.mjs
//
// The full flows with the real site (Google, Yandex, VK ID, Telegram, the
// phrase, «Sign in with another account») run in the site repository against
// a preview of the site; this one checks the app's side of them.
//
// Scenarios: F1 menu «Sign in with the browser» → the browser address carries
// app=desktop, a state, an S256 challenge and the loopback return → the code
// comes back → the app is signed in, the terminal follows; F2 the portfolio as
// a guest → «Sign in» → «Sign in with the browser» → back in the portfolio,
// signed in and in front; F3 the phrase in the app window — no browser; F4 a
// return with someone else's state — refused, still a guest; F5 a code the
// site refuses — the app stays a guest.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ORIGIN, checks, loadPlaywright, log, sleep, startApp, startSite, until, virtualScreen } from './e2e-harness.mjs';
import { t as tr } from '../src/i18n.js';
import { PROBE_MIN } from '../src/domains.js';

const OUT = process.env.E2E_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'fire-login-e2e-'));
fs.mkdirSync(OUT, { recursive: true });
const T0 = Date.now();
const C = checks();
const NICK = 'tester';
const PHRASE = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu';
const sessions = new Set();
let seq = 0;
const codes = new Map(); // code → { challenge, state }
let refuse = false;

// ---------- the fake site ----------
const cookieOf = (req) => /(?:^|;\s*)bd_session=([A-Za-z0-9.]+)/.exec(req.headers.cookie || '')?.[1] || '';
const signed = (req) => sessions.has(cookieOf(req));
const newSession = () => {
  const s = `k1e2e.${++seq}.zz.sig`;
  sessions.add(s);
  return s;
};
const body = (req) => new Promise((r) => {
  let b = '';
  req.on('data', (d) => (b += d));
  req.on('end', () => r(b));
});
const page = (title, req, inner = '') => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body><h1 id="t">${title}</h1><p id="s">${signed(req) ? 'SIGNED' : 'GUEST'}</p>${inner}</body></html>`;
const site = await startSite({
  handler: async (req, res) => {
    const u = new URL(req.url, ORIGIN);
    const p = u.pathname;
    const html = (title, inner) => res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(page(title, req, inner));
    const json = (o, status = 200) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(o));
    if (p === '/api/app/probe') return res.writeHead(200, { 'Content-Type': 'text/plain', 'Access-Control-Allow-Origin': '*' }).end('x'.repeat(PROBE_MIN + 16));
    if (p === '/api/app/login' && req.method === 'POST') {
      let b = {};
      try {
        b = JSON.parse(await body(req));
      } catch {}
      const want = codes.get(b.code);
      codes.delete(b.code);
      const pkce = want && crypto.createHash('sha256').update(String(b.verifier || '')).digest('base64url') === want.challenge && b.state === want.state;
      if (!pkce || refuse) return json({ ok: false }, 400);
      return json({ ok: true, cookie: 'bd_session', session: newSession(), maxAge: 3600, nick: NICK });
    }
    if (p === '/api/app/me') return json({ nick: signed(req) ? NICK : '' });
    if (p.startsWith('/api/')) return json({});
    if (p === '/ru/logout' && req.method === 'POST') {
      sessions.delete(cookieOf(req));
      return res.writeHead(303, { Location: '/ru/me', 'Set-Cookie': 'bd_session=; Path=/; Max-Age=0' }).end();
    }
    if (p === '/ru/login' && req.method === 'POST') {
      const f = new URLSearchParams(await body(req));
      if (f.get('phrase') !== PHRASE) return html('LOGIN');
      return res.writeHead(303, { Location: `/ru${f.get('next') || '/'}`, 'Set-Cookie': `bd_session=${newSession()}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=3600` }).end();
    }
    if (p === '/ru/login') {
      const next = u.searchParams.get('next') || '/';
      return html('LOGIN', `<a class="btn" id="browser" href="/ru/login?app=desktop">browser</a><form id="phrase" method="post" action="/ru/login"><input type="hidden" name="next" value="${next.replace(/"/g, '')}"><textarea name="phrase"></textarea><button type="submit">in</button></form>`);
    }
    if (p === '/ru/me') return signed(req) ? html('ME') : res.writeHead(302, { Location: '/ru/login?next=%2Fme' }).end();
    if (p === '/ru/portfolio') return html('PORTFOLIO', signed(req) ? '' : '<a id="in" href="/ru/login?next=/portfolio">in</a>');
    if (p === '/ru/app/desktop/trading') return html('TERMINAL');
    return html('OTHER');
  },
});

// ---------- the «browser» ----------
// The app opened its loopback page that picks the host: the sign-in address is in it
async function browserAddress(n) {
  const pick = await A.waitOpened(n);
  const text = await (await fetch(pick)).text();
  const conf = JSON.parse(/\{"urls":\[[^\]]*\][^}]*\}/.exec(text)[0]);
  return new URL(conf.urls[0]);
}
async function siteApproves(addr, { state = addr.searchParams.get('state') } = {}) {
  const code = crypto.randomBytes(32).toString('base64url');
  codes.set(code, { challenge: addr.searchParams.get('challenge'), state: addr.searchParams.get('state') });
  const r = await fetch(`${addr.searchParams.get('redirect')}?code=${code}&state=${encodeURIComponent(state)}`);
  return r.status;
}

const pw = await loadPlaywright();
const screen = await virtualScreen();
let A = null;
let opened = 0;
const pages = () => A.pages();
const byTitle = async (title) => (await pages()).find((p) => p.title === title);
const front = async () => (await pages()).find((p) => p.vis === 'visible');
const appAs = (nick) => until(async () => (await A.signedIn()) === nick && nick, `the app is signed in as ${nick}`);
const label = (k) => tr('ru', k);
async function signOut() {
  // The Account menu follows the cookie a moment later (300 ms settle, then the
  // site's answer): a sign-in in the window (F3) is seen by /api/app/me at once,
  // the «Sign out» item appears after — wait for it instead of a blind click
  // (13.12.2026: the click found no item, F3–F5 failed on that race)
  await until(async () => (await A.menu(label('signOut'))) === 'clicked' && 'clicked', 'the «Sign out» item in the Account menu');
  await until(async () => (await A.signedIn()) === '' && 'guest', 'the app is a guest');
}

try {
  A = await startApp({ pw, port: site.port, display: screen.display });
  await until(() => byTitle('TERMINAL'), 'the terminal opened', 60_000);
  log(`the app — ${((Date.now() - T0) / 1000).toFixed(1)} s`);

  await C.step('F1: menu «Sign in with the browser» → the code comes back → signed in', async () => {
    await A.menu(label('signInBrowser'));
    const addr = await browserAddress(++opened);
    C.ok('F1: the browser address — our sign-in page for the app', addr.origin === ORIGIN && addr.pathname === '/ru/login' && addr.searchParams.get('app') === 'desktop' && /^[A-Za-z0-9_-]{43}$/.test(addr.searchParams.get('challenge') || '') && /^http:\/\/127\.0\.0\.1:\d+\/fire-auth$/.test(addr.searchParams.get('redirect') || ''), addr.href);
    C.ok('F1: the loopback answers the return', (await siteApproves(addr)) === 200);
    C.ok('F1: the app is signed in', await appAs(NICK));
    C.ok('F1: the terminal is drawn signed in', await until(async () => (await byTitle('TERMINAL'))?.h?.includes('SIGNED'), 'terminal signed in'));
    await signOut();
  });

  await C.step('F2: the portfolio as a guest → «Sign in» → the browser → back in the portfolio, signed in', async () => {
    const term = await byTitle('TERMINAL');
    await A.run(term.id, 'location.href = "/ru/portfolio"; 1');
    const pf = await until(async () => (await pages()).find((p) => p.title === 'PORTFOLIO' && p.vis === 'visible'), 'the portfolio in front');
    await A.run(pf.id, 'document.getElementById("in").click(); 1');
    const login = await until(async () => (await pages()).find((p) => p.title === 'LOGIN' && p.vis === 'visible'), 'the sign-in page');
    await A.run(login.id, 'document.getElementById("browser").click(); 1');
    const addr = await browserAddress(++opened);
    await siteApproves(addr);
    C.ok('F2: the app is signed in', await appAs(NICK));
    const f = await until(async () => {
      const x = await front();
      return x?.title === 'PORTFOLIO' && x.h.includes('SIGNED') && x;
    }, 'the signed-in portfolio in front');
    C.ok('F2: the portfolio is in front, signed in', f.url === '/ru/portfolio', f);
    await signOut();
  });

  await C.step('F3: the phrase in the app window — signed in, no browser', async () => {
    const term = await byTitle('TERMINAL');
    await A.run(term.id, 'location.href = "/ru/me"; 1');
    const login = await until(async () => (await pages()).find((p) => p.title === 'LOGIN' && p.vis === 'visible'), 'the sign-in page');
    const before = (await A.opened()).length;
    await A.run(login.id, `const f = document.getElementById('phrase'); f.querySelector('textarea').value = ${JSON.stringify(PHRASE)}; f.submit(); 1`);
    C.ok('F3: the app is signed in', await appAs(NICK));
    C.ok('F3: «Me» in front, signed in', await until(async () => (await front())?.title === 'ME', '«Me» in front'));
    C.ok('F3: the system browser is not opened', (await A.opened()).length === before);
    await signOut();
  });

  await C.step('F4: a return with someone else’s state — refused', async () => {
    await A.menu(label('signInBrowser'));
    const addr = await browserAddress(++opened);
    C.ok('F4: the loopback says 404', (await siteApproves(addr, { state: 'someone-elses-state-0000' })) === 404);
    await sleep(500);
    C.ok('F4: still a guest', (await A.signedIn()) === '');
  });

  await C.step('F5: a code the site refuses — still a guest', async () => {
    refuse = true;
    await A.menu(label('signInBrowser'));
    const addr = await browserAddress(++opened);
    C.ok('F5: the loopback says 400', (await siteApproves(addr)) === 400);
    await sleep(500);
    C.ok('F5: still a guest', (await A.signedIn()) === '');
    refuse = false;
  });
} catch (e) {
  C.ok('run', false, String(e?.stack || e));
} finally {
  if (C.results.some((r) => !r.ok)) await A?.shot(path.join(OUT, 'fail.png')).catch(() => {});
  await A?.close();
  screen.stop();
  site.close();
}
log(`${((Date.now() - T0) / 1000).toFixed(0)} s`);
process.exit(C.report());
