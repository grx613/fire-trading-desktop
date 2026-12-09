// Sign-in through the system browser (the site's lib/app-login.js; README of
// the site, «Режим приложения» → «Вход через браузер»). Google refuses
// sign-in inside embedded windows, and in the browser the person is usually
// signed in already.
//
// 1. The app makes a secret `verifier`, `challenge` = base64url(sha256(verifier))
//    and a `state`, listens on 127.0.0.1:<random port>/fire-auth and opens the
//    browser at /<lang>/login?app=desktop&state=…&challenge=…&redirect=….
//    The browser starts at the app's own loopback page (host-pick.js), which
//    probes both hosts from the browser and goes on to the one that opens there.
// 2. The person signs in on the site in any way and presses «Sign in to the
//    app»; the site sends the browser back to the loopback with a one-time
//    code (valid 2 minutes) and the state.
// 3. The app checks the state and trades code + verifier + state for the
//    session cookie with a POST (main.js). A code without the verifier is
//    useless; the verifier never leaves the app.
// Nothing here is written to disk or logs.
import http from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { DEFAULT_HOST, LANGS, OUR_HOSTS, PLATFORM } from './nav-rules.js';

export const CALLBACK_PATH = '/fire-auth';
export const LOGIN_TIMEOUT_MS = 10 * 60 * 1000;
export const LOGIN_PATH_API = '/api/app/login';
const B64URL = /^[A-Za-z0-9_-]+$/;
const MAX_AGE_S = 400 * 24 * 3600;

/** A new secret, its challenge (S256) and a state. */
export function newPkce(rand = randomBytes) {
  const verifier = rand(32).toString('base64url');
  return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url'), state: rand(16).toString('base64url') };
}

/** The page the browser opens. */
export function browserLoginUrl({ host, lang, state, challenge, port }) {
  const h = OUR_HOSTS.includes(host) ? host : DEFAULT_HOST;
  const l = LANGS.includes(lang) ? lang : 'en';
  const q = new URLSearchParams({ app: PLATFORM, state, challenge, redirect: `http://127.0.0.1:${port}${CALLBACK_PATH}` });
  return `https://${h}/${l}/login?${q}`;
}

const same = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

/**
 * The browser came back to the loopback. reqUrl — the request path with the
 * query. { ok: true, code } only for our path with the expected state and a
 * code of the right shape; otherwise { ok: false, why }.
 */
export function parseCallback(reqUrl, expectedState) {
  let u;
  try {
    u = new URL(String(reqUrl || ''), 'http://127.0.0.1');
  } catch {
    return { ok: false, why: 'url' };
  }
  if (u.pathname !== CALLBACK_PATH) return { ok: false, why: 'path' };
  const code = u.searchParams.get('code') || '';
  const state = u.searchParams.get('state') || '';
  if (!expectedState || !same(state, expectedState)) return { ok: false, why: 'state' };
  if (code.length !== 43 || !B64URL.test(code)) return { ok: false, why: 'code' };
  return { ok: true, code };
}

/**
 * The site's answer to the code exchange → details for session.cookies.set,
 * or null when the answer is not what the site sends.
 */
export function sessionCookieOf(answer, host, now = Date.now()) {
  if (!answer || answer.ok !== true || answer.cookie !== 'bd_session') return null;
  const value = String(answer.session || '');
  // The site's signed session (key.generation.expiry.signature): letters, digits, dots
  if (!value || value.length > 512 || !/^[A-Za-z0-9.]+$/.test(value)) return null;
  if (!OUR_HOSTS.includes(host)) return null;
  const maxAge = Math.min(Number(answer.maxAge) || 0, MAX_AGE_S);
  if (maxAge < 60) return null;
  return { url: `https://${host}/`, name: 'bd_session', value, path: '/', secure: true, httpOnly: true, sameSite: 'lax', expirationDate: Math.floor(now / 1000) + maxAge };
}

/**
 * Listen on 127.0.0.1 (a random free port) for one return of the browser.
 * onCode(code) → Promise<boolean> (the exchange went through); the browser
 * gets `page(ok)` as the answer. pick(reqUrl, res) → true — a request the
 * page that picks the host answered (host-pick.js pickRoute): the browser
 * starts there, not at the site. Closes itself after one good return, after
 * `timeoutMs` or after too many wrong requests.
 */
export function listenForCode({ state, onCode, page, pick = null, timeoutMs = LOGIN_TIMEOUT_MS }) {
  return new Promise((resolve, reject) => {
    let done = false;
    let wrong = 0;
    let timer = null;
    const server = http.createServer(async (req, res) => {
      const port = server.address()?.port;
      // DNS rebinding: only our own loopback name
      if (req.method !== 'GET' || String(req.headers.host || '') !== `127.0.0.1:${port}`) {
        res.writeHead(400).end();
        if (++wrong > 20) close();
        return;
      }
      // The page that picks the host the browser can open (host-pick.js)
      if (pick && pick(req.url, res)) return;
      const r = parseCallback(req.url, state);
      if (!r.ok || done) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
        if (++wrong > 20) close();
        return;
      }
      done = true;
      let ok = false;
      try {
        ok = Boolean(await onCode(r.code));
      } catch {}
      res.writeHead(ok ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" });
      res.end(page(ok));
      close();
    });
    const close = () => {
      clearTimeout(timer);
      server.close();
      server.closeAllConnections?.();
    };
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      timer = setTimeout(close, timeoutMs);
      timer.unref?.();
      resolve({ port: server.address().port, close });
    });
  });
}
