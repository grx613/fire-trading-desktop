// Sign-in through the system browser (src/browser-login.js): the secret and
// its challenge, the page the browser opens, the return to the loopback (path,
// state, code, Host), the session cookie from the site's answer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { CALLBACK_PATH, browserLoginUrl, listenForCode, newPkce, parseCallback, sessionCookieOf } from '../src/browser-login.js';

const CODE = 'A'.repeat(43);

test('the secret stays in the app; the challenge is its S256', () => {
  const p = newPkce();
  assert.match(p.verifier, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(p.challenge, createHash('sha256').update(p.verifier).digest('base64url'));
  assert.match(p.state, /^[A-Za-z0-9_-]{22}$/);
  assert.notEqual(newPkce().verifier, p.verifier);
  const u = new URL(browserLoginUrl({ host: 'fire.bothub.ru', lang: 'es', state: p.state, challenge: p.challenge, port: 50123 }));
  assert.equal(u.origin + u.pathname, 'https://fire.bothub.ru/es/login');
  assert.equal(u.searchParams.get('app'), 'desktop');
  assert.equal(u.searchParams.get('redirect'), `http://127.0.0.1:50123${CALLBACK_PATH}`);
  assert.equal(u.searchParams.get('challenge'), p.challenge);
  assert.ok(!u.href.includes(p.verifier), 'the secret never goes to the browser');
  assert.match(browserLoginUrl({ host: 'evil.example', lang: 'xx', state: 's', challenge: 'c', port: 1 }), /^https:\/\/fire\.bothub\.chat\/en\/login\?/);
});

test('the return: only our path, the expected state and a code of the right shape', () => {
  assert.deepEqual(parseCallback(`${CALLBACK_PATH}?code=${CODE}&state=st123`, 'st123'), { ok: true, code: CODE });
  assert.equal(parseCallback(`${CALLBACK_PATH}?code=${CODE}&state=other`, 'st123').why, 'state');
  assert.equal(parseCallback(`${CALLBACK_PATH}?code=${CODE}`, 'st123').why, 'state');
  assert.equal(parseCallback(`${CALLBACK_PATH}?code=${CODE}&state=`, '').why, 'state', 'no expected state — nothing passes');
  assert.equal(parseCallback(`/other?code=${CODE}&state=st123`, 'st123').why, 'path');
  assert.equal(parseCallback(`${CALLBACK_PATH}?code=short&state=st123`, 'st123').why, 'code');
  assert.equal(parseCallback(`${CALLBACK_PATH}?code=${'<'.repeat(43)}&state=st123`, 'st123').why, 'code');
});

test('the session cookie: only from a proper answer, for our host, httpOnly and secure', () => {
  const now = Date.parse('2026-12-08T12:00:00Z');
  const c = sessionCookieOf({ ok: true, cookie: 'bd_session', session: 'abc123.0.zz.deadbeef', maxAge: 31536000 }, 'fire.bothub.chat', now);
  assert.deepEqual(c, { url: 'https://fire.bothub.chat/', name: 'bd_session', value: 'abc123.0.zz.deadbeef', path: '/', secure: true, httpOnly: true, sameSite: 'lax', expirationDate: now / 1000 + 31536000 });
  for (const bad of [null, { ok: false }, { ok: true, cookie: 'other', session: 'a.b', maxAge: 100 }, { ok: true, cookie: 'bd_session', session: 'a;b=c', maxAge: 100 }, { ok: true, cookie: 'bd_session', session: 'a.b', maxAge: 0 }, { ok: true, cookie: 'bd_session', session: 'x'.repeat(600), maxAge: 100 }]) {
    assert.equal(sessionCookieOf(bad, 'fire.bothub.chat', now), null, JSON.stringify(bad)?.slice(0, 60));
  }
  assert.equal(sessionCookieOf({ ok: true, cookie: 'bd_session', session: 'a.b', maxAge: 100 }, 'evil.example', now), null);
  assert.equal(sessionCookieOf({ ok: true, cookie: 'bd_session', session: 'a.b', maxAge: 1e12 }, 'fire.bothub.chat', now).expirationDate, now / 1000 + 400 * 24 * 3600, 'no longer than 400 days');
});

const call = (port, path, host = `127.0.0.1:${port}`) =>
  new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port, path, headers: { host } }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d)).on('end', () => resolve({ status: res.statusCode, body }));
    });
    req.on('error', () => resolve({ status: 0 }));
    req.end();
  });

test('the loopback: one good return, foreign Host and wrong state are refused, then it closes', async () => {
  const got = [];
  const lb = await listenForCode({ state: 'st123', onCode: async (code) => (got.push(code), true), page: (ok) => (ok ? 'OK-PAGE' : 'FAIL-PAGE'), timeoutMs: 5000 });
  assert.ok(lb.port > 0);
  assert.equal((await call(lb.port, `${CALLBACK_PATH}?code=${CODE}&state=st123`, 'evil.example')).status, 400, 'DNS rebinding');
  assert.equal((await call(lb.port, `${CALLBACK_PATH}?code=${CODE}&state=nope`)).status, 404);
  const ok = await call(lb.port, `${CALLBACK_PATH}?code=${CODE}&state=st123`);
  assert.equal(ok.status, 200);
  assert.equal(ok.body, 'OK-PAGE');
  assert.deepEqual(got, [CODE]);
  const again = await call(lb.port, `${CALLBACK_PATH}?code=${CODE}&state=st123`);
  assert.notEqual(again.status, 200, 'closed after the first good return');
});

test('the loopback: a failed exchange shows the failure page', async () => {
  const lb = await listenForCode({ state: 'st9', onCode: async () => false, page: (ok) => (ok ? 'OK' : 'FAIL'), timeoutMs: 5000 });
  const r = await call(lb.port, `${CALLBACK_PATH}?code=${CODE}&state=st9`);
  assert.equal(r.status, 400);
  assert.equal(r.body, 'FAIL');
  lb.close();
});
