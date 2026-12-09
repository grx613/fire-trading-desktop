// After a sign-in or a sign-out the app draws its pages again for the new
// account (src/account-sync.js, main.js). Catches the bug of 0.1.3
// (08.12.2026, macOS): the browser sign-in went through, but «Me» kept showing
// the sign-in page — the reload drew /login?next=/me again, which the site
// shows to a signed-in person too — until «Me» was pressed once more.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { accountStateOf, freshSince, isSessionCookie, isSignedIn, nextOf, pageAfterAccountChange } from '../src/account-sync.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const main = fs.readFileSync(path.join(ROOT, 'src/main.js'), 'utf8');
const C = 'https://fire.bothub.chat';

test('the account of the cookie jar: key and generation per host, not the expiry or signature', () => {
  const ck = (domain, value, name = 'bd_session') => ({ name, domain, value });
  const guest = accountStateOf([]);
  assert.equal(guest, 'fire.bothub.chat=|fire.bothub.ru=');
  assert.equal(isSignedIn(guest), false);
  const a = accountStateOf([ck('fire.bothub.chat', 'k1.0.abc.sig1'), ck('fire.bothub.chat', 'x', 'theme')]);
  assert.equal(a, 'fire.bothub.chat=k1.0|fire.bothub.ru=');
  assert.equal(isSignedIn(a), true);
  assert.equal(accountStateOf([ck('fire.bothub.chat', 'k1.0.zzz.sig2')]), a, 'a renewed cookie of the same account is no change');
  assert.notEqual(accountStateOf([ck('fire.bothub.chat', 'k1.1.abc.sig')]), a, '«Log out everywhere» — a new generation');
  assert.notEqual(accountStateOf([ck('fire.bothub.chat', 'k2.0.abc.sig')]), a, 'another account');
  assert.equal(accountStateOf([ck('.fire.bothub.ru', 'k3.sig')]), 'fire.bothub.chat=|fire.bothub.ru=k3.0', 'old token, domain cookie');
  assert.equal(accountStateOf([ck('evil.example', 'k1.0.a.b')]), guest, 'foreign hosts do not count');
  assert.equal(isSessionCookie({ name: 'bd_session', domain: 'fire.bothub.ru' }), true);
  assert.equal(isSessionCookie({ name: 'fireapp', domain: 'fire.bothub.ru' }), false);
  assert.equal(isSessionCookie({ name: 'bd_session', domain: 'example.com' }), false);
});

test('where a sign-in page was taking the person: only an app address of the same host', () => {
  assert.equal(nextOf(`${C}/ru/login?next=%2Fme`), `${C}/ru/me`);
  assert.equal(nextOf(`${C}/ru/login?next=%2Fru%2Fapp%2Fdesktop%2Ftrading%3Fs%3DSBER`), `${C}/ru/app/desktop/trading?s=SBER`);
  assert.equal(nextOf(`${C}/es/login?next=%2Falerts`), `${C}/es/alerts`);
  assert.equal(nextOf(`${C}/en/login?next=%2Ftrading`), `${C}/en/app/desktop/trading`, 'the site terminal → the app terminal');
  // since 0.1.6 every page of the site stays in the app (navigation never leaves it)
  assert.equal(nextOf(`${C}/ru/login?next=%2Fforum`), `${C}/ru/forum`, 'a site page — inside the app too');
  assert.deepEqual(pageAfterAccountChange(`${C}/ru/login?next=%2Fforum`, { signedIn: true, role: 'section' }), { load: `${C}/ru/forum` });
  assert.equal(nextOf(`${C}/ru/login?next=%2F`), `${C}/ru/app/desktop/news`, 'the site feed → the app feed');
  assert.equal(nextOf(`${C}/ru/login?next=https%3A%2F%2Fevil.example%2F`), null);
  assert.equal(nextOf(`${C}/ru/login?next=%2F%2Fevil.example%2F`), null);
  assert.equal(nextOf(`${C}/ru/login?next=%2Flogin%2Fapp%2Fabc`), null, 'never a sign-in page again');
  assert.equal(nextOf(`${C}/ru/login`), null);
});

test('after a sign-in: «Me» that showed the sign-in page shows the account (the 0.1.3 bug)', () => {
  // Guest pressed «Me» → the site sent the view to /login?next=/me; Google → browser
  const v = pageAfterAccountChange(`${C}/ru/login?next=%2Fme`, { signedIn: true, role: 'section', lang: 'ru' });
  assert.deepEqual(v, { load: `${C}/ru/me` });
  assert.notDeepEqual(v, { reload: true }, 'a reload draws the sign-in page again — the bug');
  // The sign-in page without a way back: «Me» for the section, the terminal for the window
  assert.deepEqual(pageAfterAccountChange(`${C}/fr/login`, { signedIn: true, role: 'section' }), { load: `${C}/fr/me` });
  assert.deepEqual(pageAfterAccountChange(`${C}/fr/login`, { signedIn: true, role: 'terminal' }), { load: `${C}/fr/app/desktop/trading` });
  // «Account → Sign in in the app window» in the terminal, then Google
  assert.deepEqual(pageAfterAccountChange(`${C}/en/login?next=%2Fen%2Fapp%2Fdesktop%2Ftrading%3Fs%3DAAPL`, { signedIn: true, role: 'terminal' }), { load: `${C}/en/app/desktop/trading?s=AAPL` });
  // The terminal stays a terminal, the section view stays a section
  assert.deepEqual(pageAfterAccountChange(`${C}/en/login?next=%2Fme`, { signedIn: true, role: 'terminal' }), { load: `${C}/en/app/desktop/trading` });
  assert.deepEqual(pageAfterAccountChange(`${C}/en/login?next=%2Fen%2Fapp%2Fdesktop%2Ftrading`, { signedIn: true, role: 'section' }), { load: `${C}/en/me` });
  assert.deepEqual(pageAfterAccountChange(`${C}/ru/register?next=%2Falerts`, { signedIn: true, role: 'section' }), { load: `${C}/ru/alerts` });
});

test('every other page of ours is drawn again; signed out — the same address again', () => {
  for (const u of [`${C}/ru/app/desktop/trading`, `${C}/ru/app/desktop/news`, `${C}/ru/app/desktop/favorites`, `${C}/ru/alerts`, `${C}/ru/me`, `${C}/ru/portfolio`]) {
    assert.deepEqual(pageAfterAccountChange(u, { signedIn: true, role: 'section' }), { reload: true }, u);
    assert.deepEqual(pageAfterAccountChange(u, { signedIn: false, role: 'section' }), { reload: true }, u);
  }
  assert.deepEqual(pageAfterAccountChange(`${C}/ru/login?next=%2Fme`, { signedIn: false, role: 'section' }), { reload: true });
  assert.equal(pageAfterAccountChange('about:blank', { signedIn: true }), null);
  assert.equal(pageAfterAccountChange('data:text/html,x', { signedIn: true }), null);
  assert.equal(pageAfterAccountChange('https://oauth.telegram.org/auth', { signedIn: true }), null);
});

test('the page that already got its address with the new cookie is not reloaded once more', () => {
  // Sign-in in the window: POST /login → redirect (just before the cookie event) → commit after it
  assert.equal(freshSince({ start: 999, commit: 1005, loading: false }, 1000), true);
  assert.equal(freshSince({ start: 1000, commit: 1000 }, 1000), true);
  // Loaded before the change — drawn for the old account
  assert.equal(freshSince({ start: 700, commit: 800, loading: false }, 900), false);
  // Still loading: fresh only if it asked after the change
  assert.equal(freshSince({ start: 950, commit: 800, loading: true }, 900), true);
  assert.equal(freshSince({ start: 850, commit: 800, loading: true }, 900), false);
  // Sign-in, then sign-out within one burst: the terminal drawn at the sign-in is stale for the sign-out
  assert.equal(freshSince({ start: 1010, commit: 1020 }, 1200), false);
  assert.equal(freshSince(undefined, 900), false);
  assert.equal(freshSince({ start: 1, commit: 2 }, 0), false);
});

test('main.js: every sign-in and sign-out goes through the account sync', () => {
  // The cookie jar is watched — a sign-in in the window, the popup, the site's «Log out» too
  assert.match(main, /cookies\.on\('changed'[\s\S]{0,200}isSessionCookie/);
  // The browser sign-in: draw again after the exchange, then show the place it started from
  const onCode = main.slice(main.indexOf('onCode: async'), main.indexOf('onCode: async') + 600);
  assert.match(onCode, /await syncAccount\(\{ force: true/);
  assert.match(onCode, /showOrigin\(origin\)/);
  assert.doesNotMatch(onCode, /reloadOurPages/, 'a plain reload draws a sign-in page again');
  const signOut = main.slice(main.indexOf('async function signOut'), main.indexOf('async function signOut') + 400);
  assert.match(signOut, /syncAccount\(\{ force: true/);
  // Every start of the browser sign-in remembers where it started: the menu, the
  // app's sign-in page button, Google in the window and in a popup
  const starts = [...main.matchAll(/browserLogin\(([^)]*\)?)\)/g)].map((m) => m[1]);
  const plain = starts.filter((a) => !/^(?:origin = )?loginOrigin\(/.test(a) && a !== '');
  assert.deepEqual(plain, []);
  assert.ok(starts.filter((a) => /^loginOrigin\(/.test(a)).length >= 4, starts.join(' | '));
  assert.doesNotMatch(main, /googleDialog\(/, 'removed in 0.1.2 — a call left behind threw');
});
