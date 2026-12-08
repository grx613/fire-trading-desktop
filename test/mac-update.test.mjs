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
  LEGACY_BUNDLE,
  legacyRemovable,
  legacySibling,
  ownBundleName,
  parseLatestYml,
  pickZip,
  plistInfo,
  releaseAssetUrl,
  renamePlan,
  renameScript,
  replaceable,
  sha512Of,
  swapScript,
  unpackedOk,
  updateTarget,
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

// The rename of 0.1.3 («BotHub FiRe.app» → «FiRe Trading.app»): the update from
// 0.1.2 (its own swap script) puts 0.1.3 at the old path; one app must remain,
// under the new name, and the pinned/login copy must not be lost.
const OLD = '/Applications/BotHub FiRe.app';
const NEW = '/Applications/FiRe Trading.app';
const OLD_EXE = `${OLD}/Contents/MacOS/FiRe Trading`;
const NEW_EXE = `${NEW}/Contents/MacOS/FiRe Trading`;

test('rename: the app knows its own .app name from its executable', () => {
  assert.equal(LEGACY_BUNDLE, 'BotHub FiRe.app');
  assert.equal(ownBundleName(OLD_EXE), 'FiRe Trading.app');
  assert.equal(ownBundleName(NEW_EXE), 'FiRe Trading.app');
  assert.equal(ownBundleName('/usr/bin/node'), null);
});

test('rename: 0.1.3 started from «BotHub FiRe.app» takes its own name after quitting', () => {
  assert.deepEqual(renamePlan(OLD_EXE, { writable: true }), { from: OLD, to: NEW });
  // Already named so, cannot write, from the disk image, translocated — nothing
  assert.equal(renamePlan(NEW_EXE, { writable: true }), null);
  assert.equal(renamePlan(OLD_EXE, { writable: false }), null);
  assert.equal(renamePlan('/Volumes/FiRe Trading 0.1.3/FiRe Trading.app/Contents/MacOS/FiRe Trading', { writable: true }), null);
  assert.equal(renamePlan(`/private/var/folders/x/T/AppTranslocation/A/d/BotHub FiRe.app/Contents/MacOS/FiRe Trading`, { writable: true }), null);
  // «FiRe Trading.app» is there already (dragged from the disk image) — no overwrite
  assert.equal(renamePlan(OLD_EXE, { writable: true, exists: (p) => p === NEW }), null);
  // An app installed elsewhere keeps its folder
  assert.deepEqual(renamePlan('/Users/u/Apps/BotHub FiRe.app/Contents/MacOS/FiRe Trading', { writable: true }), { from: '/Users/u/Apps/BotHub FiRe.app', to: '/Users/u/Apps/FiRe Trading.app' });
});

test('rename script: waits for the app, renames only if the new name is free, does not relaunch', () => {
  const s = renameScript({ pid: 77, from: OLD, to: NEW });
  assert.match(s, /kill -0 77/);
  assert.match(s, /\[ -e '\/Applications\/FiRe Trading\.app' \] && exit 0/);
  assert.match(s, /mv '\/Applications\/BotHub FiRe\.app' '\/Applications\/FiRe Trading\.app'/);
  assert.doesNotMatch(s, /\bopen\b/);
  assert.ok(s.indexOf('kill -0') < s.indexOf('mv '), 'waits first');
  assert.throws(() => renameScript({ pid: 1, from: OLD, to: '/Users/u/FiRe Trading.app' }), /path/, 'same folder only');
  assert.throws(() => renameScript({ pid: 1, from: OLD, to: OLD }), /path/);
  assert.throws(() => renameScript({ pid: 1, from: OLD, to: '/Applications/x\n.app' }), /path/);
  assert.throws(() => renameScript({ pid: 0, from: OLD, to: NEW }), /pid/);
});

test('update target: the new app lands under its own name, the old folder goes', () => {
  assert.equal(updateTarget(OLD, 'FiRe Trading.app'), NEW);
  assert.equal(updateTarget(NEW, 'FiRe Trading.app'), NEW);
  // The name is taken by another copy — in place, nothing overwritten
  assert.equal(updateTarget(OLD, 'FiRe Trading.app', { exists: (p) => p === NEW }), OLD);
  assert.equal(updateTarget(OLD, '../evil.app'), OLD);
  assert.equal(updateTarget(OLD, '.hidden.app'), OLD);
  const s = swapScript({ pid: 9, oldApp: OLD, newApp: '/tmp/u/app/FiRe Trading.app', backup: `${OLD}.old-1`, target: NEW });
  // The old one moves aside first, the new one goes to the target, the backup is removed
  assert.ok(s.indexOf(`mv '${OLD}' '${OLD}.old-1'`) < s.indexOf(`mv '/tmp/u/app/FiRe Trading.app' "$t"`));
  assert.match(s, /^t='\/Applications\/FiRe Trading\.app'$/m);
  // Taken by the time the script runs — the old place
  assert.match(s, /if \[ "\$t" != '\/Applications\/BotHub FiRe\.app' \] && \[ -e "\$t" \]; then t='\/Applications\/BotHub FiRe\.app'; fi/);
  assert.match(s, /^open "\$t"$/m);
  assert.match(s, /then mv '\/Applications\/BotHub FiRe\.app\.old-1' '\/Applications\/BotHub FiRe\.app'; open/, 'failure puts the old one back');
  // Without a target — as before, in place
  assert.match(swapScript({ pid: 9, oldApp: OLD, newApp: '/tmp/n.app', backup: '/tmp/b' }), /^t='\/Applications\/BotHub FiRe\.app'$/m);
});

test('old copy next to the new app: to the Trash only if ours and not newer', () => {
  assert.equal(legacySibling(NEW_EXE), OLD);
  assert.equal(legacySibling(OLD_EXE), null, 'the app is that copy');
  assert.equal(legacySibling('/Volumes/FiRe Trading/FiRe Trading.app/Contents/MacOS/FiRe Trading'), null);
  assert.equal(legacyRemovable({ id: BUNDLE_ID, version: '0.1.2' }, '0.1.3'), true);
  assert.equal(legacyRemovable({ id: BUNDLE_ID, version: '0.1.3' }, '0.1.3'), true);
  assert.equal(legacyRemovable({ id: BUNDLE_ID, version: '0.2.0' }, '0.1.3'), false, 'a newer copy stays');
  assert.equal(legacyRemovable({ id: 'com.other', version: '0.1.0' }, '0.1.3'), false, 'not ours');
  assert.equal(legacyRemovable({ id: BUNDLE_ID, version: null }, '0.1.3'), false);
  assert.equal(legacyRemovable(null, '0.1.3'), false);
});

test('the feed of 0.1.3 (new file names) still gives the zip of this processor', () => {
  // 0.1.2 picks the zip by its ending only, so it updates to «FiRe-Trading-…» files
  const feed = parseLatestYml(`version: 0.1.3\nfiles:\n  - url: FiRe-Trading-0.1.3-mac-arm64.zip\n    sha512: ${H('a')}\n    size: 1\n  - url: FiRe-Trading-0.1.3-mac-x64.zip\n    sha512: ${H('x')}\n    size: 1\n`);
  assert.equal(pickZip(feed, 'arm64').url, 'https://github.com/grx613/fire-trading-desktop/releases/download/v0.1.3/FiRe-Trading-0.1.3-mac-arm64.zip');
  assert.equal(pickZip(feed, 'x64').file, 'FiRe-Trading-0.1.3-mac-x64.zip');
});
