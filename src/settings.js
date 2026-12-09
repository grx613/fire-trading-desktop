// App settings: a small JSON file in the user data folder. Only the app's own
// choices live here (language, site address, autostart, window size, theme, the
// random install number of the usage statistics and whether to send them) —
// never passwords, cookies or anything of the account: the site keeps those itself.
import fs from 'node:fs';
import path from 'node:path';
import { LANGS, OUR_HOSTS } from './nav-rules.js';
import { isInstallId } from './stats.js';

// Themes of the site (the `theme` cookie of the site; lib/themes.js there)
export const THEMES = ['aurora', 'aurora-light', 'portfolio', 'space', 'beach', 'forest', 'city', 'bunker', 'excel'];

// railNarrow — the section rail on the left is narrow (icons only; View →
// Narrow sidebar, the button at its bottom). The pages draw it; preload.cjs
// puts the class on them.
// lastVersion — the version that last ran (0.1.1 did not write it): the app
// knows it has just been updated (main.js, «one sign-in after the keychain change»)
// host — the site address the app talks to (domains.js): hostManual — picked in
// the menu, hostFailedAt — when .chat last did not answer the probe
const DEFAULTS = { lang: null, host: OUR_HOSTS[0], hostManual: false, hostFailedAt: 0, autostart: false, bounds: null, trayHintShown: false, theme: null, installId: null, stats: true, lastVersion: null, railNarrow: false };

export function normSettings(raw) {
  const s = { ...DEFAULTS };
  if (!raw || typeof raw !== 'object') return s;
  if (LANGS.includes(raw.lang)) s.lang = raw.lang;
  if (OUR_HOSTS.includes(raw.host)) s.host = raw.host;
  s.hostManual = raw.hostManual === true;
  if (Number.isFinite(raw.hostFailedAt) && raw.hostFailedAt > 0) s.hostFailedAt = Math.floor(raw.hostFailedAt);
  s.autostart = raw.autostart === true;
  s.trayHintShown = raw.trayHintShown === true;
  if (THEMES.includes(raw.theme)) s.theme = raw.theme;
  if (isInstallId(raw.installId)) s.installId = raw.installId;
  s.stats = raw.stats !== false;
  s.railNarrow = raw.railNarrow === true;
  if (typeof raw.lastVersion === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(raw.lastVersion)) s.lastVersion = raw.lastVersion;
  const b = raw.bounds;
  if (b && [b.x, b.y, b.width, b.height].every((v) => Number.isFinite(v)) && b.width >= 400 && b.height >= 300 && b.width <= 20000 && b.height <= 20000) {
    s.bounds = { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height), maximized: b.maximized === true };
  }
  return s;
}

export function createSettings(dir) {
  const file = path.join(dir, 'fire-settings.json');
  let data;
  let fresh = false; // no settings file yet: the first run on this computer
  try {
    data = normSettings(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    fresh = !fs.existsSync(file);
    data = normSettings(null);
  }
  let timer = null;
  const save = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2));
        fs.renameSync(`${file}.tmp`, file);
      } catch {}
    }, 300);
  };
  return {
    fresh,
    get: (k) => data[k],
    set(k, v) {
      data = normSettings({ ...data, [k]: v });
      save();
    },
    flush() {
      if (!timer) return;
      clearTimeout(timer);
      try {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(file, JSON.stringify(data, null, 2));
      } catch {}
    },
  };
}
