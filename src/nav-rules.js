// Pure rules of the desktop app: which address may open inside the app window,
// which goes to the system browser, which permission a page gets, the start
// address, the language and the keyboard shortcuts. No Electron here, so the
// rules are tested by plain `node --test` (test/nav-rules.test.mjs).
//
// The window shows only our site (https, OUR_HOSTS). Everything else opens in
// the system browser (https only) or is dropped. One narrow exception — the
// sign-in pages of the providers the site supports (AUTH_DOMAINS): they may
// open in the window only as a step started from a sign-in page of our site,
// and only until the flow returns to our site.

export const OUR_HOSTS = ['fire.bothub.chat', 'fire.bothub.ru'];
export const DEFAULT_HOST = 'fire.bothub.chat';
export const LANGS = ['ru', 'en', 'es', 'fr'];

// Sign-in providers (registrable domains: the host itself or its subdomain).
// Google is not here: it refuses sign-in inside embedded windows — the app
// explains that in a dialog instead (GOOGLE_HOSTS).
export const AUTH_DOMAINS = ['telegram.org', 'yandex.ru', 'ya.ru', 'vk.ru', 'vk.com'];
export const GOOGLE_HOSTS = ['accounts.google.com'];
// Providers whose sign-in comes as a popup window (window.open from the page)
export const AUTH_POPUP_DOMAINS = ['telegram.org'];

// Permissions a page of our site may get. Not here (always denied): camera,
// microphone, geolocation, clipboard read, MIDI, HID, USB, serial, screen capture…
export const ALLOWED_PERMISSIONS = ['notifications', 'fullscreen', 'clipboard-sanitized-write'];

const parse = (u) => {
  try {
    return new URL(String(u || ''));
  } catch {
    return null;
  }
};

const underDomain = (host, list) => list.some((d) => host === d || host.endsWith(`.${d}`));

/** Is this an https address of our site. */
export function isOurUrl(u) {
  const url = parse(u);
  return Boolean(url && url.protocol === 'https:' && OUR_HOSTS.includes(url.hostname) && !url.port && !url.username && !url.password);
}

/**
 * What an address is:
 *   'ours'     — our site over https
 *   'auth'     — a sign-in provider over https
 *   'google'   — Google sign-in (does not work in an embedded window)
 *   'external' — any other https address: the system browser
 *   'block'    — everything else (http, file:, javascript:, data:, custom schemes, garbage)
 */
export function classifyUrl(u) {
  const url = parse(u);
  if (!url || url.protocol !== 'https:' || url.username || url.password) return 'block';
  const host = url.hostname.toLowerCase();
  if (OUR_HOSTS.includes(host)) return url.port ? 'block' : 'ours';
  if (GOOGLE_HOSTS.includes(host)) return 'google';
  if (underDomain(host, AUTH_DOMAINS)) return 'auth';
  return 'external';
}

// Sign-in pages of our site: /login, /register, /me (linking a provider), the
// provider steps /login/<provider>, /auth/<provider>[/callback], with or without
// a language prefix.
const LOGIN_PATH = /^\/(?:(?:ru|en|es|fr)\/)?(?:login|register|me|auth)(?:\/|$)/;

/** Is this a sign-in page of our site (the only place a sign-in flow may start from). */
export function isLoginPage(u) {
  if (!isOurUrl(u)) return false;
  return LOGIN_PATH.test(parse(u).pathname);
}

/**
 * A navigation of the main frame of a window (a link, a form, a server redirect).
 * from — the page (or the redirected address) the navigation comes from,
 * to — where it goes, authFlow — the window is in the middle of a sign-in.
 * Answer: { action: 'allow' | 'external' | 'google' | 'block', authFlow }.
 * 'external' — open `to` in the system browser and keep the window where it is.
 */
export function decideNavigation({ from, to, authFlow = false }) {
  const kind = classifyUrl(to);
  if (kind === 'ours') return { action: 'allow', authFlow: false };
  if (kind === 'auth') {
    if (authFlow) return { action: 'allow', authFlow: true };
    if (isLoginPage(from)) return { action: 'allow', authFlow: true };
    return { action: 'external', authFlow: false };
  }
  if (kind === 'google') return { action: isLoginPage(from) || authFlow ? 'google' : 'external', authFlow };
  if (kind === 'external') return { action: 'external', authFlow };
  return { action: 'block', authFlow };
}

/**
 * window.open / target=_blank from a page.
 * Answer: 'window' (a new app window with our page), 'auth-popup' (the sign-in
 * popup of a provider, in a sandboxed child window), 'external', 'google', 'block'.
 */
export function decideWindowOpen({ opener, to, authFlow = false }) {
  const kind = classifyUrl(to);
  if (kind === 'ours') return 'window';
  if (kind === 'auth') {
    const host = parse(to).hostname.toLowerCase();
    if (underDomain(host, AUTH_POPUP_DOMAINS) && (isLoginPage(opener) || authFlow)) return 'auth-popup';
    return 'external';
  }
  if (kind === 'google') return isLoginPage(opener) ? 'google' : 'external';
  if (kind === 'external') return 'external';
  return 'block';
}

/** May shell.openExternal open this address (https only, never our own scheme tricks). */
export function canOpenExternal(u) {
  const kind = classifyUrl(u);
  return kind === 'external' || kind === 'auth' || kind === 'google' || kind === 'ours';
}

/**
 * A permission request or check from a page. origin — the requesting URL or
 * origin. Only our site, only ALLOWED_PERMISSIONS.
 */
export function decidePermission(permission, origin) {
  if (!ALLOWED_PERMISSIONS.includes(permission)) return false;
  const u = parse(origin);
  if (!u) return false;
  return u.protocol === 'https:' && OUR_HOSTS.includes(u.hostname) && !u.port;
}

/** Language of a system locale ('ru-RU', 'es_419', 'fr') → one of LANGS, English otherwise. */
export function langFromLocale(locale) {
  const l = String(locale || '').toLowerCase().slice(0, 2);
  return LANGS.includes(l) ? l : 'en';
}

/** Language of a page of our site from its path (/ru/…, /en/…); null — no prefix or not ours. */
export function langFromUrl(u) {
  if (!isOurUrl(u)) return null;
  const m = /^\/(ru|en|es|fr)(?:\/|$)/.exec(parse(u).pathname);
  return m ? m[1] : null;
}

/** The address the app opens: the FiRe Trading terminal in the chosen language on the chosen host. */
export function startUrl({ lang, host } = {}) {
  const h = OUR_HOSTS.includes(host) ? host : DEFAULT_HOST;
  const l = LANGS.includes(lang) ? lang : 'en';
  return `https://${h}/${l}/trading`;
}

/** A section of the site in the current language: the language and host follow the page. */
export function sectionUrl(section, current, fallback = {}) {
  const paths = { trading: 'trading', alerts: 'alerts', news: '', portfolio: 'portfolio' };
  if (!(section in paths)) return null;
  const cur = isOurUrl(current) ? parse(current) : null;
  const host = cur ? cur.hostname : OUR_HOSTS.includes(fallback.host) ? fallback.host : DEFAULT_HOST;
  const lang = langFromUrl(current) || (LANGS.includes(fallback.lang) ? fallback.lang : 'en');
  return `https://${host}/${lang}${paths[section] ? `/${paths[section]}` : ''}`;
}

// App shortcuts. They avoid the keys of the terminal itself (letters and digits
// without modifiers, Alt+letter, Alt+digit, Esc, Delete, Ctrl+Z/Y/C/V, Space,
// arrows): see public/fire-charts/features/keys.js of the site.
// mod — Cmd on macOS, Ctrl elsewhere.
export const SHORTCUTS = [
  { action: 'new-window', key: 'n', mod: true },
  { action: 'reload', key: 'r', mod: true },
  { action: 'reload', key: 'F5' },
  { action: 'close-window', key: 'w', mod: true },
  { action: 'quit', key: 'q', mod: true },
  { action: 'zoom-in', key: '=', mod: true },
  { action: 'zoom-in', key: '+', mod: true },
  { action: 'zoom-out', key: '-', mod: true },
  { action: 'zoom-reset', key: '0', mod: true },
  { action: 'fullscreen', key: 'F11' },
  { action: 'back', key: '[', mod: true },
  { action: 'forward', key: ']', mod: true },
  { action: 'open-trading', key: '1', mod: true },
  { action: 'open-alerts', key: '2', mod: true },
  { action: 'open-news', key: '3', mod: true },
  { action: 'open-portfolio', key: '4', mod: true },
  { action: 'copy-link', key: 'l', mod: true, shift: true },
];

/** Accelerator string of a shortcut for Electron menus ('CmdOrCtrl+N'). */
export function accelerator(s) {
  const key = s.key.length === 1 ? s.key.toUpperCase() : s.key;
  return [s.mod && 'CmdOrCtrl', s.shift && 'Shift', key === '=' ? 'Plus' : key === '+' ? 'Plus' : key].filter(Boolean).join('+');
}

/**
 * The action of a key press (Electron `before-input-event` input) or null.
 * platform — process.platform.
 */
export function shortcutFor(input, platform) {
  if (!input || input.type !== 'keyDown') return null;
  const mod = platform === 'darwin' ? Boolean(input.meta) && !input.control : Boolean(input.control) && !input.meta;
  const plain = !input.control && !input.meta;
  for (const s of SHORTCUTS) {
    if (s.mod ? !mod : !plain) continue;
    if (Boolean(s.shift) !== Boolean(input.shift) && !(s.key === '+' || s.key === '=')) continue;
    if (input.alt) continue;
    const k = String(input.key || '');
    if (k.length === 1 ? k.toLowerCase() === s.key : k === s.key) return s.action;
  }
  return null;
}

/**
 * The app's User-Agent: the usual Chromium one with the app token
 * "<name>/<version>" replaced by "FiReDesktop/<version>". The site does not
 * change its HTML by User-Agent (the page cache does not vary on it); the token
 * only shows the app in logs and stats.
 */
export function desktopUserAgent(ua, version, names = []) {
  let s = String(ua || '');
  // Chromium writes the product name without spaces ("BotHubFiRe/0.1.0")
  const all = names.flatMap((n) => (n ? [String(n), String(n).replace(/\s+/g, '')] : []));
  for (const n of new Set(all)) {
    const esc = String(n).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    s = s.replace(new RegExp(`\\s?${esc}\\/[\\w.+-]+`, 'g'), '');
  }
  s = s.replace(/\s?FiReDesktop\/[\w.+-]+/g, '').trim();
  return `${s} FiReDesktop/${version}`.trim();
}

/**
 * Alerts come to every open window of the account (the site's socket sends to
 * each), so one alert would pop up once per window. The gate lets one through
 * per tag in windowMs; a repeat ("again", once a minute) after that passes.
 */
export function createNotifyGate({ windowMs = 10000, max = 200 } = {}) {
  const seen = new Map();
  return (tag, now = Date.now()) => {
    if (!tag) return true;
    const at = seen.get(tag);
    if (at != null && now - at < windowMs) return false;
    seen.set(tag, now);
    if (seen.size > max) seen.delete(seen.keys().next().value);
    return true;
  };
}
