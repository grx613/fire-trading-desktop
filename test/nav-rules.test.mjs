// Rules of the app window: what opens inside, what goes to the system browser,
// the sign-in exception, permissions, language, start address, shortcuts.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLOWED_PERMISSIONS,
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
  sectionUrl,
  shortcutFor,
  startUrl,
} from '../src/nav-rules.js';
import { KEYS, rowOf, t } from '../src/i18n.js';
import { normSettings } from '../src/settings.js';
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

test('our pages in a new window open a new app window', () => {
  assert.equal(decideWindowOpen({ opener: TRADING, to: 'https://fire.bothub.chat/en/trading?s=AAPL' }), 'window');
  assert.equal(decideWindowOpen({ opener: TRADING, to: 'https://fire.bothub.ru/ru' }), 'window');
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
  assert.equal(startUrl({ lang: 'ru', host: 'fire.bothub.ru' }), 'https://fire.bothub.ru/ru/trading');
  assert.equal(startUrl({ lang: 'de', host: 'evil.com' }), 'https://fire.bothub.chat/en/trading');
  assert.equal(startUrl(), 'https://fire.bothub.chat/en/trading');
  assert.equal(sectionUrl('alerts', 'https://fire.bothub.ru/es/trading'), 'https://fire.bothub.ru/es/alerts');
  assert.equal(sectionUrl('news', 'https://fire.bothub.chat/fr/trading'), 'https://fire.bothub.chat/fr');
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
  assert.deepEqual(s, { lang: null, host: 'fire.bothub.chat', autostart: false, bounds: null, trayHintShown: false });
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
