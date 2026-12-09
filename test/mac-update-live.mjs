// Live check of the macOS self-update (src/mac-update.js) against the real
// latest release on GitHub, in the real Electron — on Linux as far as it goes:
//   1. in Electron's main process: latest-mac.yml through guardedFetch over
//      netFetch (net.request), the zip of the processor, its sha512 — and, for
//      comparison, the same feed through session.fetch, the way 0.1.1–0.1.4
//      asked (it fails: «Redirect was cancelled»);
//   2. here: the .app inside the zip — our bundle id and the announced version
//      (`ditto` on macOS, Python's zipfile elsewhere);
//   3. the swap script on a fake «Applications» folder: the old app from
//      «FiRe Trading.app» and from «BotHub FiRe.app» (updated from 0.1.2), with
//      and without starting it again (a fake `open`).
//
//   node test/mac-update-live.mjs [--arch arm64|x64] [--from 0.1.3]
//
// Env: ELECTRON — the Electron binary (default: the electron package of this
// folder), APP_LD — extra libraries for it on a headless server. Downloads one
// zip (~120 MB) into a temporary folder and removes it. Not part of `npm test`.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { BUNDLE_ID, isNewer, plistInfo, swapScript, unpackedOk, updateTarget } from '../src/mac-update.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
};
const ARCH = arg('arch', 'arm64');
const FROM = arg('from', '0.1.3');
const ELECTRON = process.env.ELECTRON || (await import('electron')).default;
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'fire-mac-update-live-'));
const results = [];
const check = (name, ok, extra = '') => {
  results.push(ok);
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ` — ${extra}` : ''}`);
};

// ---------- 1. Electron: feed, zip, sha512 ----------
const appDir = path.join(DIR, 'probe');
fs.mkdirSync(appDir);
fs.writeFileSync(path.join(appDir, 'package.json'), JSON.stringify({ name: 'mac-update-live', main: 'main.mjs', type: 'module' }));
fs.writeFileSync(
  path.join(appDir, 'main.mjs'),
  `import { app, net, session } from 'electron';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
const M = await import(${JSON.stringify(pathToFileURL(path.join(HERE, '..', 'src', 'mac-update.js')).href)});
const out = {};
app.whenReady().then(async () => {
  const ses = session.defaultSession;
  try {
    await M.guardedFetch((u, o) => ses.fetch(u, o), M.FEED_URL);
    out.sessionFetch = 'ok';
  } catch (e) {
    out.sessionFetch = String(e.message || e);
  }
  try {
    const get = M.netFetch((o) => net.request({ ...o, session: ses, useSessionCookies: false }));
    const feed = M.parseLatestYml(await (await M.guardedFetch(get, M.FEED_URL)).text());
    out.version = feed.version;
    const zip = M.pickZip(feed, process.env.ARCH);
    out.zip = zip && zip.file;
    const res = await M.guardedFetch(get, zip.url);
    const hash = createHash('sha512');
    const file = fs.createWriteStream(process.env.ZIP_OUT);
    const rd = res.body.getReader();
    let size = 0;
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      size += value.length;
      hash.update(value);
      if (!file.write(value)) await new Promise((r) => file.once('drain', r));
    }
    await new Promise((r) => file.end(r));
    out.size = size;
    out.sizeOk = size === zip.size;
    out.hashOk = M.hashMatches(hash.digest('base64'), zip.sha512);
  } catch (e) {
    out.err = String(e.message || e);
  }
  console.log('RESULT ' + JSON.stringify(out));
  app.exit(0);
});
`,
);
const zipFile = path.join(DIR, 'update.zip');
const env = { ...process.env, ARCH, ZIP_OUT: zipFile };
delete env.ELECTRON_RUN_AS_NODE;
if (process.env.APP_LD) env.LD_LIBRARY_PATH = process.env.APP_LD;
const eargs = process.platform === 'linux' ? ['--no-sandbox', '--ozone-platform=headless', appDir] : [appDir];
const outText = await new Promise((resolve) => {
  const c = spawn(ELECTRON, eargs, { env, stdio: ['ignore', 'pipe', 'ignore'] });
  let s = '';
  c.stdout.on('data', (d) => (s += d));
  c.on('close', () => resolve(s));
});
const line = outText.split('\n').find((l) => l.startsWith('RESULT '));
const r = line ? JSON.parse(line.slice(7)) : { err: 'Electron gave no result' };
check('session.fetch cannot stop at a redirect (why 0.1.1–0.1.4 never updated)', r.sessionFetch !== 'ok', r.sessionFetch);
check(`feed: ${r.version} is newer than ${FROM}`, Boolean(r.version) && isNewer(r.version, FROM));
check(`zip of ${ARCH}: ${r.zip}`, Boolean(r.zip) && r.zip.endsWith(`-mac-${ARCH}.zip`), r.err || '');
check(`downloaded through every redirect, ${r.size} bytes, size as in the feed`, Boolean(r.sizeOk));
check('sha512 matches the feed', Boolean(r.hashOk));

// ---------- 2. the .app inside ----------
let appName = null;
let info = null;
if (r.hashOk) {
  const unpack = path.join(DIR, 'app');
  fs.mkdirSync(unpack);
  const un =
    process.platform === 'darwin'
      ? spawnSync('/usr/bin/ditto', ['-x', '-k', zipFile, unpack])
      : spawnSync('python3', ['-I', '-c', 'import sys, zipfile; z = zipfile.ZipFile(sys.argv[1]); [z.extract(n, sys.argv[2]) for n in z.namelist() if n.count("/") <= 2 and n.endswith("Contents/Info.plist")]', zipFile, unpack]);
  const apps = un.status === 0 ? fs.readdirSync(unpack).filter((n) => n.endsWith('.app')) : [];
  appName = apps.length === 1 ? apps[0] : null;
  if (appName) info = plistInfo(fs.readFileSync(path.join(unpack, appName, 'Contents', 'Info.plist'), 'utf8'));
}
fs.rmSync(zipFile, { force: true });
check(`one .app in the zip: ${appName}`, appName === 'FiRe Trading.app');
check(`Info.plist: ${info?.id} ${info?.version}`, Boolean(info) && info.id === BUNDLE_ID && unpackedOk(info, { version: r.version }));

// ---------- 3. the swap on a fake «Applications» ----------
const bin = path.join(DIR, 'bin');
fs.mkdirSync(bin);
const opened = path.join(DIR, 'opened.txt');
fs.writeFileSync(path.join(bin, 'open'), `#!/bin/sh\necho "$1" >> '${opened}'\n`, { mode: 0o755 });
const plist = (v) => `<?xml version="1.0"?><plist><dict><key>CFBundleIdentifier</key><string>${BUNDLE_ID}</string><key>CFBundleShortVersionString</key><string>${v}</string></dict></plist>`;
const mkApp = (p, v) => {
  fs.mkdirSync(path.join(p, 'Contents'), { recursive: true });
  fs.writeFileSync(path.join(p, 'Contents', 'Info.plist'), plist(v));
};
const versionAt = (p) => (fs.existsSync(path.join(p, 'Contents', 'Info.plist')) ? plistInfo(fs.readFileSync(path.join(p, 'Contents', 'Info.plist'), 'utf8')).version : null);
for (const [oldName, relaunch] of [
  ['FiRe Trading.app', true],
  ['FiRe Trading.app', false],
  ['BotHub FiRe.app', true],
]) {
  const apps = fs.mkdtempSync(path.join(DIR, 'Applications-'));
  const oldApp = path.join(apps, oldName);
  mkApp(oldApp, FROM);
  const staged = fs.mkdtempSync(path.join(DIR, 'staged-'));
  const newApp = path.join(staged, 'FiRe Trading.app');
  mkApp(newApp, r.version || '9.9.9');
  fs.rmSync(opened, { force: true });
  const target = updateTarget(oldApp, 'FiRe Trading.app', { exists: (p) => fs.existsSync(p) });
  // the «app» is a short process the script waits for (not our child: a
  // finished child of a blocked Node stays a zombie and «kill -0» still sees it)
  const app = { pid: Number(spawnSync('/bin/sh', ['-c', 'sleep 1 >/dev/null 2>&1 & echo $!']).stdout.toString().trim()) };
  const script = path.join(staged, 'swap.sh');
  fs.writeFileSync(script, swapScript({ pid: app.pid, oldApp, newApp, target, backup: `${oldApp}.old-1`, relaunch }), { mode: 0o700 });
  const sw = spawnSync('/bin/sh', [script], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
  const left = fs.readdirSync(apps).sort();
  const started = fs.existsSync(opened) ? fs.readFileSync(opened, 'utf8').trim() : '';
  check(
    `swap ${oldName} → ${r.version}${relaunch ? '' : ' on quit'}: ${left.join(', ')}${started ? `, started ${path.basename(started)}` : ', not started'}`,
    sw.status === 0 && left.length === 1 && left[0] === 'FiRe Trading.app' && versionAt(path.join(apps, 'FiRe Trading.app')) === (r.version || '9.9.9') && (relaunch ? started === path.join(apps, 'FiRe Trading.app') : !started),
  );
}

fs.rmSync(DIR, { recursive: true, force: true });
const failed = results.filter((x) => !x).length;
console.log(failed ? `${failed} of ${results.length} failed` : `all ${results.length} passed`);
process.exit(failed ? 1 : 0);
