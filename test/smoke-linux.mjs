// Smoke test of a Linux build: start the AppImage on a private virtual screen,
// let it open the FiRe Trading terminal from the live site and check what
// loaded (the terminal root, the bridge, no Node in the page), with a screenshot.
//
//   node test/smoke-linux.mjs dist/FiRe-Trading-<v>-linux-x86_64.AppImage [--lang ru] [--out /tmp/fire-smoke]
//
// Env: XVFB — the Xvfb binary (default "Xvfb" from PATH), XVFB_LD — its
// LD_LIBRARY_PATH if it is not installed system-wide, XVFB_CWD — the directory it
// must start in (a relocated Xvfb finds xkbcomp relative to it), APP_LD — extra
// libraries for the app on a headless server without GTK/CUPS. The AppImage is
// unpacked (--appimage-extract) into a temporary folder and AppRun started from
// there, so FUSE is not needed. A free display from :90
// up is taken and stopped afterwards; no existing display is touched.
// The app runs in check mode (FIRE_DESKTOP_SELFTEST): its requests carry
// X-Bothub-Check and analytics counters are blocked — the run is not a visitor.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (k, d) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : d;
};
const appImage = path.resolve(args.find((a) => !a.startsWith('--') && !args[args.indexOf(a) - 1]?.startsWith('--')) || '');
if (!fs.existsSync(appImage)) {
  console.error('usage: node test/smoke-linux.mjs <AppImage> [--lang ru] [--out dir]');
  process.exit(2);
}
const lang = opt('--lang', 'ru');
const out = path.resolve(opt('--out', fs.mkdtempSync(path.join(os.tmpdir(), 'fire-smoke-'))));
fs.mkdirSync(out, { recursive: true });
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'fire-smoke-home-'));

let display = 90;
while (fs.existsSync(`/tmp/.X11-unix/X${display}`) || fs.existsSync(`/tmp/.X${display}-lock`)) display++;

const xvfb = spawn(process.env.XVFB || 'Xvfb', [`:${display}`, '-screen', '0', '1440x900x24', '-nolisten', 'tcp'], {
  env: { ...process.env, ...(process.env.XVFB_LD ? { LD_LIBRARY_PATH: process.env.XVFB_LD } : {}) },
  cwd: process.env.XVFB_CWD || process.cwd(),
  stdio: 'ignore',
});
const stopX = () => {
  try {
    xvfb.kill('SIGTERM');
  } catch {}
};
process.on('exit', stopX);

for (let i = 0; i < 50 && !fs.existsSync(`/tmp/.X11-unix/X${display}`); i++) await new Promise((r) => setTimeout(r, 100));
if (!fs.existsSync(`/tmp/.X11-unix/X${display}`)) {
  console.error('Xvfb did not start');
  process.exit(1);
}

const report = path.join(out, 'selftest.json');
const t0 = Date.now();
const env = {
  ...process.env,
  DISPLAY: `:${display}`,
  HOME: home,
  XDG_CONFIG_HOME: path.join(home, '.config'),
  LANG: { ru: 'ru_RU.UTF-8', en: 'en_US.UTF-8', es: 'es_ES.UTF-8', fr: 'fr_FR.UTF-8' }[lang] || 'en_US.UTF-8',
  LANGUAGE: lang,
  FIRE_DESKTOP_SELFTEST: report,
  ELECTRON_ENABLE_LOGGING: '0',
};
delete env.LD_LIBRARY_PATH;
if (process.env.APP_LD) env.LD_LIBRARY_PATH = process.env.APP_LD;
const unpack = fs.mkdtempSync(path.join(os.tmpdir(), 'fire-smoke-app-'));
const ex = spawnSync(appImage, ['--appimage-extract'], { cwd: unpack, stdio: 'ignore' });
if (ex.status !== 0) {
  console.error('cannot unpack the AppImage');
  process.exit(1);
}
// An AppImage cannot carry the setuid chrome-sandbox, and Ubuntu 24+ restricts
// unprivileged user namespaces, so the smoke run starts Chromium with
// --no-sandbox. The renderer sandbox flag and context isolation of the app
// windows stay on.
const child = spawn(path.join(unpack, 'squashfs-root', 'AppRun'), ['--no-sandbox'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
child.stdout.on('data', (d) => (log += d));
child.stderr.on('data', (d) => (log += d));
const code = await new Promise((r) => {
  const kill = setTimeout(() => {
    child.kill('SIGKILL');
    r(124);
  }, 150000);
  child.on('exit', (c) => {
    clearTimeout(kill);
    r(c);
  });
});
stopX();
fs.writeFileSync(path.join(out, 'app.log'), log);
// Which profile folders the run created: only «BotHub FiRe», none under the new name
let configDirs = [];
try {
  configDirs = fs.readdirSync(path.join(home, '.config')).filter((n) => n !== 'autostart');
} catch {}
fs.rmSync(home, { recursive: true, force: true });
fs.rmSync(unpack, { recursive: true, force: true });

let res = null;
try {
  res = JSON.parse(fs.readFileSync(report, 'utf8'));
} catch {}
console.log(JSON.stringify({ code, seconds: Math.round((Date.now() - t0) / 1000), out, configDirs, ...res }, null, 2));
// The profile stays where 0.1.2 kept it (src/profile.js): renaming the app to
// «FiRe Trading» must not lose the sign-in and settings
const profileOk = res?.profile?.userData === path.join(home, '.config', 'BotHub FiRe') && configDirs.includes('BotHub FiRe') && !configDirs.includes('FiRe Trading');
const ok = code === 0 && res?.ok && profileOk && new RegExp(`^https://fire\\.bothub\\.chat/${lang}/app/desktop/trading`).test(res.url || '') && /FiReDesktop\//.test(res.ua || '') && !/(BotHub ?FiRe|FiRe ?Trading)\//.test(res.ua || '');
process.exit(ok ? 0 : 1);
