// The app is «FiRe Trading» since 0.1.3 (up to 0.1.2 «BotHub FiRe»). What
// people see carries the new name; what installed copies depend on does not
// move: appId, package name, the Windows .exe, the profile folder, the Linux
// internal name. Catches a rename that would leave people signed out, with two
// apps side by side or without updates.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_NAME, LEGACY_NAME, internalName, profileDir } from '../src/profile.js';
import { linuxExec, linuxDesktopEntry, LINUX_BIN } from '../src/autostart.js';
import { KEYS, rowOf } from '../src/i18n.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const yml = read('electron-builder.yml');
const val = (key) => yml.match(new RegExp(`^\\s*${key}: (.+)$`, 'm'))?.[1].trim();

test('visible name — FiRe Trading; ids and paths of installed copies — unchanged', () => {
  assert.equal(APP_NAME, 'FiRe Trading');
  assert.equal(LEGACY_NAME, 'BotHub FiRe');
  assert.equal(val('productName'), APP_NAME);
  assert.equal(val('shortcutName'), APP_NAME);
  assert.match(yml, /^\s+Name: FiRe Trading$/m, 'Linux .desktop name');
  // Updates, notifications, Play/Flathub ids and the package name stay
  assert.equal(val('appId'), 'chat.bothub.fire');
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.productName, APP_NAME);
  assert.equal(pkg.name, 'bothub-fire', 'deb/rpm package name and the update cache folder');
  assert.equal(pkg.desktopName, 'bothub-fire.desktop');
  // Windows: the .exe keeps its name — the installer then renames the shortcuts
  // in place on update (keepShortcuts needs the old .exe path) and pins keep working
  assert.match(yml, /^win:\n(?:\s.*\n)*?\s+executableName: BotHub FiRe$/m);
  assert.match(yml, /^linux:\n(?:\s.*\n)*?\s+executableName: bothub-fire$/m);
  // Linux window class = the internal name, which stays the old one (profile.js)
  assert.match(yml, /StartupWMClass: BotHub FiRe$/m);
});

test('profile folder stays «BotHub FiRe» on every system; Linux keeps the internal name', () => {
  // path.join of the system the test runs on (Windows CI: backslashes — v0.1.3 CI failure)
  assert.equal(profileDir('/Users/u/Library/Application Support'), path.join('/Users/u/Library/Application Support', 'BotHub FiRe'));
  assert.equal(path.basename(profileDir(path.join('C:', 'Users', 'u', 'AppData', 'Roaming'))), 'BotHub FiRe');
  // Linux: the keyring entry of the cookie key is named after the app
  assert.equal(internalName('linux'), LEGACY_NAME);
  assert.equal(internalName('darwin'), null);
  assert.equal(internalName('win32'), null);
});

test('main.js fixes the profile before anything reads it', () => {
  const main = read('src/main.js');
  const at = (s) => {
    const i = main.indexOf(s);
    assert.ok(i >= 0, s);
    return i;
  };
  const setPath = at("app.setPath('userData', profileDir(app.getPath('appData')))");
  assert.ok(at("app.setName(internalName(process.platform))") < setPath);
  // The cookie file check, the single-instance lock and settings read userData
  assert.ok(setPath < at('const HAD_SESSION ='));
  assert.ok(setPath < at('app.requestSingleInstanceLock()'));
  assert.ok(setPath < at('createSettings(app.getPath'));
  // The window and notifications carry the new name, nowhere the old literal
  assert.doesNotMatch(main.replace(/^\s*\/\/.*$/gm, ''), /'BotHub FiRe'/);
});

test('strings of the app call it FiRe Trading', () => {
  // Not even «about» (owner, 09.12.2026: no «BotHub FiRe» in the app names) — it names both site addresses
  for (const k of KEYS) {
    for (const l of ['ru', 'en', 'es', 'fr']) assert.doesNotMatch(rowOf(k)[l], /BotHub FiRe/, `${k}.${l}`);
  }
  for (const k of ['tooltip', 'tooltipUnread', 'updateNoWrite', 'loginBackText']) assert.match(rowOf(k).en, /FiRe Trading/, k);
  for (const l of ['ru', 'en', 'es', 'fr']) assert.match(rowOf('aboutText')[l], /^FiRe Trading \{v\}[^]*fire\.bothub\.chat · fire\.bothub\.ru$/, l);
  assert.match(linuxDesktopEntry('/x/a.AppImage'), /^Name=FiRe Trading$/m);
});

test('Linux autostart starts a path that survives updates', () => {
  // AppImage — that file (after an update: the new file, appimage-filename-updated)
  assert.equal(linuxExec({ appImage: '/home/u/FiRe-Trading-0.1.3-linux-x86_64.AppImage', execPath: '/tmp/.mount/bothub-fire' }), '/home/u/FiRe-Trading-0.1.3-linux-x86_64.AppImage');
  // .deb/.rpm: /opt/<product name> moved with the rename — the /usr/bin link stays
  const real = (p) => ({ [LINUX_BIN]: '/opt/FiRe Trading/bothub-fire' })[p] || p;
  assert.equal(linuxExec({ execPath: '/opt/FiRe Trading/bothub-fire', realpath: real }), LINUX_BIN);
  // Not the package's binary (unpacked by hand) — the binary itself
  assert.equal(linuxExec({ execPath: '/home/u/fire/bothub-fire', realpath: real }), '/home/u/fire/bothub-fire');
  const none = (p) => {
    if (p === LINUX_BIN) throw new Error('ENOENT');
    return p;
  };
  assert.equal(linuxExec({ execPath: '/home/u/fire/bothub-fire', realpath: none }), '/home/u/fire/bothub-fire');
});

test('Homebrew cask: token and .app fire-trading, zap keeps the profile folder', () => {
  // The owner: the package is fire-trading too; the tap maps the old token in cask_renames.json
  assert.ok(!fs.existsSync(path.join(ROOT, 'packaging/homebrew/bothub-fire.rb')), 'old cask file');
  const rb = read('packaging/homebrew/fire-trading.rb');
  assert.match(rb, /^cask "fire-trading" do$/m);
  assert.match(rb, /brew install --cask grx613\/tap\/fire-trading$/m);
  assert.match(rb, /^\s+app "FiRe Trading\.app"$/m);
  assert.match(rb, /^\s+name "FiRe Trading"$/m);
  assert.match(rb, /"~\/Library\/Application Support\/BotHub FiRe",/);
  assert.match(rb, /"~\/Library\/Logs\/FiRe Trading",/);
  assert.match(rb, /chat\.bothub\.fire\.plist/);
});
