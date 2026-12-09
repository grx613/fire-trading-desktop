// The loopback page that picks the host the browser can open (src/host-pick.js).
// Catches the owner's bug of 09.12.2026: behind a VPN of the browser only,
// fire.bothub.ru did not open in the browser while the app had picked it, and
// the sign-in went straight to .ru. Now the browser starts at the app's page,
// which probes both hosts from the browser and goes to the one that answers.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import vm from 'node:vm';
import { PICK_PATH, hostVariants, pickPage, pickRoute, pickUrl, servePick } from '../src/host-pick.js';
import { browserLoginUrl, listenForCode } from '../src/browser-login.js';
import { PROBE_MIN } from '../src/domains.js';

const CHAT = 'https://fire.bothub.chat/ru/login?app=desktop&state=s1';
const RU = 'https://fire.bothub.ru/ru/login?app=desktop&state=s1';

test('the same address on both hosts, the given host first; foreign — null', () => {
  assert.deepEqual(hostVariants(RU, 'fire.bothub.chat'), [CHAT, RU]);
  assert.deepEqual(hostVariants(CHAT, 'fire.bothub.ru'), [RU, CHAT]);
  assert.deepEqual(hostVariants(CHAT), [CHAT, RU], 'no host given — .chat first');
  for (const bad of ['https://evil.example/ru', 'http://fire.bothub.chat/ru', 'https://fire.bothub.chat:444/ru', 'https://u:p@fire.bothub.chat/', 'junk', null]) {
    assert.equal(hostVariants(bad, 'fire.bothub.chat'), null, String(bad));
  }
});

test('the page: the script runs only with its nonce, talks only to our two hosts', () => {
  const { html, csp } = pickPage({ urls: [RU, CHAT, 'https://evil.example/x'], lang: 'ru', nonce: 'N0nce' });
  assert.match(csp, /script-src 'nonce-N0nce'/);
  assert.match(csp, /connect-src https:\/\/fire\.bothub\.ru https:\/\/fire\.bothub\.chat;/);
  assert.match(csp, /default-src 'none'/);
  assert.ok(html.includes('<script nonce="N0nce">'));
  assert.ok(!html.includes('evil.example'), 'a foreign address is dropped');
  assert.ok(html.includes('Открываем FiRe'), 'Russian text');
  assert.ok(html.includes(`href="${RU.replace(/&/g, '&#38;')}"`), 'links for the case nothing answers');
  // A stray "</script>" in an address cannot close the script
  const { html: h2 } = pickPage({ urls: ['https://fire.bothub.chat/ru/x?a=</script><b>'], nonce: 'n' });
  assert.equal(h2.split('</script>').length, 2);
});

// Runs the page's script with a fake browser: answers — host → 'ok' | 'cut' | 'fail' | delay ms
async function runPage(urls, answers) {
  const { html } = pickPage({ urls, nonce: 'n' });
  const src = html.match(/<script nonce="n">([\s\S]*?)<\/script>/)[1];
  const went = [];
  const els = { wait: { hidden: false }, none: { hidden: true } };
  const fetch = (u, opts) => {
    assert.equal(opts.credentials, 'omit');
    assert.equal(opts.cache, 'no-store');
    const host = new URL(u).hostname;
    assert.equal(new URL(u).pathname, '/api/app/probe');
    const a = answers[host] || { kind: 'fail' };
    return new Promise((resolve, reject) =>
      setTimeout(() => {
        if (a.kind === 'fail') return reject(new TypeError('Failed to fetch'));
        const body = a.kind === 'cut' ? '{"ok":true,"pad":"' + 'A'.repeat(15000) : '{"ok":true,"pad":"' + 'A'.repeat(PROBE_MIN) + '"}';
        resolve({ status: 200, text: async () => body });
      }, a.ms || 0),
    );
  };
  const ctx = { fetch, URL, AbortController, setTimeout, clearTimeout, location: { replace: (u) => went.push(u) }, document: { getElementById: (id) => els[id] } };
  await vm.runInNewContext(src, ctx);
  return { went, none: !els.none.hidden };
}

test('the page goes to the first host in order that answers whole', async () => {
  // The app picked .ru, the browser cannot open it: the page goes to .chat
  assert.deepEqual((await runPage([RU, CHAT], { 'fire.bothub.chat': { kind: 'ok' } })).went, [CHAT]);
  // Both answer, .chat first in order but slower: still .chat
  assert.deepEqual((await runPage([CHAT, RU], { 'fire.bothub.chat': { kind: 'ok', ms: 30 }, 'fire.bothub.ru': { kind: 'ok' } })).went, [CHAT]);
  // .chat cut at 15 KB (Russia behind Cloudflare) — not an answer: .ru
  assert.deepEqual((await runPage([CHAT, RU], { 'fire.bothub.chat': { kind: 'cut' }, 'fire.bothub.ru': { kind: 'ok' } })).went, [RU]);
  // Nothing answers: no redirect, the text with both links is shown
  const r = await runPage([CHAT, RU], {});
  assert.deepEqual(r.went, []);
  assert.equal(r.none, true);
});

const call = (port, path, host = `127.0.0.1:${port}`) =>
  new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port, path, headers: { host } }, (res) => {
      let body = '';
      res.on('data', (d) => (body += d)).on('end', () => resolve({ status: res.statusCode, body, headers: res.headers }));
    });
    req.on('error', () => resolve({ status: 0 }));
    req.end();
  });

test('the route answers only its path with the right key', () => {
  const route = pickRoute({ key: 'k1', make: () => ({ urls: [CHAT, RU] }) });
  const res = () => {
    const r = { status: 0, headers: null, body: '' };
    r.writeHead = (s, h) => ((r.status = s), (r.headers = h), r);
    r.end = (b) => ((r.body = b || ''), r);
    return r;
  };
  const a = res();
  assert.equal(route(`${PICK_PATH}?k=k1`, a), true);
  assert.equal(a.status, 200);
  assert.match(a.headers['Content-Security-Policy'], /script-src 'nonce-/);
  assert.equal(a.headers['Cache-Control'], 'no-store');
  const b = res();
  assert.equal(route(`${PICK_PATH}?k=other`, b), true);
  assert.equal(b.status, 404);
  assert.equal(route('/fire-auth?code=x', res()), false, 'other paths are not its business');
});

test('a link of our site: its own loopback page, foreign Host refused', async () => {
  const p = await servePick({ urls: [RU, CHAT], lang: 'en', ttlMs: 5000 });
  const u = new URL(p.url);
  assert.equal(u.hostname, '127.0.0.1');
  const ok = await call(u.port, u.pathname + u.search);
  assert.equal(ok.status, 200);
  assert.ok(ok.body.includes('fire.bothub.ru') && ok.body.includes('fire.bothub.chat'));
  assert.equal((await call(u.port, u.pathname + u.search, 'evil.example')).status, 404, 'DNS rebinding');
  assert.equal((await call(u.port, `${PICK_PATH}?k=nope`)).status, 404);
  p.close();
});

test('the sign-in starts at the pick page: the same state and challenge on both hosts', async () => {
  let port = 0;
  const make = () => ({ urls: hostVariants(browserLoginUrl({ host: 'fire.bothub.ru', lang: 'ru', state: 'st123', challenge: 'ch', port }), 'fire.bothub.ru'), lang: 'ru' });
  const lb = await listenForCode({ state: 'st123', onCode: async () => true, page: () => 'OK', pick: pickRoute({ key: 'kk', make }), timeoutMs: 5000 });
  port = lb.port;
  const r = await call(lb.port, new URL(pickUrl(lb.port, 'kk')).pathname + '?k=kk');
  assert.equal(r.status, 200);
  const conf = JSON.parse(r.body.match(/const c=(\{.*?\});/)[1]);
  assert.equal(conf.urls.length, 2);
  assert.deepEqual(conf.urls.map((x) => new URL(x).hostname), ['fire.bothub.ru', 'fire.bothub.chat']);
  for (const x of conf.urls) {
    const q = new URL(x).searchParams;
    assert.equal(q.get('state'), 'st123');
    assert.equal(q.get('challenge'), 'ch');
    assert.equal(q.get('redirect'), `http://127.0.0.1:${lb.port}/fire-auth`);
  }
  // The return still works after the pick page was served
  assert.equal((await call(lb.port, `/fire-auth?code=${'A'.repeat(43)}&state=st123`)).body, 'OK');
});

// The app sends the browser to our site only through the pick page: the sign-in
// opens the loopback page (not browserLoginUrl directly), and «Open the site in
// the browser», help, feedback, privacy go through openOurs
test('main.js: the sign-in and our links open the pick page, not a host directly', async () => {
  const fs = await import('node:fs');
  const main = fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.match(main, /openLoopback\(pickUrl\(port, pickKey\)\)/);
  assert.doesNotMatch(main, /openExternal\(browserLoginUrl\(/);
  assert.match(main, /if \(isOurUrl\(url\)\) return openOurs\(url\);/);
  // A fresh look at the hosts before the sign-in, the code traded on the other host when the first is unreachable
  assert.match(main, /async function browserLogin[\s\S]{0,400}checkHost\(\);/);
  assert.match(main, /h = OUR_HOSTS\.find\(\(x\) => x !== h\);/);
});
