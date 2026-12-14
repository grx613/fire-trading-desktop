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

// The app is a product of its own, and navigation never leaves it (since 0.1.6,
// the owner 09.12.2026: «it must not take the user to the site»; site README,
// «Режим приложения» → «Навигация не выходит из приложения»). Every page of our
// site stays in the app window: the site draws each of them bare for the app
// (the `fireapp` cookie), with the rail of sections. The pages that have an app
// view of their own are rewritten to it: the site's news feed (/<lang>,
// /<lang>?cat=…) → the app news feed with the same query, the site's terminal and
// a shared chart → the app terminal, the app pages of another platform → ours.
// Only foreign sites go to the system browser; «Open the site in the browser»
// of the menu is the one deliberate way out.
export const PLATFORM = 'desktop';
export const APP_COOKIE = 'fireapp';
const APP_PATH = /^\/(?:(?:ru|en|es|fr)\/)?app\/desktop(?:\/|$)/;
const OTHER_APP = /^\/(?:(ru|en|es|fr)\/)?app\/(?:android|ios)(\/.*)?$/;
// /logout with a language too: the «Log out» button of «Me» posts to /<lang>/logout
const IN_APP = /^\/(?:api\/|(?:(?:ru|en|es|fr)\/)?logout$)/;
// The site's news feed (the home page), the terminal and a shared chart: their app views
const SITE_FEED = /^\/(?:(ru|en|es|fr)\/?)?$/;
const SITE_TRADING = /^\/(?:(ru|en|es|fr)\/)?trading\/?$/;
const SITE_SHARED = /^\/(?:(ru|en|es|fr)\/)?trading\/s\/([A-Za-z0-9_-]{1,40})\/?$/;

/**
 * The address an address of our site has inside the app window: the app view
 * of the site's news feed, terminal and shared chart (/<lang>?cat=x →
 * /<lang>/app/desktop/news?cat=x, /trading?s=… keeps its query,
 * /trading/s/<id> → ?shared=<id>), or the same address — any other page of our
 * site. null — not our site (http, a foreign host).
 */
export function appUrlFor(u) {
  if (!isOurUrl(u)) return null;
  const url = parse(u);
  const p = url.pathname;
  let m = SITE_FEED.exec(p);
  if (m) return `${url.origin}/${m[1] || 'en'}/app/${PLATFORM}/news${url.search}`;
  m = SITE_TRADING.exec(p);
  if (m) return `${url.origin}/${m[1] || 'en'}/app/${PLATFORM}/trading${url.search}`;
  m = SITE_SHARED.exec(p);
  if (m) return `${url.origin}/${m[1] || 'en'}/app/${PLATFORM}/trading?shared=${m[2]}`;
  m = OTHER_APP.exec(p);
  if (m) return `${url.origin}/${m[1] || 'en'}/app/${PLATFORM}${m[2] || ''}${url.search}`;
  return url.href;
}

/** The site page of an app address, for «Open the site in the browser». */
export function siteUrlFor(u, fallback = {}) {
  const cur = isOurUrl(u) ? parse(u) : null;
  const host = cur ? cur.hostname : OUR_HOSTS.includes(fallback.host) ? fallback.host : DEFAULT_HOST;
  const lang = langFromUrl(u) || (LANGS.includes(fallback.lang) ? fallback.lang : 'en');
  return `https://${host}/${lang}/trading`;
}

/**
 * The public address of what an app page shows, for «Copy link» (full audit
 * 12.12.2026, D20: the app's own address gave the receiver a bare terminal in the
 * browser). The app terminal → the site's /<lang>/trading with the chart (?s=,
 * ?tf=) or the shared chart /trading/s/<id>; the app news feed → the site's feed
 * with the same filters («Blogs» → /blogs); any other app address → the site's
 * terminal; a page of the site (a story, a symbol, «Me»…) — itself. The host is
 * the one the app talks to (.chat or .ru). null — not our site.
 */
export function publicUrlFor(u) {
  if (!isOurUrl(u)) return null;
  const url = parse(u);
  const m = /^\/(ru|en|es|fr)\/app\/desktop(?:\/([a-z-]+))?\/?$/.exec(url.pathname);
  if (!m) return url.href;
  const [, lang, part] = m;
  const q = url.searchParams;
  const qs = (p) => (p.toString() ? `?${p.toString().replace(/%3A/gi, ':')}` : '');
  if (part === 'news') {
    if (q.get('kind') === 'blogs') return `${url.origin}/${lang}/blogs`;
    q.delete('kind');
    return `${url.origin}/${lang}${qs(q)}`;
  }
  if (part === 'trading') {
    const shared = q.get('shared');
    if (shared && /^[A-Za-z0-9_-]{1,40}$/.test(shared)) return `${url.origin}/${lang}/trading/s/${shared}`;
    const keep = new URLSearchParams();
    for (const k of ['s', 'tf']) if (q.get(k)) keep.set(k, q.get(k));
    return `${url.origin}/${lang}/trading${qs(keep)}`;
  }
  return `${url.origin}/${lang}/trading`;
}

/** The same address of our site in another language (/ru/me → /en/me); a page without a language prefix — unchanged. */
export function withLang(u, lang) {
  if (!isOurUrl(u) || !LANGS.includes(lang)) return u;
  const url = parse(u);
  if (!/^\/(?:ru|en|es|fr)(?=\/|$)/.test(url.pathname)) return url.href;
  url.pathname = url.pathname.replace(/^\/(?:ru|en|es|fr)(?=\/|$)/, `/${lang}`);
  return url.href;
}

// A place of our site opened in the system browser on purpose (full audit
// 12.12.2026, D11): linking Google, Yandex, VK ID or Telegram and the Alor
// connection in one step ask the provider's password — in the app window that
// is the wrong place, so the site draws a button «Open in the browser» for the
// app (/<lang>/app/desktop/browser?to=<path of our site>). The app catches the
// address and opens the place in the browser instead; a browser that gets the
// address itself is sent to the place by the site.
const BROWSER_PATH = /^\/(?:ru|en|es|fr)\/app\/desktop\/browser\/?$/;
const BROWSER_TO = /^\/(?:ru|en|es|fr)(?:\/[A-Za-z0-9._~%!$&'()*+,;=:@/-]*)?(?:\?[^#\s\\]*)?(?:#[A-Za-z0-9_-]{0,64})?$/;
/** The page of our site an «Open in the browser» address asks for (https://<host>/<to>) or null. */
export function browserOpenTarget(u) {
  if (!isOurUrl(u)) return null;
  const url = parse(u);
  if (!BROWSER_PATH.test(url.pathname)) return null;
  const to = url.searchParams.get('to') || '';
  if (!BROWSER_TO.test(to) || to.includes('//') || to.includes('\\')) return null;
  const out = parse(`${url.origin}${to}`);
  return out && out.origin === url.origin ? out.href : null;
}

/**
 * The items of the Account menu (full audit 12.12.2026, D19): only what can be
 * done now. Signed in — who is signed in, «Me» and «Sign out»; a guest — the two
 * ways to sign in. «Open the site in the browser» — always.
 * Answer: [{ action } | { nick } | { separator: true }]; action null — not known yet: the guest's items.
 */
export function accountMenu({ signedIn = false, nick = '' } = {}) {
  const site = [{ separator: true }, { action: 'open-site' }];
  if (!signedIn) return [{ action: 'login' }, { action: 'login-window' }, ...site];
  return [...(nick ? [{ nick: String(nick).slice(0, 40) }] : []), { action: 'open-me' }, { action: 'logout' }, ...site];
}

// The menu bar of Linux is GTK's own: light over the dark app whatever the
// theme of the app (full audit 12.12.2026, V8; the owner: «yes, our own look»).
// There the bar is hidden and the same menu opens from the «Menu» button of
// the section rail (drawn in the app's theme by the site) or by F10 — as many
// Electron apps on Linux do. Windows and macOS keep their native menu.
export const HIDDEN_MENU_BAR = ['linux'];
export const menuBarHidden = (platform) => HIDDEN_MENU_BAR.includes(platform);

/** Is this a sign-in page of our site (the only place a sign-in flow may start from). */
export function isLoginPage(u) {
  if (!isOurUrl(u)) return false;
  return LOGIN_PATH.test(parse(u).pathname);
}

/**
 * A navigation of the main frame of a window (a link, a form, a server redirect).
 * from — the page (or the redirected address) the navigation comes from,
 * to — where it goes, authFlow — the window is in the middle of a sign-in.
 * redirect — a server redirect (not a click).
 * Answer: { action: 'allow' | 'rewrite' | 'external' | 'google' | 'block', authFlow, url? }.
 * 'rewrite' — load `url` (the app address of that page) instead;
 * 'external' — open `to` (a foreign site) in the system browser and keep the window where it is.
 */
export function decideNavigation({ from, to, authFlow = false, redirect = false }) {
  const kind = classifyUrl(to);
  if (kind === 'ours') {
    // A server redirect of a sign-in (or a sign-out from «Me») to the site's
    // home page, with no way back: the terminal, as the app starts
    if (redirect && SITE_FEED.test(parse(to).pathname) && (authFlow || isLoginPage(from))) return { action: 'rewrite', url: startUrl({ lang: langFromUrl(to) || 'en', host: parse(to).hostname }), authFlow: false };
    // Our site never leaves the app window: the page itself or its app view
    const inApp = appUrlFor(to);
    if (inApp === parse(to).href) return { action: 'allow', authFlow: false };
    return { action: 'rewrite', url: inApp, authFlow: false };
  }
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
 * Answer: 'window' (our page in the app: main.js shows a section page over
 * the terminal, a terminal in a new app window — appUrlFor), 'auth-popup' (the sign-in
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

/** The address the app opens: the app terminal (FiRe Trading on the whole window) in the chosen language on the chosen host. */
export function startUrl({ lang, host } = {}) {
  const h = OUR_HOSTS.includes(host) ? host : DEFAULT_HOST;
  const l = LANGS.includes(lang) ? lang : 'en';
  return `https://${h}/${l}/app/${PLATFORM}/trading`;
}

/** The sign-in page in the app window; after it — back to `back` (an app address) or the terminal. */
export function loginUrl(current, fallback = {}) {
  const cur = isOurUrl(current) ? parse(current) : null;
  const host = cur ? cur.hostname : OUR_HOSTS.includes(fallback.host) ? fallback.host : DEFAULT_HOST;
  const lang = langFromUrl(current) || (LANGS.includes(fallback.lang) ? fallback.lang : 'en');
  const back = cur && APP_PATH.test(cur.pathname) ? cur.pathname + cur.search : `/${lang}/app/${PLATFORM}/trading`;
  return `https://${host}/${lang}/login?next=${encodeURIComponent(back)}`;
}

/**
 * A section in the current language: the language and host follow the page.
 * The app sections (APP_SECTIONS: trading, news, favorites, alerts, portfolio,
 * me) open in the app window; feedback, help and privacy are pages of
 * the site — in the app too, over the terminal (main.js).
 */
export function sectionUrl(section, current, fallback = {}) {
  const paths = {
    trading: `app/${PLATFORM}/trading`,
    news: `app/${PLATFORM}/news`,
    favorites: `app/${PLATFORM}/favorites`,
    alerts: 'alerts',
    me: 'me',
    // The phrase sign-in in the section view («Sign in with the phrase…» of the Account menu)
    login: 'login?next=%2Fme',
    portfolio: 'portfolio',
    feedback: 'feedback',
    help: 'trading/custom-indicators',
    privacy: 'privacy',
  };
  if (!(section in paths)) return null;
  const cur = isOurUrl(current) ? parse(current) : null;
  const host = cur ? cur.hostname : OUR_HOSTS.includes(fallback.host) ? fallback.host : DEFAULT_HOST;
  const lang = langFromUrl(current) || (LANGS.includes(fallback.lang) ? fallback.lang : 'en');
  return `https://${host}/${lang}${paths[section] ? `/${paths[section]}` : ''}`;
}

// Sections of the app window (the rail on the left is drawn by the site,
// lib/app-rail.js there): the terminal stays alive, the other sections open in
// a view over it (main.js).
export const APP_SECTIONS = ['trading', 'news', 'favorites', 'alerts', 'portfolio', 'me'];

/** The app section of an address of our site ('trading', 'news', …) or null. */
export function sectionOf(u) {
  const inApp = appUrlFor(u);
  if (!inApp) return null;
  const raw = parse(inApp).pathname;
  const p = raw.replace(/^\/(?:ru|en|es|fr)(?=\/|$)/, '') || '/';
  const m = /^\/app\/desktop\/(trading|news|favorites)\/?$/.exec(p);
  if (m) return m[1];
  if (/^\/alerts(?:\/|$)/.test(p)) return 'alerts';
  // The portfolio — a section of its own since 0.1.6 (the owner, 09.12.2026)
  if (/^\/portfolio(?:\/|$)/.test(p)) return 'portfolio';
  if (/^\/me(?:\/|$)/.test(p)) return 'me';
  // Sign-in pages, /api and /logout belong to the view they started in
  if (LOGIN_PATH.test(raw) || IN_APP.test(raw)) return null;
  // Other app paths (an unknown one: the site answers 404) — where they are
  if (APP_PATH.test(raw)) return null;
  // Any other page of the site (a story, a symbol, the forum, a blog, a
  // profile…) — over the terminal, in the view of the news section: the
  // terminal stays alive (0.1.5 kept only a story and a blog post here)
  return 'news';
}

// Sections that show the state of the terminal (its watchlist stars, its
// alerts, the portfolio it trades into): before one is shown, the terminal
// sends what waits to the account (main.js, chart.saveNow; full audit
// 12.12.2026, D15: a star and «Favorites» at once — an empty list), and a
// section shown again reads it anew.
export const STATE_SECTIONS = ['favorites', 'alerts', 'portfolio'];

/**
 * The section an action of the menu or a shortcut opens over the terminal, or
 * null. «Sign in with the phrase» is the sign-in page in the section view over
 * the terminal — the terminal is not unloaded (full audit 12.12.2026, D10: the
 * sign-in page replaced the terminal); the Account menu offers it to a guest
 * only (accountMenu, D19), and the rail marks «Me» on it.
 */
export function actionSection(action) {
  const m = /^open-(news|favorites|alerts|portfolio|me)$/.exec(String(action || ''));
  if (m) return m[1];
  return { 'login-window': 'login', feedback: 'feedback', 'help-scripts': 'help', privacy: 'privacy' }[action] || null;
}

/**
 * An answer of our site that means «the site is not answering» rather than a
 * page: the gateway and Cloudflare could not reach it (502, 503, 504,
 * 520–530). The app shows its own «Cannot reach the site» page then and tries
 * again — not an empty dark view (full audit 12.12.2026, D4).
 */
export const siteDown = (code) => [502, 503, 504].includes(Number(code)) || (Number(code) >= 520 && Number(code) <= 530);

/**
 * The start of a sign-in that must go through the system browser
 * (browser-login.js): the «Sign in with the browser» link of the app's sign-in
 * page (/login?app=desktop without a state) and the Google button
 * (/login/google, /auth/google…: Google refuses embedded windows).
 */
export function isBrowserLoginStart(u) {
  if (!isOurUrl(u)) return false;
  const url = parse(u);
  const p = url.pathname.replace(/^\/(?:ru|en|es|fr)(?=\/|$)/, '');
  if (p === '/login' && url.searchParams.get('app') === PLATFORM && !url.searchParams.has('state')) return true;
  return /^\/(?:login|auth)\/google(?:\/|$)/.test(p);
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
  { action: 'new-tab', key: 't', mod: true },
  { action: 'open-trading', key: '1', mod: true },
  { action: 'open-news', key: '2', mod: true },
  { action: 'open-favorites', key: '3', mod: true },
  { action: 'open-alerts', key: '4', mod: true },
  { action: 'open-portfolio', key: '5', mod: true },
  { action: 'open-me', key: '6', mod: true },
  { action: 'toggle-rail', key: 'b', mod: true },
  { action: 'copy-link', key: 'l', mod: true, shift: true },
  // The menu of the hidden menu bar (HIDDEN_MENU_BAR): F10, as GTK opens a menu bar
  { action: 'app-menu', key: 'F10', only: HIDDEN_MENU_BAR },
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
    if (s.only && !s.only.includes(platform)) continue;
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
