// Self-update on macOS without a Developer ID (src/mac-update.js): the feed,
// the zip of this processor, the hash, our bundle and version, the allowed
// addresses, where the app may replace itself and the swap script.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  BUNDLE_ID,
  FEED_URL,
  bundleRootOf,
  guardedFetch,
  hashMatches,
  isAllowedUpdateUrl,
  isNewer,
  parseLatestYml,
  pickZip,
  plistInfo,
  releaseAssetUrl,
  replaceable,
  sha512Of,
  swapScript,
  unpackedOk,
} from '../src/mac-update.js';

const H = (s) => createHash('sha512').update(s).digest('base64');
// latest-mac.yml as electron-builder writes it for two processors
const FEED = `version: 0.1.2
files:
  - url: BotHub-FiRe-0.1.2-mac-arm64.zip
    sha512: ${H('arm')}
    size: 120000000
  - url: BotHub-FiRe-0.1.2-mac-x64.zip
    sha512: ${H('x64')}
    size: 125000000
  - url: BotHub-FiRe-0.1.2-mac-arm64.dmg
    sha512: ${H('dmg')}
    size: 121000000
path: BotHub-FiRe-0.1.2-mac-arm64.zip
sha512: ${H('arm')}
releaseDate: '2026-12-09T10:00:00.000Z'
`;

test('feed: version and files of latest-mac.yml', () => {
  const f = parseLatestYml(FEED);
  assert.equal(f.version, '0.1.2');
  assert.equal(f.files.length, 3);
  assert.deepEqual(f.files[1], { url: 'BotHub-FiRe-0.1.2-mac-x64.zip', sha512: H('x64'), size: 125000000 });
  assert.deepEqual(parseLatestYml('garbage: [').files, []);
  assert.equal(isNewer('0.1.2', '0.1.1'), true);
  assert.equal(isNewer('0.1.10', '0.1.9'), true);
  assert.equal(isNewer('0.1.1', '0.1.1'), false);
  assert.equal(isNewer('1.0', '0.1.1'), false);
});

test('the zip of this processor; Rosetta gets the native arm64 one', () => {
  const f = parseLatestYml(FEED);
  assert.equal(pickZip(f, 'arm64').file, 'BotHub-FiRe-0.1.2-mac-arm64.zip');
  assert.equal(pickZip(f, 'x64').file, 'BotHub-FiRe-0.1.2-mac-x64.zip');
  assert.equal(pickZip(f, 'x64', { rosetta: true }).file, 'BotHub-FiRe-0.1.2-mac-arm64.zip');
  assert.equal(pickZip(f, 'x64').url, 'https://github.com/grx613/fire-trading-desktop/releases/download/v0.1.2/BotHub-FiRe-0.1.2-mac-x64.zip');
  assert.equal(pickZip(f, 'ia32'), null);
  assert.equal(pickZip({ version: '0.1.2', files: [] }, 'arm64'), null);
  // a bad hash or a path in the file name — no update
  assert.equal(pickZip({ version: '0.1.2', files: [{ url: 'x-mac-arm64.zip', sha512: 'short' }] }, 'arm64'), null);
  assert.equal(pickZip({ version: '0.1.2', files: [{ url: '../../evil-mac-arm64.zip', sha512: H('a') }] }, 'arm64'), null);
  assert.equal(releaseAssetUrl('0.1.2;rm', 'a.zip'), null);
});

test('hash: only the exact sha512 from the feed', () => {
  assert.equal(hashMatches(sha512Of(Buffer.from('arm')), H('arm')), true);
  assert.equal(hashMatches(sha512Of(Buffer.from('arm!')), H('arm')), false);
  assert.equal(hashMatches(sha512Of(Buffer.from('arm')), ''), false);
  assert.equal(hashMatches(undefined, H('arm')), false);
});

test('addresses: only releases of this repository on github.com, GitHub asset hosts after a redirect', () => {
  assert.equal(isAllowedUpdateUrl(FEED_URL), true);
  assert.equal(isAllowedUpdateUrl('https://github.com/grx613/fire-trading-desktop/releases/download/v0.1.2/a.zip'), true);
  for (const bad of [
    'http://github.com/grx613/fire-trading-desktop/releases/latest',
    'https://github.com/evil/fire-trading-desktop/releases/latest',
    'https://github.com/grx613/fire-trading-desktop/archive/main.zip',
    'https://github.com.evil.com/grx613/fire-trading-desktop/releases/x',
    'https://user@github.com/grx613/fire-trading-desktop/releases/x',
    'https://example.com/a.zip',
    'https://objects.githubusercontent.com/x',
  ]) assert.equal(isAllowedUpdateUrl(bad), false, bad);
  assert.equal(isAllowedUpdateUrl('https://objects.githubusercontent.com/x', { redirect: true }), true);
  assert.equal(isAllowedUpdateUrl('https://release-assets.githubusercontent.com/x', { redirect: true }), true);
  assert.equal(isAllowedUpdateUrl('https://evil.githubusercontent.com/x', { redirect: true }), false);
});

test('redirects are followed by hand, a foreign hop stops the download', async () => {
  const resp = (status, location) => ({ status, ok: status >= 200 && status < 300, headers: { get: (k) => (k === 'location' ? location : null) } });
  const seen = [];
  const good = async (u, o) => {
    seen.push(u);
    assert.equal(o.redirect, 'manual');
    return u.startsWith('https://github.com/') ? resp(302, 'https://release-assets.githubusercontent.com/f?sig=1') : resp(200);
  };
  assert.equal((await guardedFetch(good, FEED_URL)).status, 200);
  assert.equal(seen.length, 2);
  const evil = async () => resp(302, 'https://evil.example/a.zip');
  await assert.rejects(guardedFetch(evil, FEED_URL), /not allowed/);
  await assert.rejects(guardedFetch(good, 'https://example.com/latest-mac.yml'), /not allowed/);
  const loop = async (u) => resp(302, u);
  await assert.rejects(guardedFetch(loop, FEED_URL), /too many/);
  await assert.rejects(guardedFetch(async () => resp(404), FEED_URL), /404/);
});

test('the unpacked app: our bundle id and exactly the announced version', () => {
  const xml = (id, v) => `<?xml version="1.0"?><plist><dict><key>CFBundleIdentifier</key>\n\t<string>${id}</string><key>CFBundleShortVersionString</key><string>${v}</string></dict></plist>`;
  assert.deepEqual(plistInfo(xml(BUNDLE_ID, '0.1.2')), { id: BUNDLE_ID, version: '0.1.2' });
  assert.equal(unpackedOk(plistInfo(xml(BUNDLE_ID, '0.1.2')), { version: '0.1.2' }), true);
  assert.equal(unpackedOk(plistInfo(xml('com.evil.app', '0.1.2')), { version: '0.1.2' }), false);
  assert.equal(unpackedOk(plistInfo(xml(BUNDLE_ID, '0.1.1')), { version: '0.1.2' }), false);
  assert.equal(unpackedOk(plistInfo('not a plist'), { version: '0.1.2' }), false);
});

test('where the app may replace itself: not from the disk image, not translocated, only with write access', () => {
  assert.equal(bundleRootOf('/Applications/BotHub FiRe.app/Contents/MacOS/BotHub FiRe'), '/Applications/BotHub FiRe.app');
  assert.equal(bundleRootOf('/usr/bin/node'), null);
  assert.deepEqual(replaceable('/Applications/BotHub FiRe.app', { writable: true }), { ok: true });
  assert.equal(replaceable('/Volumes/BotHub FiRe 0.1.1/BotHub FiRe.app', { writable: true }).reason, 'dmg');
  assert.equal(replaceable('/private/var/folders/x/T/AppTranslocation/ABC/d/BotHub FiRe.app', { writable: true }).reason, 'translocated');
  assert.equal(replaceable('/Applications/BotHub FiRe.app', { writable: false }).reason, 'readonly');
  assert.equal(replaceable(null).reason, 'not-bundle');
});

test('the swap script: waits for the app, keeps the old one until the new one is in place, quotes paths', () => {
  const s = swapScript({ pid: 4242, oldApp: "/Users/o'neil/Apps/BotHub FiRe.app", newApp: '/tmp/u/app/BotHub FiRe.app', backup: "/Users/o'neil/Apps/BotHub FiRe.app.old-1" });
  assert.match(s, /kill -0 4242/);
  assert.match(s, /'\/Users\/o'\\''neil\/Apps\/BotHub FiRe\.app'/);
  assert.ok(s.indexOf("mv '/Users") < s.indexOf("mv '/tmp/u"), 'the old app moves aside first');
  assert.match(s, /then mv '\/Users\/o'\\''neil\/Apps\/BotHub FiRe\.app\.old-1' '\/Users\/o'\\''neil\/Apps\/BotHub FiRe\.app'; open/, 'on failure the old one goes back');
  assert.throws(() => swapScript({ pid: 0, oldApp: '/a', newApp: '/b', backup: '/c' }));
  assert.throws(() => swapScript({ pid: 1, oldApp: 'relative', newApp: '/b', backup: '/c' }));
  assert.throws(() => swapScript({ pid: 1, oldApp: '/a\nrm -rf /', newApp: '/b', backup: '/c' }));
});
