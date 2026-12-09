// Choosing the host (domains.js) and one session on both hosts (mirrorPlan,
// account-sync.js). Ловит: .chat не открывается (Россия без VPN) — приложение не
// уходит на зеркало; вход на одном домене теряется на другом (владелец 09.12.2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { MIRROR, PRIMARY, PROBE_MIN, PROBE_PATH, RECHECK_MS, createDomains, probeAnswerOk, probeOrder } from '../src/domains.js';
import { SESSION_COOKIE, mirrorPlan } from '../src/account-sync.js';
import { normSettings } from '../src/settings.js';

function rig({ host = PRIMARY, failedAt = 0, manual = false, up = [PRIMARY, MIRROR] } = {}) {
  const st = { host, failedAt, manual };
  const r = { st, asked: [], up: new Set(up), t: 1_000_000_000 };
  r.d = createDomains({
    store: {
      host: () => st.host,
      setHost: (h) => (st.host = h),
      failedAt: () => st.failedAt,
      setFailedAt: (t) => (st.failedAt = t),
      manual: () => st.manual,
    },
    probe: async (h) => {
      r.asked.push(h);
      if (h === 'throw') throw new Error('x');
      return r.up.has(h);
    },
    now: () => r.t,
  });
  return r;
}

test('the hosts are ours, .chat first', () => {
  assert.equal(PRIMARY, 'fire.bothub.chat');
  assert.equal(MIRROR, 'fire.bothub.ru');
  assert.equal(PROBE_PATH, '/api/app/probe');
});

test('.chat times out — the mirror is taken and remembered', async () => {
  const r = rig({ up: [MIRROR] });
  assert.equal(await r.d.check(), MIRROR);
  assert.deepEqual(r.asked, [PRIMARY, MIRROR]);
  assert.equal(r.st.host, MIRROR);
  assert.equal(r.st.failedAt, r.t);
});

test('.chat answers — nothing changes', async () => {
  const r = rig();
  assert.equal(await r.d.check(), PRIMARY);
  assert.deepEqual(r.asked, [PRIMARY]);
});

test('the mirror is trusted a day, then .chat is tried again', async () => {
  const r = rig({ host: MIRROR, failedAt: 1_000_000_000 });
  r.t += 3600_000;
  assert.equal(await r.d.check(), MIRROR);
  assert.deepEqual(r.asked, [MIRROR]);
  r.asked.length = 0;
  r.t += RECHECK_MS;
  assert.equal(await r.d.check(), PRIMARY);
  assert.deepEqual(r.asked, [PRIMARY]);
  assert.equal(r.st.host, PRIMARY);
});

test('the mirror fails — .chat is rechecked at once', async () => {
  const r = rig({ host: MIRROR, failedAt: 1_000_000_000, up: [PRIMARY] });
  assert.equal(await r.d.check(), PRIMARY);
  assert.deepEqual(r.asked, [MIRROR, PRIMARY]);
});

test('offline keeps the host; one check at a time; a burst does not probe again', async () => {
  const r = rig({ host: MIRROR, up: [] });
  const [a, b] = await Promise.all([r.d.check(), r.d.check()]);
  assert.equal(a, MIRROR);
  assert.equal(b, MIRROR);
  assert.deepEqual(r.asked, [PRIMARY, MIRROR]);
  assert.equal(r.st.host, MIRROR);
  assert.equal(r.d.recent(30_000), true);
  r.t += 31_000;
  assert.equal(r.d.recent(30_000), false);
});

test('a host picked by hand stays while it answers', () => {
  assert.deepEqual(probeOrder(MIRROR, 0, Date.now(), true), [MIRROR, PRIMARY]);
  assert.deepEqual(probeOrder(MIRROR, 0, Date.now(), false), [PRIMARY, MIRROR]);
  assert.deepEqual(probeOrder('evil.com', 0, Date.now(), true), [PRIMARY, MIRROR]);
});

// Ловит: проба засчитывает обрезанный ответ (из России .chat рвётся на 15–22 КБ) или заглушку провайдера
test('the probe answer must be whole', () => {
  const whole = `{"ok":true,"pad":"${'A'.repeat(48000)}"}`;
  assert.equal(probeAnswerOk(200, whole), true);
  assert.equal(probeAnswerOk(200, whole.slice(0, 20000)), false);
  assert.equal(probeAnswerOk(502, whole), false);
  assert.equal(probeAnswerOk(200, `<html>${'x'.repeat(50000)}`), false);
  assert.equal(PROBE_MIN, 40000);
});

test('the choice is by the answer only — not by country, IP or language', () => {
  const src = fs.readFileSync(new URL('../src/domains.js', import.meta.url), 'utf8') + fs.readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /geoip|ipapi|CF-IPCountry|getCountryCode|countryCode/i);
});

test('settings keep the host choice, sane values only', () => {
  assert.deepEqual([normSettings(null).host, normSettings(null).hostManual, normSettings(null).hostFailedAt], [PRIMARY, false, 0]);
  const s = normSettings({ host: MIRROR, hostManual: true, hostFailedAt: 123.7 });
  assert.deepEqual([s.host, s.hostManual, s.hostFailedAt], [MIRROR, true, 123]);
  const bad = normSettings({ host: 'evil.com', hostManual: 'yes', hostFailedAt: -1 });
  assert.deepEqual([bad.host, bad.hostManual, bad.hostFailedAt], [PRIMARY, false, 0]);
});

// ---------- one session on both hosts ----------
const ck = (host, value, extra = {}) => ({ name: SESSION_COOKIE, domain: host, value, path: '/', secure: true, httpOnly: true, expirationDate: 2000000000, ...extra });

test('a sign-in on one host reaches the other, with the same attributes', () => {
  const p = mirrorPlan([ck(PRIMARY, 'K.1.2.s')], '', PRIMARY);
  assert.equal(p.value, 'K.1.2.s');
  assert.deepEqual(p.copies, [
    { host: MIRROR, cookie: { url: `https://${MIRROR}/`, name: SESSION_COOKIE, value: 'K.1.2.s', path: '/', secure: true, httpOnly: true, sameSite: 'lax', expirationDate: 2000000000 } },
  ]);
  assert.equal(mirrorPlan([ck(MIRROR, 'K')], '', PRIMARY).copies[0].host, PRIMARY);
});

test('a sign-out on one host signs out the other', () => {
  const p = mirrorPlan([ck(MIRROR, 'K')], 'K', MIRROR);
  assert.deepEqual(p, { copies: [{ host: MIRROR, cookie: null }], value: '' });
});

test('another account on one host replaces it on the other', () => {
  const p = mirrorPlan([ck(PRIMARY, 'L'), ck(MIRROR, 'K')], 'K', MIRROR);
  assert.equal(p.copies[0].host, MIRROR);
  assert.equal(p.copies[0].cookie.value, 'L');
});

test('the same on both — nothing; other cookies and hosts are not touched', () => {
  assert.deepEqual(mirrorPlan([ck(PRIMARY, 'K'), ck(MIRROR, 'K')], null, PRIMARY), { copies: [], value: 'K' });
  // Only bd_session of our hosts counts: the theme cookie and a foreign host are ignored
  const p = mirrorPlan([ck(PRIMARY, 'K'), { ...ck(MIRROR, 'X'), name: 'theme' }, ck('evil.com', 'Y')], null, PRIMARY);
  assert.equal(p.copies.length, 1);
  assert.deepEqual([p.copies[0].host, p.copies[0].cookie.name, p.copies[0].cookie.value], [MIRROR, SESSION_COOKIE, 'K']);
});

test('at start a signed-in host wins over an empty one; both differ — the current host', () => {
  assert.equal(mirrorPlan([ck(PRIMARY, 'K')], null, MIRROR).copies[0].cookie.value, 'K');
  const p = mirrorPlan([ck(PRIMARY, 'K'), ck(MIRROR, 'M')], null, MIRROR);
  assert.deepEqual([p.copies[0].host, p.copies[0].cookie.value], [PRIMARY, 'M']);
});
