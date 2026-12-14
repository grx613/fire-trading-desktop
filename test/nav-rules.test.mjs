// Rules of the app window: what opens inside, what goes to the system browser,
// the sign-in exception, permissions, language, start address, shortcuts.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLOWED_PERMISSIONS,
  accountMenu,
  browserOpenTarget,
  menuBarHidden,
  publicUrlFor,
  withLang,
  SHORTCUTS,
  accelerator,
  canOpenExternal,
  classifyUrl,
  createNotifyGate,
  decideNavigation,
  decidePermission,
  decideWindowOpen,
  desktopUserAgent,
  isLoginPage,
  isOurUrl,
  langFromLocale,
  langFromUrl,
  appUrlFor,
  loginUrl,
  sectionUrl,
  sectionOf,
  isBrowserLoginStart,
  APP_SECTIONS,
  shortcutFor,
  siteUrlFor,
  startUrl,
  actionSection,
  siteDown,
  STATE_SECTIONS,
} from '../src/nav-rules.js';
import { KEYS, rowOf, t } from '../src/i18n.js';
import { normSettings, THEMES } from '../src/settings.js';
import { createCounter, EVENTS, PAGE_EVENTS, headerValue, isInstallId, newInstallId, pingBody } from '../src/stats.js';
import { linuxDesktopEntry } from '../src/autostart.js';

const LOGIN = 'https://fire.bothub.chat/ru/login';
const TRADING = 'https://fire.bothub.chat/en/trading';

test('our site: https only, both domains, no port, no credentials', () => {
  assert.equal(classifyUrl('https://fire.bothub.chat/ru/trading'), 'ours');
  assert.equal(classifyUrl('https://fire.bothub.ru/en'), 'ours');
  assert.equal(classifyUrl('https://FIRE.BOTHUB.CHAT/ru'), 'ours');
  assert.equal(classifyUrl('http://fire.bothub.chat/ru'), 'block');
  assert.equal(classifyUrl('https://fire.bothub.chat:8443/ru'), 'block');
  assert.equal(classifyUrl('https://user:pw@fire.bothub.chat/'), 'block');
  assert.equal(classifyUrl('https://fire.bothub.chat.evil.com/'), 'external');
  assert.equal(classifyUrl('https://evilfire.bothub.chat/'), 'external');
  assert.equal(classifyUrl('https://stage.fire.bothub.chat/'), 'external');
  assert.equal(classifyUrl('https://bothub.chat/'), 'external');
  assert.equal(isOurUrl('https://fire.bothub.ru/ru'), true);
  assert.equal(isOurUrl('http://fire.bothub.ru/ru'), false);
});

test('anything not https is blocked, never handed to the system', () => {
  for (const u of ['file:///etc/passwd', 'javascript:alert(1)', 'data:text/html,x', 'ftp://x.org', 'smb://host/share', 'ms-settings:', 'vbscript:x', 'chrome://gpu', 'http://example.com', '', 'not a url', null, undefined]) {
    assert.equal(classifyUrl(u), 'block', String(u));
    assert.equal(canOpenExternal(u), false, String(u));
    assert.equal(decideNavigation({ from: TRADING, to: u }).action, 'block', String(u));
    assert.equal(decideWindowOpen({ opener: TRADING, to: u }), 'block', String(u));
  }
});

test('foreign https sites: system browser, both for links and new windows', () => {
  assert.deepEqual(decideNavigation({ from: TRADING, to: 'https://www.sec.gov/x' }), { action: 'external', authFlow: false });
  assert.equal(decideWindowOpen({ opener: TRADING, to: 'https://example.com/' }), 'external');
  assert.equal(canOpenExternal('https://example.com/'), true);
});

test('our pages in a new window stay in the app (main.js: a page over the terminal, a terminal — a new window)', () => {
  for (const u of ['https://fire.bothub.chat/en/trading?s=AAPL', 'https://fire.bothub.chat/en/app/desktop/trading?win=ab12', 'https://fire.bothub.ru/ru', 'https://fire.bothub.chat/en/forum']) {
    assert.equal(decideWindowOpen({ opener: TRADING, to: u }), 'window', u);
  }
});

// The owner 09.12.2026 (app 0.1.5, Mac): «← News» of a story opened the site's
// feed in the system browser. Navigation never leaves the app: every page of our
// site stays in the window, the site's feed and terminal become their app views
test('navigation never leaves the app: every page of our site stays in the window', () => {
  const A = 'https://fire.bothub.chat/en/app/desktop/trading';
  // app pages, sign-in, /api and every other page of the site — as they are
  for (const u of [A, `${A}?s=AAPL`, 'https://fire.bothub.ru/ru/login?next=%2Fru%2Fapp%2Fdesktop%2Ftrading', 'https://fire.bothub.chat/auth/yandex/callback?code=1', 'https://fire.bothub.chat/ru/me', 'https://fire.bothub.chat/api/export/x.csv', 'https://fire.bothub.chat/logout', 'https://fire.bothub.chat/ru/logout', 'https://fire.bothub.ru/fr/logout', 'https://fire.bothub.chat/ru/me/logout-all', 'https://fire.bothub.chat/en/forum', 'https://fire.bothub.ru/ru/ticker/ru/SBER', 'https://fire.bothub.chat/en/trading/custom-indicators', 'https://fire.bothub.chat/ru/u/Nick', 'https://fire.bothub.chat/ru/blogs', 'https://fire.bothub.chat/ru/forum/news?p=2']) {
    assert.equal(appUrlFor(u), new URL(u).href, u);
    assert.deepEqual(decideNavigation({ from: A, to: u }), { action: 'allow', authFlow: false });
  }
  // the site terminal and a shared chart — the app terminal
  assert.equal(appUrlFor('https://fire.bothub.ru/ru/trading?s=RU:SBER'), 'https://fire.bothub.ru/ru/app/desktop/trading?s=RU:SBER');
  assert.equal(appUrlFor('https://fire.bothub.chat/fr/trading/s/Ab3_x'), 'https://fire.bothub.chat/fr/app/desktop/trading?shared=Ab3_x');
  assert.deepEqual(decideNavigation({ from: A, to: 'https://fire.bothub.chat/es/trading' }), { action: 'rewrite', url: 'https://fire.bothub.chat/es/app/desktop/trading', authFlow: false });
  // the site's news feed — the app news feed with the same choice («← News» of a story)
  assert.equal(appUrlFor('https://fire.bothub.chat/ru'), 'https://fire.bothub.chat/ru/app/desktop/news');
  assert.equal(appUrlFor('https://fire.bothub.ru/en/'), 'https://fire.bothub.ru/en/app/desktop/news');
  assert.equal(appUrlFor('https://fire.bothub.chat/ru?cat=economy&r=all'), 'https://fire.bothub.chat/ru/app/desktop/news?cat=economy&r=all');
  assert.deepEqual(decideNavigation({ from: 'https://fire.bothub.chat/ru/news/1-x', to: 'https://fire.bothub.chat/ru' }), { action: 'rewrite', url: 'https://fire.bothub.chat/ru/app/desktop/news', authFlow: false });
  // app pages of another platform — ours
  assert.equal(appUrlFor('https://fire.bothub.chat/en/app/android/trading'), A);
  // nothing of our site goes to the browser; foreign sites do
  for (const u of ['https://fire.bothub.chat/en', 'https://fire.bothub.chat/en/forum', 'https://fire.bothub.chat/en/app', 'https://fire.bothub.chat/ru/logout/x', 'https://fire.bothub.chat/xx/logout']) {
    assert.notEqual(decideNavigation({ from: A, to: u }).action, 'external', u);
  }
  assert.equal(decideNavigation({ from: 'https://fire.bothub.chat/ru/news/1-x', to: 'https://www.reuters.com/x' }).action, 'external');
  // a server redirect to the site's home page (sign-in with no way back) — the terminal
  assert.deepEqual(decideNavigation({ from: 'https://fire.bothub.chat/auth/vk/callback', to: 'https://fire.bothub.chat/ru', redirect: true }), { action: 'rewrite', url: 'https://fire.bothub.chat/ru/app/desktop/trading', authFlow: false });
  // any other redirect to the home page (/ru/news → /ru) — the app news feed
  assert.deepEqual(decideNavigation({ from: 'https://fire.bothub.chat/ru/news/1-x', to: 'https://fire.bothub.chat/ru', redirect: true }), { action: 'rewrite', url: 'https://fire.bothub.chat/ru/app/desktop/news', authFlow: false });
  assert.equal(appUrlFor('http://fire.bothub.chat/en/app/desktop/trading'), null);
  assert.equal(siteUrlFor(A), 'https://fire.bothub.chat/en/trading');
  assert.equal(loginUrl(`${A}?s=AAPL`), 'https://fire.bothub.chat/en/login?next=%2Fen%2Fapp%2Fdesktop%2Ftrading%3Fs%3DAAPL');
  assert.equal(loginUrl('https://oauth.yandex.ru/', { lang: 'ru', host: 'fire.bothub.ru' }), 'https://fire.bothub.ru/ru/login?next=%2Fru%2Fapp%2Fdesktop%2Ftrading');
});

test('sign-in pages of our site', () => {
  for (const u of ['https://fire.bothub.chat/ru/login', 'https://fire.bothub.chat/login', 'https://fire.bothub.chat/login/yandex', 'https://fire.bothub.ru/auth/vk', 'https://fire.bothub.chat/en/register', 'https://fire.bothub.chat/me/tg', 'https://fire.bothub.chat/fr/login?next=%2Falerts']) {
    assert.equal(isLoginPage(u), true, u);
  }
  for (const u of ['https://fire.bothub.chat/ru/trading', 'https://fire.bothub.chat/ru/loginx', 'https://fire.bothub.chat/ru/forum/login', 'http://fire.bothub.chat/login', 'https://example.com/login', 'https://fire.bothub.chat/media/x']) {
    assert.equal(isLoginPage(u), false, u);
  }
});

test('provider sign-in opens in the window only from our sign-in page', () => {
  // started from the sign-in page (a server redirect from /login/yandex) — allowed, flow on
  let d = decideNavigation({ from: 'https://fire.bothub.chat/login/yandex', to: 'https://oauth.yandex.ru/authorize?client_id=x' });
  assert.deepEqual(d, { action: 'allow', authFlow: true });
  // inside the flow other provider pages are allowed
  d = decideNavigation({ from: 'https://oauth.yandex.ru/authorize', to: 'https://passport.yandex.ru/auth', authFlow: true });
  assert.deepEqual(d, { action: 'allow', authFlow: true });
  // back on our site — the flow ends
  d = decideNavigation({ from: 'https://oauth.yandex.ru/x', to: 'https://fire.bothub.chat/auth/yandex/callback?code=1', authFlow: true });
  assert.deepEqual(d, { action: 'allow', authFlow: false });
  // after the flow the provider is foreign again
  d = decideNavigation({ from: TRADING, to: 'https://oauth.yandex.ru/authorize', authFlow: false });
  assert.deepEqual(d, { action: 'external', authFlow: false });
  d = decideNavigation({ from: 'https://fire.bothub.chat/login', to: 'https://id.vk.ru/authorize?x=1' });
  assert.deepEqual(d, { action: 'allow', authFlow: true });
});

test('provider sign-in: foreign host, http and a non-sign-in page go to the browser', () => {
  // not from a sign-in page
  assert.equal(decideNavigation({ from: TRADING, to: 'https://oauth.telegram.org/auth' }).action, 'external');
  assert.equal(decideNavigation({ from: 'https://example.com/login', to: 'https://oauth.yandex.ru/authorize' }).action, 'external');
  // http — never
  assert.equal(decideNavigation({ from: LOGIN, to: 'http://oauth.yandex.ru/authorize' }).action, 'block');
  assert.equal(decideNavigation({ from: LOGIN, to: 'http://oauth.yandex.ru/authorize', authFlow: true }).action, 'block');
  // a host that only looks like a provider
  assert.equal(decideNavigation({ from: LOGIN, to: 'https://oauth.yandex.ru.evil.com/authorize' }).action, 'external');
  assert.equal(decideNavigation({ from: LOGIN, to: 'https://evilvk.ru/authorize' }).action, 'external');
  // during the flow a foreign site still goes to the browser
  assert.equal(decideNavigation({ from: 'https://oauth.yandex.ru/x', to: 'https://example.com/', authFlow: true }).action, 'external');
  // our sign-in page over http does not start a flow
  assert.equal(decideNavigation({ from: 'http://fire.bothub.chat/login', to: 'https://oauth.yandex.ru/authorize' }).action, 'external');
});

test('Telegram sign-in popup only from a sign-in page; other providers never as a popup', () => {
  assert.equal(decideWindowOpen({ opener: LOGIN, to: 'https://oauth.telegram.org/auth?bot_id=1' }), 'auth-popup');
  assert.equal(decideWindowOpen({ opener: 'https://fire.bothub.chat/me/tg', to: 'https://oauth.telegram.org/auth' }), 'auth-popup');
  assert.equal(decideWindowOpen({ opener: TRADING, to: 'https://oauth.telegram.org/auth' }), 'external');
  assert.equal(decideWindowOpen({ opener: LOGIN, to: 'http://oauth.telegram.org/auth' }), 'block');
  assert.equal(decideWindowOpen({ opener: LOGIN, to: 'https://oauth.yandex.ru/authorize' }), 'external');
  assert.equal(decideWindowOpen({ opener: TRADING, to: 'https://t.me/somebot' }), 'external');
});

test('Google sign-in: a dialog from the sign-in page, the browser elsewhere', () => {
  assert.equal(decideNavigation({ from: 'https://fire.bothub.chat/login/google', to: 'https://accounts.google.com/o/oauth2/v2/auth' }).action, 'google');
  assert.equal(decideNavigation({ from: TRADING, to: 'https://accounts.google.com/' }).action, 'external');
  assert.equal(decideWindowOpen({ opener: LOGIN, to: 'https://accounts.google.com/x' }), 'google');
  assert.equal(decideWindowOpen({ opener: TRADING, to: 'https://accounts.google.com/x' }), 'external');
});

test('permissions: only notifications, fullscreen, clipboard write — only for our site', () => {
  assert.deepEqual(ALLOWED_PERMISSIONS, ['notifications', 'fullscreen', 'clipboard-sanitized-write']);
  for (const p of ALLOWED_PERMISSIONS) {
    assert.equal(decidePermission(p, 'https://fire.bothub.chat/en/trading'), true, p);
    assert.equal(decidePermission(p, 'https://fire.bothub.ru'), true, p);
    assert.equal(decidePermission(p, 'https://oauth.telegram.org/'), false, p);
    assert.equal(decidePermission(p, 'http://fire.bothub.chat/'), false, p);
    assert.equal(decidePermission(p, ''), false, p);
  }
  for (const p of ['media', 'geolocation', 'clipboard-read', 'midi', 'midiSysex', 'hid', 'usb', 'serial', 'openExternal', 'pointerLock', 'display-capture', 'idle-detection', 'unknown']) {
    assert.equal(decidePermission(p, 'https://fire.bothub.chat/'), false, p);
  }
});

test('language: system locale first, then the language of the site pages', () => {
  assert.equal(langFromLocale('ru-RU'), 'ru');
  assert.equal(langFromLocale('es_419'), 'es');
  assert.equal(langFromLocale('fr-CA'), 'fr');
  assert.equal(langFromLocale('de-DE'), 'en');
  assert.equal(langFromLocale(''), 'en');
  assert.equal(langFromUrl('https://fire.bothub.chat/es/trading'), 'es');
  assert.equal(langFromUrl('https://fire.bothub.chat/fr'), 'fr');
  assert.equal(langFromUrl('https://fire.bothub.chat/login'), null);
  assert.equal(langFromUrl('https://example.com/ru/x'), null);
});

test('start address: the terminal, language and host checked', () => {
  assert.equal(startUrl({ lang: 'ru', host: 'fire.bothub.ru' }), 'https://fire.bothub.ru/ru/app/desktop/trading');
  assert.equal(startUrl({ lang: 'de', host: 'evil.com' }), 'https://fire.bothub.chat/en/app/desktop/trading');
  assert.equal(startUrl(), 'https://fire.bothub.chat/en/app/desktop/trading');
  assert.equal(sectionUrl('trading', 'https://fire.bothub.ru/es/login'), 'https://fire.bothub.ru/es/app/desktop/trading');
  assert.equal(sectionUrl('alerts', 'https://fire.bothub.ru/es/trading'), 'https://fire.bothub.ru/es/alerts');
  assert.equal(sectionUrl('news', 'https://fire.bothub.chat/fr/trading'), 'https://fire.bothub.chat/fr/app/desktop/news');
  assert.equal(sectionUrl('favorites', TRADING), 'https://fire.bothub.chat/en/app/desktop/favorites');
  assert.equal(sectionUrl('me', 'https://fire.bothub.chat/en/alerts'), 'https://fire.bothub.chat/en/me');
  assert.equal(sectionUrl('portfolio', 'https://oauth.yandex.ru/x', { lang: 'ru', host: 'fire.bothub.ru' }), 'https://fire.bothub.ru/ru/portfolio');
  assert.equal(sectionUrl('nope', TRADING), null);
});

test('shortcuts: Ctrl on Windows/Linux, Cmd on macOS; terminal keys are left alone', () => {
  const k = (key, o = {}) => ({ type: 'keyDown', key, control: false, meta: false, alt: false, shift: false, ...o });
  assert.equal(shortcutFor(k('n', { control: true }), 'linux'), 'new-window');
  assert.equal(shortcutFor(k('N', { meta: true }), 'darwin'), 'new-window');
  assert.equal(shortcutFor(k('n', { meta: true }), 'linux'), null);
  assert.equal(shortcutFor(k('F5'), 'win32'), 'reload');
  assert.equal(shortcutFor(k('F11'), 'linux'), 'fullscreen');
  assert.equal(shortcutFor(k('1', { control: true }), 'win32'), 'open-trading');
  assert.equal(shortcutFor(k('t', { control: true }), 'win32'), 'new-tab');
  assert.equal(shortcutFor(k('2', { control: true }), 'win32'), 'open-news');
  assert.equal(shortcutFor(k('5', { meta: true }), 'darwin'), 'open-portfolio');
  assert.equal(shortcutFor(k('6', { control: true }), 'win32'), 'open-me');
  assert.equal(shortcutFor(k('7', { control: true }), 'win32'), null);
  assert.equal(shortcutFor(k('=', { control: true }), 'linux'), 'zoom-in');
  assert.equal(shortcutFor(k('+', { control: true, shift: true }), 'linux'), 'zoom-in');
  assert.equal(shortcutFor(k('L', { control: true, shift: true }), 'linux'), 'copy-link');
  assert.equal(shortcutFor(k('l', { control: true }), 'linux'), null);
  assert.equal(shortcutFor({ ...k('n', { control: true }), type: 'keyUp' }, 'linux'), null);
  // keys of the terminal itself: plain letters and digits, Alt+letter, Alt+digit, Ctrl+Z/Y/C/V, Esc, Delete, arrows, Space
  for (const input of [k('n'), k('1'), k('a', { alt: true }), k('1', { alt: true }), k('z', { control: true }), k('y', { control: true }), k('c', { control: true }), k('v', { control: true }), k('Escape'), k('Delete'), k('ArrowLeft'), k(' '), k('?'), k('n', { control: true, alt: true })]) {
    assert.equal(shortcutFor(input, 'linux'), null, JSON.stringify(input));
  }
  for (const s of SHORTCUTS) {
    assert.ok(!['z', 'y', 'c', 'v', 'x', 'a'].includes(s.key), `${s.key} is an editing key`);
    assert.match(accelerator(s), /^(CmdOrCtrl\+)?(Shift\+)?[A-Z0-9\[\]\-]$|Plus$|^F\d+$/);
  }
});

test('User-Agent: app token replaced by FiReDesktop, the rest kept', () => {
  const ua = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) BotHub FiRe/0.1.0 Chrome/140.0.0.0 Electron/45.6.1 Safari/537.36';
  const out = desktopUserAgent(ua, '0.1.0', ['BotHub FiRe', 'bothub-fire']);
  assert.equal(out, 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Electron/45.6.1 Safari/537.36 FiReDesktop/0.1.0');
  assert.equal(desktopUserAgent(out, '0.2.0', []).match(/FiReDesktop/g).length, 1);
  // Real Chromium UA (smoke run 05.12.2026): the product name comes without the space
  const real = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) BotHubFiRe/0.1.0 Chrome/156.0.8078.129 Electron/45.6.1 Safari/537.36';
  assert.equal(
    desktopUserAgent(real, '0.1.0', ['BotHub FiRe']),
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.8078.129 Electron/45.6.1 Safari/537.36 FiReDesktop/0.1.0',
  );
});

test('one alert, several windows: one notification; a later repeat passes', () => {
  const gate = createNotifyGate({ windowMs: 10000 });
  assert.equal(gate('a1', 1000), true);
  assert.equal(gate('a1', 1500), false);
  assert.equal(gate('a2', 1500), true);
  assert.equal(gate('a1', 12000), true);
  assert.equal(gate('', 1), true);
});

test('settings are normalised: foreign host, bad language and bounds dropped', () => {
  const s = normSettings({ lang: 'de', host: 'evil.com', autostart: 'yes', bounds: { x: 0, y: 0, width: 10, height: 10 } });
  assert.deepEqual(s, { lang: null, host: 'fire.bothub.chat', hostManual: false, hostFailedAt: 0, autostart: false, bounds: null, trayHintShown: false, theme: null, installId: null, stats: true, lastVersion: null, railNarrow: false });
  assert.equal(normSettings({ lastVersion: '0.1.2' }).lastVersion, '0.1.2');
  assert.equal(normSettings({ lastVersion: '../x' }).lastVersion, null);
  assert.equal(normSettings({ theme: 'excel' }).theme, 'excel');
  assert.equal(normSettings({ theme: 'x" onload=' }).theme, null);
  assert.equal(normSettings({ stats: false }).stats, false);
  assert.equal(normSettings({ installId: '../../etc' }).installId, null);
  assert.equal(normSettings({ host: 'fire.bothub.ru', lang: 'fr', autostart: true }).host, 'fire.bothub.ru');
});

test('autostart entry quotes the path', () => {
  const e = linuxDesktopEntry('/home/u/Apps/BotHub "FiRe" $x.AppImage');
  assert.match(e, /^Exec="\/home\/u\/Apps\/BotHub \\"FiRe\\" \\\$x\.AppImage" --hidden$/m);
});

test('app strings exist in four languages; no competitor names', () => {
  for (const k of KEYS) {
    const row = rowOf(k);
    for (const l of ['ru', 'en', 'es', 'fr']) assert.ok(row[l], `${k}.${l}`);
    for (const l of ['ru', 'en', 'es', 'fr']) assert.doesNotMatch(row[l], /tradingview|investing\.com|finam/i);
  }
  assert.equal(t('ru', 'version', { v: '1.2.3' }), 'Версия 1.2.3');
  assert.equal(t('de', 'quit'), 'Quit');
});

test('usage statistics: random install number, numbers only, known events, capped', () => {
  const id = newInstallId();
  assert.ok(isInstallId(id) && id !== newInstallId());
  const c = createCounter();
  c.addAll({ tab: 2, drawing: 3, launch: 99, symbol: 'AAPL', indicator: -1, evil: 5, layout: 1.5 });
  assert.deepEqual(c.take(), { tab: 2, drawing: 3 }, 'the page may report only its own events, whole and positive');
  assert.equal(c.size(), 0);
  for (let i = 0; i < 2000; i++) c.add('window');
  c.add('nope');
  assert.deepEqual(c.take(), { window: 500 });
  assert.ok(PAGE_EVENTS.every((e) => EVENTS.includes(e)));
  const body = JSON.parse(pingBody({ id, os: 'win32', arch: 'x64', lang: 'ru', ev: { launch: 1 } }));
  assert.deepEqual(Object.keys(body).sort(), ['arch', 'ev', 'i', 'lang', 'os']);
  assert.equal(headerValue('0.1.1'), 'desktop/0.1.1');
  assert.equal(headerValue('0.1.1-beta<x>'), 'desktop/0.1.1');
});

test('menu: a name for every theme of the site in four languages', () => {
  for (const k of THEMES) for (const l of ['ru', 'en', 'es', 'fr']) assert.ok(rowOf(`theme:${k}`)?.[l], `${k}.${l}`);
});

test('sections of the app window: the address → section; alerts and the portfolio stay in the app', () => {
  // The portfolio — a section of its own (0.1.6, the owner 09.12.2026), «Me» last
  assert.deepEqual(APP_SECTIONS, ['trading', 'news', 'favorites', 'alerts', 'portfolio', 'me']);
  assert.equal(sectionOf('https://fire.bothub.chat/ru/app/desktop/trading?s=RU:SBER'), 'trading');
  assert.equal(sectionOf('https://fire.bothub.chat/en/app/desktop/news?kind=blogs'), 'news');
  assert.equal(sectionOf('https://fire.bothub.ru/es/app/desktop/favorites'), 'favorites');
  assert.equal(sectionOf('https://fire.bothub.chat/fr/alerts'), 'alerts');
  assert.equal(sectionOf('https://fire.bothub.chat/ru/me'), 'me');
  assert.equal(sectionOf('https://fire.bothub.chat/ru/portfolio/abc'), 'portfolio');
  assert.equal(sectionOf('https://fire.bothub.chat/en/portfolio?pf=2'), 'portfolio');
  assert.equal(sectionOf('https://fire.bothub.chat/ru/portfolios'), 'news', 'не раздел портфеля');
  assert.equal(sectionUrl('portfolio', 'https://fire.bothub.chat/es/me', {}), 'https://fire.bothub.chat/es/portfolio');
  // every other page of the site opens over the terminal, in the view of the news section
  for (const u of ['https://fire.bothub.chat/ru/news/1-x', 'https://fire.bothub.chat/ru/news/58199', 'https://fire.bothub.ru/en/news/12-nvda/345', 'https://fire.bothub.chat/ru/blogs/77', 'https://fire.bothub.chat/es/blogs/team/fire-apps', 'https://fire.bothub.chat/ru/mexico', 'https://fire.bothub.chat/ru/ticker/ru/SBER', 'https://fire.bothub.chat/ru/forum', 'https://fire.bothub.chat/ru/blogs', 'https://fire.bothub.chat/ru/u/Nick', 'https://fire.bothub.chat/en/privacy']) {
    assert.equal(sectionOf(u), 'news', u);
    assert.equal(appUrlFor(u), u, u);
  }
  // the site feed is the news section; sign-in, /api and /logout stay where they started
  assert.equal(sectionOf('https://fire.bothub.chat/ru'), 'news');
  assert.equal(sectionOf('https://fire.bothub.chat/ru/trading'), 'trading');
  for (const u of ['https://fire.bothub.chat/ru/login', 'https://fire.bothub.chat/ru/register', 'https://fire.bothub.chat/api/x', 'https://fire.bothub.chat/ru/logout', 'https://fire.bothub.chat/ru/app/desktop/nope']) assert.equal(sectionOf(u), null, u);
  assert.equal(sectionOf('https://evil.example/ru/alerts'), null);
  for (const u of ['https://fire.bothub.chat/ru/alerts', 'https://fire.bothub.chat/en/portfolio', 'https://fire.bothub.chat/ru/app/desktop/news', 'https://fire.bothub.chat/ru/news/123-x', 'https://fire.bothub.chat/ru/forum']) {
    assert.equal(appUrlFor(u), u, u);
    assert.equal(decideNavigation({ from: TRADING, to: u }).action, 'allow', u);
  }
});

test('sign-in through the system browser: what starts it', () => {
  for (const u of ['https://fire.bothub.chat/ru/login?app=desktop', 'https://fire.bothub.ru/login?app=desktop&next=%2F', 'https://fire.bothub.chat/en/login/google?next=%2F', 'https://fire.bothub.chat/auth/google/callback']) assert.ok(isBrowserLoginStart(u), u);
  for (const u of ['https://fire.bothub.chat/ru/login', 'https://fire.bothub.chat/ru/login?app=desktop&state=abc', 'https://fire.bothub.chat/ru/login?app=android', 'https://fire.bothub.chat/login/yandex', 'https://evil.example/login?app=desktop', 'http://fire.bothub.chat/login?app=desktop']) assert.equal(isBrowserLoginStart(u), false, u);
});

// Full audit 12.12.2026: D10 — «Sign in in the app window» unloaded the
// terminal and showed a signed-in person an empty sign-in form; D15 — a star
// and «Favorites» at once showed an empty list; D4 — a section opened while the
// site restarted (502 with an empty body) was an empty dark view.
test('menu actions open sections over the terminal; the phrase sign-in is over the terminal too', () => {
  assert.equal(actionSection('login-window'), 'login');
  assert.equal(actionSection('open-favorites'), 'favorites');
  assert.equal(actionSection('open-me'), 'me');
  assert.equal(actionSection('feedback'), 'feedback');
  assert.equal(actionSection('help-scripts'), 'help');
  assert.equal(actionSection('privacy'), 'privacy');
  for (const a of ['login', 'logout', 'reload', 'open-trading', 'new-tab', 'open-x', '', undefined]) assert.equal(actionSection(a), null, String(a));
  // Every section an action names has an address
  for (const a of ['login-window', 'open-news', 'open-alerts', 'open-portfolio', 'feedback', 'help-scripts', 'privacy']) assert.ok(sectionUrl(actionSection(a), 'https://fire.bothub.chat/ru/app/desktop/trading'), a);
  assert.equal(sectionUrl(actionSection('login-window'), 'https://fire.bothub.chat/ru/app/desktop/trading'), 'https://fire.bothub.chat/ru/login?next=%2Fme');
  // The sign-in page belongs to the view it opens in: never the terminal
  assert.equal(sectionOf(sectionUrl('login', 'https://fire.bothub.chat/ru/app/desktop/trading')), null);
});

test('sections that show the terminal state wait for its save', () => {
  assert.deepEqual([...STATE_SECTIONS].sort(), ['alerts', 'favorites', 'portfolio']);
  for (const s of STATE_SECTIONS) assert.ok(APP_SECTIONS.includes(s), s);
  assert.equal(sectionOf('https://fire.bothub.chat/ru/app/desktop/favorites'), 'favorites');
});

test('the site is not answering: gateway and Cloudflare codes, not pages', () => {
  for (const c of [502, 503, 504, 520, 521, 522, 523, 524, 525, 526, 530, '502']) assert.ok(siteDown(c), String(c));
  for (const c of [200, 301, 304, 403, 404, 429, 500, 501, 519, 531, 0, undefined, null]) assert.ok(!siteDown(c), String(c));
});

// Full audit 12.12.2026, D20: «Copy link» put the app's own address
// (/ru/app/desktop/trading?s=…) on the clipboard — a bare terminal in a browser.
test('«Copy link» gives the public address of the place', () => {
  const h = 'https://fire.bothub.chat';
  assert.equal(publicUrlFor(`${h}/ru/app/desktop/trading?s=VIZ:USD-RUB`), `${h}/ru/trading?s=VIZ:USD-RUB`);
  assert.equal(publicUrlFor(`${h}/en/app/desktop/trading?s=RU%3ASBER&tf=1h&w=abc`), `${h}/en/trading?s=RU:SBER&tf=1h`);
  assert.equal(publicUrlFor(`${h}/ru/app/desktop/trading`), `${h}/ru/trading`);
  assert.equal(publicUrlFor(`${h}/ru/app/desktop/trading?shared=Ab_9`), `${h}/ru/trading/s/Ab_9`);
  assert.equal(publicUrlFor(`${h}/ru/app/desktop/trading?shared=../x`), `${h}/ru/trading`);
  assert.equal(publicUrlFor(`${h}/es/app/desktop/news?cat=crypto&kind=news`), `${h}/es?cat=crypto`);
  assert.equal(publicUrlFor(`${h}/ru/app/desktop/news?kind=blogs`), `${h}/ru/blogs`);
  assert.equal(publicUrlFor(`${h}/ru/app/desktop/favorites`), `${h}/ru/trading`);
  // The mirror stays the mirror; a site page is itself
  assert.equal(publicUrlFor('https://fire.bothub.ru/ru/app/desktop/trading?s=CRYPTO:BTC'), 'https://fire.bothub.ru/ru/trading?s=CRYPTO:BTC');
  assert.equal(publicUrlFor(`${h}/ru/news/123-nvda`), `${h}/ru/news/123-nvda`);
  assert.equal(publicUrlFor('https://evil.example/ru/app/desktop/trading'), null);
  assert.equal(publicUrlFor('http://fire.bothub.chat/ru/app/desktop/trading'), null);
});

// D13: the language of the app — the same page in another language
test('the same address in another language', () => {
  assert.equal(withLang('https://fire.bothub.chat/ru/app/desktop/trading?s=X', 'en'), 'https://fire.bothub.chat/en/app/desktop/trading?s=X');
  assert.equal(withLang('https://fire.bothub.chat/ru/me#me-prefs', 'fr'), 'https://fire.bothub.chat/fr/me#me-prefs');
  assert.equal(withLang('https://fire.bothub.chat/ru', 'es'), 'https://fire.bothub.chat/es');
  assert.equal(withLang('https://fire.bothub.chat/api/x', 'en'), 'https://fire.bothub.chat/api/x');
  assert.equal(withLang('https://fire.bothub.chat/ru/me', 'de'), 'https://fire.bothub.chat/ru/me');
  assert.equal(withLang('https://evil.example/ru/me', 'en'), 'https://evil.example/ru/me');
});

// D11: linking a sign-in service and Alor in one step — a button that opens the
// place in the system browser. The address the site draws, the place it asks for;
// anything not of our site is refused (the same check as lib/app-mode.js, browserTo)
test('«Open in the browser»: only a place of our site', () => {
  const h = 'https://fire.bothub.chat';
  const b = (to) => `${h}/ru/app/desktop/browser?to=${encodeURIComponent(to)}`;
  assert.equal(browserOpenTarget(b('/ru/me#me-security')), `${h}/ru/me#me-security`);
  assert.equal(browserOpenTarget(b('/en/me/keys#me-keys-alor')), `${h}/en/me/keys#me-keys-alor`);
  assert.equal(browserOpenTarget('https://fire.bothub.ru/ru/app/desktop/browser?to=%2Fru%2Fme'), 'https://fire.bothub.ru/ru/me');
  for (const to of ['//evil.example/x', '/ru//evil.example', 'https://evil.example/', '/ru\\evil', '/me', 'javascript:alert(1)', '/ru/me#<x>', '', '/ru/ me'])
    assert.equal(browserOpenTarget(b(to)), null, to);
  assert.equal(browserOpenTarget(`${h}/ru/app/desktop/trading?to=%2Fru%2Fme`), null);
  assert.equal(browserOpenTarget('https://evil.example/ru/app/desktop/browser?to=%2Fru%2Fme'), null);
});

// D19: the Account menu showed «Sign out» to a guest and «Sign in» after a sign-in
test('the Account menu follows the sign-in', () => {
  const acts = (m) => m.filter((x) => x.action).map((x) => x.action);
  assert.deepEqual(acts(accountMenu({ signedIn: false })), ['login', 'login-window', 'open-site']);
  assert.deepEqual(acts(accountMenu({ signedIn: true, nick: 'qa' })), ['open-me', 'logout', 'open-site']);
  assert.deepEqual(accountMenu({ signedIn: true, nick: 'qa' })[0], { nick: 'qa' });
  assert.ok(!accountMenu({ signedIn: true }).some((x) => x.nick), 'no nick yet — no line');
  for (const signedIn of [true, false]) {
    const a = acts(accountMenu({ signedIn }));
    assert.equal(a.includes('logout'), signedIn);
    assert.equal(a.includes('login') || a.includes('login-window'), !signedIn);
  }
});

// V8: the GTK menu bar is light over the dark app — hidden on Linux, the menu opens from the rail and F10
test('the menu bar is hidden on Linux only; F10 opens the menu there', () => {
  assert.equal(menuBarHidden('linux'), true);
  assert.equal(menuBarHidden('win32'), false);
  assert.equal(menuBarHidden('darwin'), false);
  const f10 = { type: 'keyDown', key: 'F10' };
  assert.equal(shortcutFor(f10, 'linux'), 'app-menu');
  assert.equal(shortcutFor(f10, 'win32'), null);
  assert.equal(shortcutFor(f10, 'darwin'), null);
});
