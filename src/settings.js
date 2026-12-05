// App settings: a small JSON file in the user data folder. Only the app's own
// choices live here (language, site address, autostart, window size) — never
// passwords, cookies or anything of the account: the site keeps those itself.
import fs from 'node:fs';
import path from 'node:path';
import { LANGS, OUR_HOSTS } from './nav-rules.js';

const DEFAULTS = { lang: null, host: OUR_HOSTS[0], autostart: false, bounds: null, trayHintShown: false };

export function normSettings(raw) {
  const s = { ...DEFAULTS };
  if (!raw || typeof raw !== 'object') return s;
  if (LANGS.includes(raw.lang)) s.lang = raw.lang;
  if (OUR_HOSTS.includes(raw.host)) s.host = raw.host;
  s.autostart = raw.autostart === true;
  s.trayHintShown = raw.trayHintShown === true;
  const b = raw.bounds;
  if (b && [b.x, b.y, b.width, b.height].every((v) => Number.isFinite(v)) && b.width >= 400 && b.height >= 300 && b.width <= 20000 && b.height <= 20000) {
    s.bounds = { x: Math.round(b.x), y: Math.round(b.y), width: Math.round(b.width), height: Math.round(b.height), maximized: b.maximized === true };
  }
  return s;
}

export function createSettings(dir) {
  const file = path.join(dir, 'fire-settings.json');
  let data;
  try {
    data = normSettings(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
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
