// FiRe Trading for the desktop (BotHub FiRe): the terminal as an app of its own —
// the terminal on the whole window (no menus, search or footer of the site, no
// cookie banner, no third-party scripts), a native menu bar, tray, alerts as
// system notifications while the window is closed, start at login, several
// chart windows, shortcuts, auto-update, own anonymous usage statistics.
// Sections next to the terminal (the rail on the left, View menu): News,
// Favorites, Alerts, Me — they open in a view over the terminal, which stays
// alive. Sign-in goes through the system browser (browser-login.js).
//
// The app holds no copy of the site: the terminal comes from the site's app
// address (/<lang>/app/desktop/trading); the `fireapp` cookie the app sets in
// its own cookie jar makes the site draw its sign-in and section pages bare as
// well. The other pages of the site (a story, forum, markets…) open in the
// system browser.
// What may open in the window, what goes to the system browser and which
// permissions a page gets is decided by the pure rules in nav-rules.js (tested
// without Electron).
import { app, BrowserWindow, Menu, Notification, Tray, WebContentsView, clipboard, dialog, ipcMain, nativeImage, net, powerMonitor, screen, session, shell } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import updaterPkg from 'electron-updater';
import {
  APP_COOKIE,
  LANGS,
  OUR_HOSTS,
  PLATFORM,
  accelerator,
  accountMenu,
  appUrlFor,
  browserOpenTarget,
  menuBarHidden,
  publicUrlFor,
  withLang,
  actionSection,
  siteDown,
  STATE_SECTIONS,
  siteUrlFor,
  canOpenExternal,
  classifyUrl,
  createNotifyGate,
  decideNavigation,
  decidePermission,
  decideWindowOpen,
  desktopUserAgent,
  isOurUrl,
  langFromLocale,
  langFromUrl,
  isBrowserLoginStart,
  sectionOf,
  sectionUrl,
  shortcutFor,
  startUrl,
  SHORTCUTS,
} from './nav-rules.js';
import { t } from './i18n.js';
import { createSettings, THEMES } from './settings.js';
import { createCounter, headerValue, newInstallId, pingBody, HEADER, PING_EVERY_MS, PING_PATH } from './stats.js';
import { createAutostart } from './autostart.js';
import { buttonState } from './update-button.js';
import { FEED_URL, FOCUS_CHECK_MS, RELEASES_URL, MAX_ZIP_BYTES, bundleRootOf, guardedFetch, hashMatches, isNewer, legacyRemovable, legacySibling, netFetch, parseLatestYml, pickZip, plistInfo, renamePlan, renameScript, replaceable, swapScript, unpackedOk, updateCheckDue, updateTarget } from './mac-update.js';
import { APP_NAME, LEGACY_NAME, internalName, profileDir } from './profile.js';
import { ANALYTICS_RE, CHECK_HEADER } from './self-check.js';
import { LOGIN_PATH_API, browserLoginUrl, listenForCode, newPkce, sessionCookieOf } from './browser-login.js';
import { SESSION_COOKIE, accountStateOf, freshSince, isSessionCookie, isSignedIn, mirrorPlan, pageAfterAccountChange } from './account-sync.js';
import { ERROR_GAP_MS, FOCUS_GAP_MS, PROBE_MS, PROBE_PATH, createDomains, probeAnswerOk } from './domains.js';
import { hostVariants, pickRoute, pickUrl, servePick } from './host-pick.js';

const { autoUpdater } = updaterPkg;
const here = path.dirname(fileURLToPath(import.meta.url));
const ASSETS = path.join(here, '..', 'assets');
const PRELOAD = path.join(here, 'preload.cjs');
// How long a section that shows the terminal's state waits for the terminal's save (showSection)
const SAVE_WAIT_MS = 2500;
const AUTH_FLOW_MS = 10 * 60 * 1000;
const isMac = process.platform === 'darwin';
// Linux: the GTK menu bar is hidden, the menu opens from the rail's «Menu» button and F10 (nav-rules.js)
const MENU_HIDDEN = menuBarHidden(process.platform);
// How long after «Open in the browser» coming back to the app draws the page that asked again
const BROWSER_RETURN_MS = 30 * 60 * 1000;

// The profile folder and, on Linux, the internal name stay those of 0.1.2
// («BotHub FiRe»): the app was renamed to «FiRe Trading» in 0.1.3, and
// Electron derives the folder (and on Linux the keyring entry of the cookie
// key) from the name — without this the sign-in and settings would be lost.
// Before anything reads userData: the single-instance lock and the cookie file
// below live there. profile.js.
if (internalName(process.platform)) app.setName(internalName(process.platform));
app.setPath('userData', profileDir(app.getPath('appData')));

const SELFTEST = process.env.FIRE_DESKTOP_SELFTEST || '';
const CHECK = process.env.FIRE_DESKTOP_CHECK === '1' || Boolean(SELFTEST);

// macOS: no Keychain. Chromium encrypts cookies with a key from the login
// keychain, and an app without a Developer ID changes its signature with every
// version — macOS then asks for the keychain password («<app> wants to
// use … Safe Storage») at start and after each update. The mock keychain uses
// a fixed key instead: the cookies on disk are only obfuscated, like Chromium's
// own «basic» store on Linux; the files are in the user's own profile folder.
// Goes away with the Developer ID (README, «Связка ключей macOS»).
if (isMac) app.commandLine.appendSwitch('use-mock-keychain');

// Was there a session cookie of the site before this start? Read from the
// cookie database file before Chromium opens it (cookie names are stored in
// plain text; the values are what cannot be read without the old key). Only
// to tell «please sign in once more» from «you were never signed in».
function hadSessionCookie() {
  for (const f of [path.join(app.getPath('userData'), 'Network', 'Cookies'), path.join(app.getPath('userData'), 'Cookies')]) {
    try {
      if (fs.statSync(f).size > 64 * 1024 * 1024) continue;
      if (fs.readFileSync(f).includes('bd_session')) return true;
    } catch {}
  }
  return false;
}
const HAD_SESSION = isMac ? hadSessionCookie() : false;

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  start();
}

function start() {
  app.setAppUserModelId('chat.bothub.fire');
  let settings;
  let autostart;
  let tray = null;
  let quitting = false;
  let unread = 0;
  const windows = new Set();
  const authFlow = new Map(); // webContents.id → time the sign-in started
  const navCur = new Map(); // webContents.id → address of the navigation in progress
  const offline = new Map(); // webContents.id → address to retry
  const navAt = new Map(); // webContents.id → { start, commit }: times of its last main-frame navigation
  const notifyGate = createNotifyGate();
  const usage = createCounter();
  const shown = new Map(); // tag → Notification (kept so the click handler is not collected)
  let browserReturn = null; // { id, at }: the page that sent the person to the browser (D11)

  const lang = () => settings.get('lang') || langFromLocale((app.getPreferredSystemLanguages?.() || [])[0] || app.getLocale());
  const host = () => settings.get('host');
  const iconPath = (name) => path.join(ASSETS, name);
  const mainWindow = () => [...windows][0] || null;

  // ---------- navigation rules for every web page the app creates ----------
  const inAuth = (id) => {
    const at = authFlow.get(id);
    if (at && Date.now() - at < AUTH_FLOW_MS) return true;
    authFlow.delete(id);
    return false;
  };
  const setAuth = (id, on) => (on ? authFlow.has(id) || authFlow.set(id, Date.now()) : authFlow.delete(id));

  const openExternal = (url) => {
    if (!canOpenExternal(url)) return;
    usage.add('external');
    if (isOurUrl(url)) return openOurs(url);
    shell.openExternal(url).catch(() => {});
  };
  // Our site in the browser: through the loopback page that probes both hosts
  // from the browser itself (host-pick.js) — the browser may not open the host
  // the app uses (a VPN of the browser only). The app checks its own host too.
  const LOOPBACK_PICK = /^http:\/\/127\.0\.0\.1:\d{1,5}\/fire-open\?k=[A-Za-z0-9_-]+$/;
  const openLoopback = (url) => LOOPBACK_PICK.test(url) && shell.openExternal(url).catch(() => {});
  async function openOurs(url) {
    checkHost();
    const urls = hostVariants(url, host());
    try {
      const p = await servePick({ urls, lang: lang() });
      openLoopback(p.url);
    } catch {
      shell.openExternal(urls[0]).catch(() => {});
    }
  }

  // ---------- sections: the terminal stays, the others open in a view over it ----------
  // win → { view, on }; webContents.id of a section view → its window
  const sections = new Map();
  const sectionOwner = new Map();
  const ownerOf = (contents) => (contents ? BrowserWindow.fromWebContents(contents) || sectionOwner.get(contents.id) || null : null);
  const isSectionView = (contents) => sectionOwner.has(contents?.id);
  const activeContents = (win) => {
    const s = win && sections.get(win);
    return s?.on ? s.view.webContents : win?.webContents;
  };
  const layoutSection = (win) => {
    const s = sections.get(win);
    if (!s || win.isDestroyed()) return;
    const [width, height] = win.getContentSize();
    s.view.setBounds({ x: 0, y: 0, width, height });
  };
  function showSection(win, url) {
    if (!win || win.isDestroyed()) return;
    let s = sections.get(win);
    if (!s) {
      const view = new WebContentsView({ webPreferences: webPrefs() });
      view.setBackgroundColor('#07080d');
      win.contentView.addChildView(view);
      s = { view, on: false };
      sections.set(win, s);
      const c = view.webContents;
      sectionOwner.set(c.id, win);
      c.on('before-input-event', (e, input) => {
        if (isMac) return;
        const action = shortcutFor(input, process.platform);
        if (!action) return;
        e.preventDefault();
        runAction(action, win);
      });
      c.on('context-menu', (_e, p) => contextMenu(win, p, c));
      c.on('did-fail-load', (_e, code, _desc, failed, isMainFrame) => {
        if (isMainFrame && code !== -3 && isOurUrl(failed)) {
          showOffline(c, failed);
          checkHost(ERROR_GAP_MS);
        }
      });
      c.on('page-title-updated', (e) => {
        e.preventDefault();
        if (s.on) win.setTitle(c.getTitle() || APP_NAME);
      });
      c.on('destroyed', () => sectionOwner.delete(c.id));
      c.on('dom-ready', () => {
        if (isOurUrl(c.getURL())) c.insertCSS('.pwa-hide{display:none!important}').catch(() => {});
      });
      win.on('resize', () => layoutSection(win));
      // The view's page is not closed together with the window by itself
      win.on('closed', () => {
        sections.delete(win);
        try {
          if (!c.isDestroyed()) c.close();
        } catch {}
      });
      if (CHECK) c.setAudioMuted(true);
    }
    const c = s.view.webContents;
    // A section that shows the terminal's state: what the terminal has not sent yet goes to the
    // account first (no longer than SAVE_WAIT_MS), then the section reads it (STATE_SECTIONS)
    const load = () => {
      if (c.isDestroyed()) return;
      if (c.getURL() !== url) c.loadURL(url).catch(() => {});
      else if (STATE_SECTIONS.includes(sectionOf(url))) c.reload();
    };
    if (STATE_SECTIONS.includes(sectionOf(url)) && !win.webContents.isDestroyed()) {
      const saved = win.webContents.executeJavaScript('window.__trading?.saveNow?.()', true).catch(() => null);
      Promise.race([saved, new Promise((res) => setTimeout(res, SAVE_WAIT_MS))]).then(load);
    } else load();
    revealSection(win);
    usage.add('section');
  }
  // The section view comes to the front as it is (no new address)
  function revealSection(win) {
    const s = win && !win.isDestroyed() && sections.get(win);
    if (!s) return;
    layoutSection(win);
    s.view.setVisible(true);
    s.on = true;
    s.view.webContents.focus();
    win.setTitle(s.view.webContents.getTitle() || APP_NAME);
  }
  function hideSection(win) {
    const s = win && sections.get(win);
    if (!s?.on) return;
    s.view.setVisible(false);
    s.on = false;
    win.webContents.focus();
    win.setTitle(win.webContents.getTitle() || APP_NAME);
  }
  // An address of our site in a window: a section → its place; the terminal → the terminal
  function openInWindow(win, url) {
    const sec = sectionOf(url);
    if (sec && sec !== 'trading') return showSection(win, url);
    hideSection(win);
    const inApp = appUrlFor(url);
    if (inApp && inApp !== win.webContents.getURL() && (sec !== 'trading' || new URL(inApp).search)) win.webContents.loadURL(inApp).catch(() => {});
  }

  const onNavigate = (contents, e, to, kind) => {
    if (e.isMainFrame === false) return; // frames inside our pages (sign-in widgets) live by the page's own rules
    if (offline.has(contents.id) && kind === 'navigate') offline.delete(contents.id);
    // «Open in the browser» of the site (linking a sign-in service, Alor in one step): the place opens
    // in the system browser; back in the app, the page that asked is drawn again (browserReturn)
    const inBrowser = kind === 'navigate' ? browserOpenTarget(to) : null;
    if (inBrowser) {
      e.preventDefault();
      browserReturn = { id: contents.id, at: Date.now() };
      openExternal(inBrowser);
      return;
    }
    // Sign-in through the system browser: the app's button and Google
    if (kind === 'navigate' && isBrowserLoginStart(to)) {
      e.preventDefault();
      browserLogin(loginOrigin(null, contents));
      return;
    }
    // A section of the app from the rail or a link: the terminal is not reloaded
    const win = ownerOf(contents);
    const sec = kind === 'navigate' && win ? sectionOf(to) : null;
    if (sec) {
      const fromTerminal = contents === win.webContents;
      if (fromTerminal && sec !== 'trading') {
        e.preventDefault();
        showSection(win, appUrlFor(to));
        return;
      }
      if (!fromTerminal && sec === 'trading') {
        e.preventDefault();
        openInWindow(win, to);
        return;
      }
    }
    const from = kind === 'redirect' ? navCur.get(contents.id) || contents.getURL() : contents.getURL();
    const d = decideNavigation({ from, to, authFlow: inAuth(contents.id), redirect: kind === 'redirect' });
    if (d.action === 'allow') {
      setAuth(contents.id, d.authFlow);
      navCur.set(contents.id, to);
      return;
    }
    e.preventDefault();
    if (d.action === 'rewrite') {
      setAuth(contents.id, false);
      // A server redirect to a site page in the section view (the site's «Log out»
      // ends on its home page): the view stays a section — «Me» — rather than
      // turn into a second terminal
      const url = isSectionView(contents) && sectionOf(d.url) === 'trading' && kind === 'redirect' ? sectionUrl('me', d.url, { lang: lang(), host: host() }) : d.url;
      contents.loadURL(url).catch(() => {});
    } else if (d.action === 'external') openExternal(to);
    else if (d.action === 'google') browserLogin(loginOrigin(null, contents));
  };

  // Safety net: whatever way a window got to a page (history, a missed event),
  // a non-site page is allowed only during a sign-in; otherwise back to the site.
  const guardLoaded = (contents, url) => {
    const kind = classifyUrl(url);
    if (kind === 'ours') {
      setAuth(contents.id, false);
      // A page of the site, not of the app (history, a missed event): back to the app address
      const inApp = appUrlFor(url);
      if (inApp !== url) {
        const home = isSectionView(contents) ? sectionUrl('news', url, { lang: lang(), host: host() }) : startUrl({ lang: langFromUrl(url) || lang(), host: host() });
        contents.loadURL(inApp || home).catch(() => {});
        return;
      }
      // A page in another language (the language row of «Me»): the language of the whole app
      const l = langFromUrl(url);
      if (l && l !== settings.get('lang')) setLang(l);
      return;
    }
    if (offline.has(contents.id) && url.startsWith('data:text/html')) return;
    if (kind === 'auth' && inAuth(contents.id)) return;
    if (url === 'about:blank') return;
    contents.loadURL(isSectionView(contents) ? sectionUrl('news', null, { lang: lang(), host: host() }) : startUrl({ lang: lang(), host: host() })).catch(() => {});
  };

  app.on('web-contents-created', (_e, contents) => {
    contents.on('will-navigate', (e, url) => onNavigate(contents, e, e.url || url, 'navigate'));
    contents.on('will-redirect', (e, url) => onNavigate(contents, e, e.url || url, 'redirect'));
    contents.on('did-navigate', (_e, url) => guardLoaded(contents, url));
    // The site answers, but only its gateway does (502 while it restarts, Cloudflare's 52x): the
    // app's own «Cannot reach the site» page, which tries again, rather than an empty dark view
    contents.on('did-navigate', (_e, url, code) => {
      if (!isOurUrl(url)) return;
      if (siteDown(code)) {
        showOffline(contents, url);
        checkHost(ERROR_GAP_MS);
      } else offline.delete(contents.id);
    });
    // When the page last asked for its address and got it (account-sync.js: a
    // page that did so after the session cookie changed is not reloaded once more)
    const noteNav = (e, _url, isInPlace, isMainFrame) => {
      if ((e?.isMainFrame ?? isMainFrame) && !(e?.isSameDocument ?? isInPlace)) navAt.set(contents.id, { ...navAt.get(contents.id), start: Date.now() });
    };
    contents.on('did-start-navigation', noteNav);
    contents.on('did-redirect-navigation', noteNav);
    contents.on('did-navigate', () => navAt.set(contents.id, { ...navAt.get(contents.id), commit: Date.now() }));
    contents.on('will-attach-webview', (e) => e.preventDefault());
    contents.on('destroyed', () => {
      authFlow.delete(contents.id);
      navCur.delete(contents.id);
      offline.delete(contents.id);
      navAt.delete(contents.id);
    });
    contents.setWindowOpenHandler(({ url }) => {
      const d = decideWindowOpen({ opener: contents.getURL(), to: url, authFlow: inAuth(contents.id) });
      if (d === 'window') {
        // A page of the site over the terminal of this window; a terminal — a new app window
        const sec = sectionOf(url);
        const owner = ownerOf(contents);
        if (sec && sec !== 'trading' && owner) showSection(owner, appUrlFor(url));
        else createWindow(appUrlFor(url));
        return { action: 'deny' };
      }
      if (d === 'auth-popup') {
        // The provider's sign-in popup (Telegram): a small child window, same
        // sandbox; the preload exposes nothing on a foreign page
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            width: 560,
            height: 680,
            autoHideMenuBar: true,
            webPreferences: webPrefs(),
          },
        };
      }
      if (d === 'external') openExternal(url);
      else if (d === 'google') browserLogin(loginOrigin(null, contents));
      return { action: 'deny' };
    });
    contents.on('did-create-window', (child) => {
      setAuth(child.webContents.id, true);
      child.setMenu?.(null);
    });
  });

  const webPrefs = () => ({
    preload: PRELOAD,
    contextIsolation: true,
    sandbox: true,
    nodeIntegration: false,
    nodeIntegrationInWorker: false,
    nodeIntegrationInSubFrames: false,
    webviewTag: false,
    navigateOnDragDrop: false,
    safeDialogs: true,
    spellcheck: false,
    additionalArguments: [`--fire-desktop-version=${app.getVersion()}`],
  });

  // ---------- windows ----------
  function createWindow(url, { hidden = false } = {}) {
    const first = windows.size === 0;
    // Size and place of the last moved or resized window; the next windows step aside
    const saved = settings.get('bounds');
    const area = screen.getPrimaryDisplay().workAreaSize;
    const fits = saved && screen.getDisplayMatching(saved);
    const step = first ? 0 : 28 * (windows.size % 8);
    const bounds = fits ? { ...saved, x: saved.x + step, y: saved.y + step } : { width: Math.min(1440, area.width), height: Math.min(900, area.height) };
    const win = new BrowserWindow({
      ...(fits ? { x: bounds.x, y: bounds.y } : {}),
      width: bounds.width,
      height: bounds.height,
      minWidth: 400,
      minHeight: 300,
      show: false,
      backgroundColor: '#07080d',
      title: APP_NAME,
      icon: isMac ? undefined : iconPath('icon-512.png'),
      // Linux: no GTK menu bar over the app — the menu opens from the rail's button or F10 (menuBarHidden)
      autoHideMenuBar: MENU_HIDDEN,
      webPreferences: webPrefs(),
    });
    if (MENU_HIDDEN) win.setMenuBarVisibility(false);
    windows.add(win);
    if (!first) usage.add('window');
    const contents = win.webContents;
    if (first && saved?.maximized) win.maximize();
    let boundsTimer = null;
    const keepBounds = () => {
      clearTimeout(boundsTimer);
      boundsTimer = setTimeout(() => !win.isDestroyed() && !win.isFullScreen() && saveBounds(win), 500);
    };
    for (const ev of ['resize', 'move', 'maximize', 'unmaximize']) win.on(ev, keepBounds);
    win.once('ready-to-show', () => {
      if (!hidden) win.show();
    });

    contents.on('before-input-event', (e, input) => {
      if (isMac) return; // on macOS the app menu owns the shortcuts
      const action = shortcutFor(input, process.platform);
      if (!action) return;
      e.preventDefault();
      runAction(action, win);
    });
    contents.on('context-menu', (_e, p) => contextMenu(win, p));
    contents.on('did-fail-load', (_e, code, _desc, failed, isMainFrame) => {
      if (!isMainFrame || code === -3 /* aborted: our own preventDefault or a new navigation */) return;
      if (!isOurUrl(failed)) return;
      showOffline(contents, failed);
      // Maybe this host does not open here: the other one is tried (domains.js)
      checkHost(ERROR_GAP_MS);
    });
    contents.on('page-title-updated', (e) => {
      e.preventDefault();
      win.setTitle(`${contents.getTitle() || APP_NAME}`);
    });

    win.on('close', (e) => {
      if (!win.isFullScreen()) saveBounds(win);
      if (quitting || SELFTEST) return;
      // The last window goes to the tray instead of closing: alerts keep coming
      if (windows.size === 1) {
        e.preventDefault();
        win.hide();
        if (!settings.get('trayHintShown')) {
          settings.set('trayHintShown', true);
          if (Notification.isSupported()) new Notification({ title: APP_NAME, body: t(lang(), 'inTray'), icon: iconPath('icon-192.png') }).show();
        }
      }
    });
    win.on('closed', () => {
      clearTimeout(boundsTimer);
      windows.delete(win);
    });
    win.on('enter-full-screen', () => usage.add('fullscreen'));

    if (CHECK) contents.setAudioMuted(true);
    // A page of the site (a story, a symbol…) opens over the terminal of the new window
    const sec = sectionOf(url);
    if (sec && sec !== 'trading') {
      contents.loadURL(startUrl({ lang: langFromUrl(url) || lang(), host: host() })).catch(() => {});
      showSection(win, appUrlFor(url));
    } else contents.loadURL(appUrlFor(url) || startUrl({ lang: lang(), host: host() })).catch(() => {});
    return win;
  }

  const saveBounds = (win) => {
    try {
      settings.set('bounds', { ...win.getNormalBounds(), maximized: win.isMaximized() });
    } catch {}
  };

  const showWindow = (win = mainWindow()) => {
    if (!win) return createWindow(startUrl({ lang: lang(), host: host() }));
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    return win;
  };

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  function showOffline(contents, url) {
    offline.set(contents.id, url);
    const l = lang();
    const html = `<!doctype html><html lang="${l}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${APP_NAME}</title><style>body{background:#07080d;color:#e8eaf0;font:16px/1.5 system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center}a{color:#ff7a3d}</style></head><body><div><h1>${esc(t(l, 'offlineTitle'))}</h1><p>${esc(t(l, 'offlineText'))}</p><p><a href="${esc(url)}">${esc(t(l, 'retry'))}</a>${isSectionView(contents) ? ` · <a href="${esc(startUrl({ lang: langFromUrl(url) || l, host: host() }))}">${esc(APP_NAME)}</a>` : ''}</p></div></body></html>`;
    contents.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).catch(() => {});
    setTimeout(() => {
      if (!contents.isDestroyed() && offline.get(contents.id) === url) contents.loadURL(url).catch(() => {});
    }, 30000);
  }

  // ---------- actions (shortcuts, menus) ----------
  function runAction(action, win = BrowserWindow.getFocusedWindow() || mainWindow()) {
    // The page in front: a section over the terminal or the terminal itself
    const c = activeContents(win);
    const cur = c?.getURL() || '';
    const fallback = { lang: lang(), host: host() };
    // Sections over the terminal (actionSection): the rail's sections, «Sign in in the app
    // window» («Me»: the sign-in page for a guest, the account when signed in), the site's
    // feedback, help and privacy — the terminal is never unloaded for them
    const sec = actionSection(action);
    if (sec) {
      if (action === 'login-window') usage.add('login');
      return win && showSection(win, sectionUrl(sec, cur, fallback));
    }
    switch (action) {
      case 'new-window':
        return showWindow(createWindow(sectionUrl('trading', cur, fallback)));
      case 'reload':
        return offline.has(c?.id) ? c.loadURL(offline.get(c.id)).catch(() => {}) : c?.reload();
      case 'close-window':
        return win?.close();
      case 'quit':
        quitting = true;
        return app.quit();
      case 'zoom-in':
        return c && c.setZoomLevel(Math.min(5, c.getZoomLevel() + 0.5));
      case 'zoom-out':
        return c && c.setZoomLevel(Math.max(-5, c.getZoomLevel() - 0.5));
      case 'zoom-reset':
        return c?.setZoomLevel(0);
      case 'fullscreen':
        return win?.setFullScreen(!win.isFullScreen());
      case 'back':
        return c?.navigationHistory.canGoBack() && c.navigationHistory.goBack();
      case 'forward':
        return c?.navigationHistory.canGoForward() && c.navigationHistory.goForward();
      case 'new-tab':
        // The «+» of the tab strip (public/trading-host/app.js of the site)
        hideSection(win);
        return win?.webContents.executeJavaScript('window.__trading?.appNewTab?.()', true).catch(() => {});
      case 'open-trading':
        hideSection(win);
        if (win && sectionOf(win.webContents.getURL()) !== 'trading') win.webContents.loadURL(sectionUrl('trading', cur, fallback)).catch(() => {});
        return;
      case 'how-to':
        usage.add('tour');
        hideSection(win);
        return win?.webContents.executeJavaScript('window.__trading?.tour?.()', true).catch(() => {});
      case 'open-site':
        return openExternal(siteUrlFor(cur, fallback));
      case 'login':
        usage.add('login');
        return browserLogin(loginOrigin(win, null));
      case 'logout':
        return signOut();
      case 'about':
        return dialog.showMessageBox(win || undefined, { type: 'info', title: APP_NAME, message: APP_NAME, detail: t(lang(), 'aboutText', { v: app.getVersion() }) });
      case 'copy-link': {
        // The public address of the place, not the app's own (publicUrlFor)
        const pub = publicUrlFor(cur);
        if (pub) clipboard.writeText(pub);
        return;
      }
      case 'app-menu':
        return popAppMenu(win);
      case 'toggle-rail':
        return setRailNarrow(!settings.get('railNarrow'));
      default:
    }
  }

  function contextMenu(win, p, contents = win.webContents) {
    const l = lang();
    const items = [];
    if (p.linkURL && /^https:/.test(p.linkURL)) {
      if (appUrlFor(p.linkURL)) items.push({ label: t(l, 'openLinkNewWindow'), click: () => createWindow(appUrlFor(p.linkURL)) });
      else items.push({ label: t(l, 'openInBrowser'), click: () => openExternal(p.linkURL) });
      items.push({ label: t(l, 'copyLink'), click: () => clipboard.writeText(publicUrlFor(p.linkURL) || p.linkURL) }, { type: 'separator' });
    }
    if (p.isEditable) items.push({ label: t(l, 'cut'), role: 'cut' }, { label: t(l, 'copy'), role: 'copy' }, { label: t(l, 'paste'), role: 'paste' }, { label: t(l, 'selectAll'), role: 'selectAll' });
    else if (p.selectionText) items.push({ label: t(l, 'copy'), role: 'copy' });
    if (!items.length) {
      const h = contents.navigationHistory;
      items.push(
        { label: t(l, 'back'), enabled: h.canGoBack(), click: () => h.goBack() },
        { label: t(l, 'forward'), enabled: h.canGoForward(), click: () => h.goForward() },
        { label: t(l, 'reload'), click: () => runAction('reload', win) },
      );
    }
    Menu.buildFromTemplate(items).popup({ window: win });
  }

  // ---------- menus: tray and (macOS) the app menu ----------
  function trayMenu() {
    const l = lang();
    return Menu.buildFromTemplate([
      { label: t(l, 'open'), click: () => showWindow() },
      { label: t(l, 'newWindow'), click: () => runAction('new-window') },
      { type: 'separator' },
      {
        label: t(l, 'mirror'),
        submenu: OUR_HOSTS.map((h) => ({
          label: h,
          type: 'radio',
          checked: host() === h,
          click: () => switchHost(h),
        })),
      },
      { label: t(l, 'autostart'), type: 'checkbox', checked: settings.get('autostart'), click: (it) => setAutostart(it.checked) },
      ...updateItems(),
      { label: t(l, 'checkUpdates'), click: () => checkUpdates(true) },
      { label: t(l, 'version', { v: app.getVersion() }), enabled: false },
      { type: 'separator' },
      { label: t(l, 'quit'), click: () => runAction('quit') },
    ]);
  }

  // The menu bar: File, View, Account, Help (and the app menu on macOS). On
  // Windows and Linux the shortcuts are handled by before-input-event (one
  // action may have two keys), so the menu only shows them (registerAccelerator: false)
  function appMenu() {
    const l = lang();
    const item = (action, label, extra = {}) => {
      const s = SHORTCUTS.find((x) => x.action === action);
      return { label, accelerator: s ? accelerator(s) : undefined, registerAccelerator: isMac, click: () => runAction(action), ...extra };
    };
    // No theme chosen yet — the site's default one is on screen (DEFAULT_THEME there)
    const themeNow = settings.get('theme') || THEMES[0];
    const file = {
      label: t(l, 'menuFile'),
      submenu: [
        item('new-window', t(l, 'newWindow')),
        item('new-tab', t(l, 'newTab')),
        { type: 'separator' },
        {
          label: t(l, 'mirror'),
          submenu: OUR_HOSTS.map((h) => ({ label: h, type: 'radio', checked: host() === h, click: () => switchHost(h) })),
        },
        { label: t(l, 'autostart'), type: 'checkbox', checked: settings.get('autostart'), click: (it) => setAutostart(it.checked) },
        { type: 'separator' },
        item('close-window', t(l, 'closeWindow')),
        ...(isMac ? [] : [item('quit', t(l, 'quit'))]),
      ],
    };
    const view = {
      label: t(l, 'menuView'),
      submenu: [
        item('open-trading', t(l, 'secTrading')),
        item('open-news', t(l, 'secNews')),
        item('open-favorites', t(l, 'secFavorites')),
        item('open-alerts', t(l, 'secAlerts')),
        item('open-portfolio', t(l, 'secPortfolio')),
        item('open-me', t(l, 'secMe')),
        item('toggle-rail', t(l, 'railNarrow'), { type: 'checkbox', checked: settings.get('railNarrow') }),
        { type: 'separator' },
        item('fullscreen', t(l, 'fullscreen'), isMac ? { accelerator: 'Ctrl+Cmd+F', registerAccelerator: true } : {}),
        {
          label: t(l, 'theme'),
          submenu: THEMES.map((k) => ({ label: t(l, `theme:${k}`), type: 'radio', checked: themeNow === k, click: () => setTheme(k) })),
        },
        {
          label: t(l, 'zoom'),
          submenu: [item('zoom-in', t(l, 'zoomIn')), item('zoom-out', t(l, 'zoomOut')), item('zoom-reset', t(l, 'zoomReset'))],
        },
        // The language of the app: every page of every window is drawn again in it (setLang)
        {
          label: t(l, 'language'),
          submenu: LANGS.map((k) => ({ label: t(k, 'langName'), type: 'radio', checked: l === k, click: () => setLang(k) })),
        },
        { type: 'separator' },
        item('reload', t(l, 'reload')),
        item('back', t(l, 'back')),
        item('forward', t(l, 'forward')),
        item('copy-link', t(l, 'copyPageLink')),
      ],
    };
    // Only what can be done now: a guest signs in, a signed-in person sees who and signs out (accountMenu)
    const ACCOUNT_LABELS = { login: 'signInBrowser', 'login-window': 'signIn', 'open-me': 'secMe', logout: 'signOut', 'open-site': 'openSite' };
    const account = {
      label: t(l, 'menuAccount'),
      submenu: accountMenu({ signedIn: isSignedIn(accountState), nick: accountNick }).map((x) =>
        x.separator ? { type: 'separator' } : x.nick ? { label: t(l, 'loginAs', { nick: x.nick }), enabled: false } : item(x.action, t(l, ACCOUNT_LABELS[x.action])),
      ),
    };
    const help = {
      label: t(l, 'menuHelp'),
      ...(isMac ? { role: 'help' } : {}),
      submenu: [
        ...updateItems(),
        item('how-to', t(l, 'howTo')),
        item('help-scripts', t(l, 'scriptsHelp')),
        item('feedback', t(l, 'feedback')),
        { type: 'separator' },
        { label: t(l, 'checkUpdates'), click: () => checkUpdates(true) },
        { label: t(l, 'sendStats'), type: 'checkbox', checked: settings.get('stats'), click: (it) => settings.set('stats', it.checked) },
        item('privacy', t(l, 'privacy')),
        ...(isMac ? [] : [{ type: 'separator' }, item('about', t(l, 'about'))]),
      ],
    };
    // The Edit menu only on macOS (Cmd+C/V in text fields need it there); on
    // Windows and Linux its Ctrl+Z/Y would take the terminal's own undo and redo
    const tpl = [file, ...(isMac ? [{ role: 'editMenu' }] : []), view, account, ...(isMac ? [{ role: 'windowMenu' }] : []), help];
    if (isMac) {
      tpl.unshift({
        label: APP_NAME,
        submenu: [
          { role: 'about' },
          ...updateItems(),
          { label: t(l, 'checkUpdates'), click: () => checkUpdates(true) },
          { type: 'separator' },
          { role: 'hide' },
          { role: 'hideOthers' },
          { role: 'unhide' },
          { type: 'separator' },
          item('quit', t(l, 'quit')),
        ],
      });
    }
    return Menu.buildFromTemplate(tpl);
  }

  // ---------- the app's cookies on our site ----------
  // `fireapp=desktop`: the site draws its sign-in pages bare for the app window.
  // `theme`: the theme chosen in View → Theme (the site's own cookie). Both live
  // only in the app's cookie jar — the browser of the same person never gets them.
  const YEAR = 365 * 24 * 3600;
  const setCookie = (h, name, value) =>
    session.defaultSession.cookies
      .set({ url: `https://${h}/`, name, value, path: '/', secure: true, sameSite: 'lax', expirationDate: Math.floor(Date.now() / 1000) + YEAR })
      .catch(() => {});
  const appCookies = () => Promise.all(OUR_HOSTS.flatMap((h) => [setCookie(h, APP_COOKIE, PLATFORM), ...(settings.get('theme') ? [setCookie(h, 'theme', settings.get('theme'))] : [])]));

  // Every page of our site the app shows: terminals and section views
  const reloadOurPages = () => {
    for (const w of windows) {
      for (const c of [w.webContents, sections.get(w)?.view.webContents]) if (c && !c.isDestroyed() && isOurUrl(c.getURL())) c.reload();
    }
  };

  // The narrow section rail (icons only): the rail is the site's markup in every
  // page (terminal and section view); preload.cjs puts the class on <html> at
  // page start from this setting and flips it on `fire:rail` — no reload, the
  // terminal and the section page move with the rail by the site's CSS
  function setRailNarrow(v) {
    const narrow = v === true;
    settings.set('railNarrow', narrow);
    toOurPages('fire:rail', narrow);
    rebuildMenus();
  }
  // Every page of ours in every window: the terminal and the section view over it
  function toOurPages(ch, v) {
    for (const w of windows) {
      for (const c of [w.webContents, sections.get(w)?.view.webContents]) if (c && !c.isDestroyed() && isOurUrl(c.getURL())) c.send(ch, v);
    }
  }

  // The language of the app (View → Language, the language row of «Me»; full audit 12.12.2026,
  // D13): the menus at once, every page of ours in every window — the terminal and the
  // section view — in the new language, as a theme is applied to all of them
  function setLang(l) {
    if (!LANGS.includes(l)) return;
    settings.set('lang', l);
    for (const w of windows) {
      for (const c of [w.webContents, sections.get(w)?.view.webContents]) {
        if (!c || c.isDestroyed()) continue;
        const cur = offline.get(c.id) || c.getURL();
        if (!isOurUrl(cur) || langFromUrl(cur) === l) continue;
        if (offline.has(c.id)) {
          offline.set(c.id, withLang(cur, l));
          continue;
        }
        // The terminal sends what waits to the account first (as before a state section): nothing drawn is lost
        const saved = c === w.webContents ? c.executeJavaScript('window.__trading?.saveNow?.()', true).catch(() => null) : null;
        Promise.race([saved, new Promise((res) => setTimeout(res, saved ? SAVE_WAIT_MS : 0))]).then(() => !c.isDestroyed() && c.loadURL(withLang(cur, l)).catch(() => {}));
      }
    }
    rebuildMenus();
  }

  // The app menu as a popup (Linux, where the menu bar is hidden: the rail's «Menu» button, F10);
  // x, y — inside the window, by default its top left corner
  function popAppMenu(win, x = 8, y = 8) {
    if (!win || win.isDestroyed()) return;
    appMenu().popup({ window: win, x: Math.max(0, Math.round(x)), y: Math.max(0, Math.round(y)) });
  }

  async function setTheme(k) {
    if (!THEMES.includes(k)) return;
    settings.set('theme', k);
    usage.add('theme');
    await Promise.all(OUR_HOSTS.map((h) => setCookie(h, 'theme', k)));
    reloadOurPages();
    rebuildMenus();
  }

  // Sign out: the session cookie of the site lives only in this cookie jar
  // (the site keeps no server-side session for it) — removing it is the same
  // as «Log out» on the site. The windows reload as a guest.
  async function signOut() {
    usage.add('logout');
    const ses = session.defaultSession;
    await Promise.all(OUR_HOSTS.map((h) => ses.cookies.remove(`https://${h}/`, SESSION_COOKIE).catch(() => {})));
    mirrored = '';
    await syncAccount({ force: true });
  }

  // ---------- the account of the cookie jar (account-sync.js) ----------
  // Whatever signs the app in or out — the browser sign-in, a sign-in page in
  // the window, the Telegram popup, the menu, the site's «Log out» and «Log out
  // everywhere» — changes the session cookie. Every page of ours drawn for the
  // previous account is drawn again: the terminal and the section view of each
  // window, shown or hidden; a sign-in page goes where it was taking the person.
  let accountState = null; // the last seen accountStateOf; null — not read yet
  let accountNick = ''; // the nick of the signed-in account for the Account menu ('' — a guest or not read yet)
  let accountChain = Promise.resolve();
  let accountTimer = null;
  const readAccount = () => session.defaultSession.cookies.get({ name: SESSION_COOKIE }).then(accountStateOf, () => null);
  function refreshForAccount(signedIn, changedAt) {
    for (const w of windows) {
      if (w.isDestroyed()) continue;
      for (const [c, role] of [
        [w.webContents, 'terminal'],
        [sections.get(w)?.view.webContents, 'section'],
      ]) {
        if (!c || c.isDestroyed() || freshSince({ ...navAt.get(c.id), loading: c.isLoading() }, changedAt)) continue;
        const cur = offline.get(c.id) || c.getURL();
        const next = pageAfterAccountChange(cur, { signedIn, role, lang: lang(), host: host() });
        if (!next) continue;
        if (next.load || offline.has(c.id)) c.loadURL(next.load || cur).catch(() => {});
        else c.reload();
      }
    }
  }
  // force — the app itself signed in or out: draw again even when the cookie
  // names the same account (a sign-in after the old one stopped working)
  // The session both hosts held after the last mirror (memory only); null — not yet
  let mirrored = null;
  async function mirrorSession() {
    const ses = session.defaultSession;
    const plan = mirrorPlan(await ses.cookies.get({ name: SESSION_COOKIE }), mirrored, host());
    for (const c of plan.copies) {
      if (c.cookie) await ses.cookies.set(c.cookie).catch(() => {});
      else await ses.cookies.remove(`https://${c.host}/`, SESSION_COOKIE).catch(() => {});
    }
    mirrored = plan.value;
  }
  function syncAccount({ force = false, changedAt = Date.now() } = {}) {
    accountChain = accountChain
      .then(async () => {
        // One sign-in for both hosts: a change on one is copied to the other first
        await mirrorSession().catch(() => {});
        const now = await readAccount();
        if (now == null) return;
        const was = accountState;
        accountState = now;
        // The Account menu follows the account (D19): at the first look and at every change
        if (was !== now) readNick(now);
        if (!force && (was === null || was === now)) return;
        refreshForAccount(isSignedIn(now), changedAt);
      })
      .catch(() => {});
    return accountChain;
  }
  // Who is signed in, for the Account menu: the menu is rebuilt at once (signed in or not)
  // and again with the nick when the site answers
  function readNick(state) {
    accountNick = '';
    rebuildMenus();
    if (!isSignedIn(state)) return;
    session.defaultSession
      .fetch(`https://${host()}/api/app/me`, { credentials: 'include', cache: 'no-store', signal: AbortSignal.timeout(15_000) })
      .then((r) => (r.ok ? r.json() : null))
      .then((me) => {
        if (accountState !== state || !me?.nick) return;
        accountNick = String(me.nick).slice(0, 40);
        rebuildMenus();
      })
      .catch(() => {});
  }
  function watchAccount() {
    session.defaultSession.cookies.on('changed', (_e, cookie) => {
      if (!isSessionCookie(cookie)) return;
      // A sign-in sets the cookie, a re-set removes and adds it: one pass after
      // the burst; pages that got their address after its last change are fresh
      const changedAt = Date.now();
      clearTimeout(accountTimer);
      accountTimer = setTimeout(() => {
        accountTimer = null;
        syncAccount({ changedAt });
      }, 300);
    });
    return syncAccount();
  }

  // ---------- sign-in through the system browser (browser-login.js) ----------
  // One flow at a time: a new press starts over (the old loopback closes).
  let loginFlow = null;
  const esc2 = (x) => String(x).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
  const loginPage = (ok) => {
    const l = lang();
    return `<!doctype html><html lang="${l}"><head><meta charset="utf-8"><title>${APP_NAME}</title><style>body{background:#07080d;color:#e8eaf0;font:16px/1.5 system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center}</style></head><body><div><h1>${esc2(t(l, ok ? 'loginDone' : 'loginFailed'))}</h1><p>${esc2(t(l, ok ? 'loginBackText' : 'loginRetryText'))}</p></div></body></html>`;
  };
  // The code is traded where the app reaches the site now: both hosts are one
  // server, a code given on .chat is good on .ru and back (one session for both,
  // account-sync.js). The other host — only when the request did not get through
  // at all: an answer of the site (even a refusal) burns the code.
  async function redeemCode(p, code) {
    const ses = session.defaultSession;
    const send = (h) =>
      ses.fetch(`https://${h}${LOGIN_PATH_API}`, {
        method: 'POST',
        headers: { [HEADER]: headerValue(app.getVersion()), 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, verifier: p.verifier, state: p.state }),
        signal: AbortSignal.timeout(15_000),
      });
    let h = OUR_HOSTS.includes(host()) ? host() : OUR_HOSTS[0];
    let res;
    try {
      res = await send(h);
    } catch {
      h = OUR_HOSTS.find((x) => x !== h);
      res = await send(h);
    }
    const cookie = res.ok ? sessionCookieOf(await res.json(), h) : null;
    if (!cookie) return null;
    await ses.cookies.set(cookie);
    return cookie;
  }
  // Where a sign-in started: the window and its place in it (the section view
  // or the terminal). After the sign-in the person is shown that place again.
  const loginOrigin = (win, contents) => {
    let w = win || ownerOf(contents) || BrowserWindow.getFocusedWindow() || mainWindow();
    if (w && !windows.has(w)) w = mainWindow(); // a provider's popup: its app window is the main one
    return { win: w, view: contents ? isSectionView(contents) : Boolean(w && sections.get(w)?.on) };
  };
  function showOrigin(origin) {
    const w = origin?.win && !origin.win.isDestroyed() && windows.has(origin.win) ? origin.win : null;
    const win = showWindow(w || undefined);
    if (w) {
      if (origin.view) revealSection(w);
      else hideSection(w);
    }
    return win;
  }
  let loginStarting = false;
  async function browserLogin(origin = loginOrigin(null, null)) {
    if (loginStarting) return;
    loginStarting = true;
    usage.add('login');
    loginFlow?.close();
    loginFlow = null;
    // A fresh look at the hosts (the network may have changed since the last
    // check: a VPN switched on); the browser checks for itself (host-pick.js)
    checkHost();
    const p = newPkce();
    const pickKey = newPkce().state;
    let nick = '';
    let port = 0;
    try {
      loginFlow = await listenForCode({
        state: p.state,
        page: loginPage,
        // The sign-in page on both hosts, the app's host first: the browser takes the one that opens
        pick: pickRoute({ key: pickKey, make: () => ({ urls: hostVariants(browserLoginUrl({ host: host(), lang: lang(), state: p.state, challenge: p.challenge, port }), host()), lang: lang() }) }),
        onCode: async (code) => {
          const cookie = await redeemCode(p, code).catch(() => null);
          const ok = Boolean(cookie);
          if (ok) {
            loginFlow = null;
            await syncAccount({ force: true });
            const win = showOrigin(origin);
            if (isMac) app.focus({ steal: true });
            else win?.focus();
            try {
              const me = await (await session.defaultSession.fetch(`${cookie.url}api/app/me`, { credentials: 'include' })).json();
              nick = String(me?.nick || '');
            } catch {}
            if (Notification.isSupported()) new Notification({ title: APP_NAME, body: nick ? t(lang(), 'loginAs', { nick }) : t(lang(), 'loginDone'), icon: iconPath('icon-192.png') }).show();
          }
          return ok;
        },
      });
    } catch {
      return;
    } finally {
      loginStarting = false;
    }
    port = loginFlow.port;
    openLoopback(pickUrl(port, pickKey));
    if (Notification.isSupported()) new Notification({ title: APP_NAME, body: t(lang(), 'loginWaiting'), icon: iconPath('icon-192.png') }).show();
  }

  // 0.1.1 → 0.1.2 on macOS: the cookies were encrypted with the keychain key,
  // the mock keychain cannot read them — the session is lost once. Say so and
  // offer the browser sign-in (one click when the browser is signed in).
  async function reloginNotice() {
    if (!isMac || settings.fresh || settings.get('lastVersion') || !HAD_SESSION) return;
    const has = await session.defaultSession.cookies.get({ name: 'bd_session' }).catch(() => []);
    if (has.length) return;
    const l = lang();
    const r = await dialog.showMessageBox(mainWindow() || undefined, { type: 'info', message: t(l, 'relogin'), detail: t(l, 'reloginText'), buttons: [t(l, 'signInBrowser'), t(l, 'later')], defaultId: 0, cancelId: 1 });
    if (r.response === 0) browserLogin();
  }

  // ---------- own usage statistics (stats.js) ----------
  let pingBusy = false;
  function ping(first = false) {
    if (SELFTEST || !settings.get('stats') || pingBusy) return;
    if (!first && !usage.size()) return;
    const ev = usage.take();
    if (first) ev.launch = 1;
    let id = settings.get('installId');
    if (!id) {
      id = newInstallId();
      settings.set('installId', id);
    }
    pingBusy = true;
    session.defaultSession
      .fetch(`https://${host()}${PING_PATH}`, {
        method: 'POST',
        // Cookies of the app jar go along: the site sees only «signed in or not»
        credentials: 'include',
        headers: { [HEADER]: headerValue(app.getVersion()), 'Content-Type': 'text/plain' },
        body: pingBody({ id, os: process.platform, arch: process.arch, lang: lang(), ev }),
      })
      .catch(() => {})
      .finally(() => {
        pingBusy = false;
      });
  }

  function rebuildMenus() {
    if (tray) tray.setContextMenu(trayMenu());
    Menu.setApplicationMenu(appMenu());
  }

  // manual — the person picked the host in the menu: it stays while it answers
  function switchHost(h, { manual = true } = {}) {
    settings.set('hostManual', manual);
    if (!OUR_HOSTS.includes(h) || h === host()) return;
    settings.set('host', h);
    for (const w of windows) {
      const cur = w.webContents.getURL();
      const u = isOurUrl(cur) ? cur.replace(/^https:\/\/[^/]+/, `https://${h}`) : startUrl({ lang: lang(), host: h });
      w.webContents.loadURL(u).catch(() => {});
      const sc = sections.get(w)?.view.webContents;
      if (sc && isOurUrl(sc.getURL())) sc.loadURL(sc.getURL().replace(/^https:\/\/[^/]+/, `https://${h}`)).catch(() => {});
    }
    rebuildMenus();
    // The same sign-in on the new host (mirrorPlan): before the pages ask it
    syncAccount();
  }

  // ---------- which host answers here (domains.js) ----------
  // .chat first; when it does not answer, the mirror .ru — remembered, with
  // .chat tried again once a day or when .ru fails. The switch reloads the
  // windows on the new host, without a restart.
  let domains = null; // created on first use: settings are read in whenReady
  const domainsOf = () =>
    (domains ||= createDomains({
      store: {
        host: () => settings.get('host'),
        setHost: () => {}, // switchHost writes it (and reloads the windows)
        failedAt: () => settings.get('hostFailedAt'),
        setFailedAt: (t) => settings.set('hostFailedAt', t),
        manual: () => settings.get('hostManual'),
      },
      probe: probeHost,
    }));
  async function probeHost(h) {
    if (!OUR_HOSTS.includes(h)) return false;
    try {
      const res = await session.defaultSession.fetch(`https://${h}${PROBE_PATH}`, {
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'manual',
        signal: AbortSignal.timeout(PROBE_MS),
      });
      // The body is read under the same deadline: a trickle is cut too
      return probeAnswerOk(res.status, await res.text());
    } catch {
      return false;
    }
  }
  function checkHost(gapMs = 0) {
    if (SELFTEST || !settings) return;
    const d = domainsOf();
    if (gapMs && d.recent(gapMs)) return;
    d.check()
      .then((h) => {
        if (h && h !== host()) switchHost(h, { manual: false });
      })
      .catch(() => {});
  }

  function setAutostart(on) {
    settings.set('autostart', on);
    autostart.set(on);
    rebuildMenus();
  }

  function setUnread(n) {
    unread = n;
    if (tray) tray.setToolTip(n ? t(lang(), 'tooltipUnread', { n }) : t(lang(), 'tooltip'));
    try {
      app.setBadgeCount(n);
    } catch {}
  }

  // ---------- the bridge from our pages (preload.cjs) ----------
  const fromOurPage = (e) => {
    const f = e.senderFrame;
    return Boolean(f && f === e.sender.mainFrame && isOurUrl(f.url));
  };
  ipcMain.on('fire:notify', (e, o) => {
    if (!fromOurPage(e) || !o || typeof o.body !== 'string') return;
    if (!notifyGate(o.tag)) return;
    if (!Notification.isSupported()) return;
    const old = o.tag && shown.get(o.tag);
    if (old) old.close();
    const n = new Notification({ title: APP_NAME, body: o.body.slice(0, 500), icon: iconPath('icon-192.png'), silent: false });
    const href = isOurUrl(o.href) ? o.href : null;
    n.on('click', () => {
      const win = showWindow();
      if (href) openInWindow(win, href);
    });
    n.on('close', () => o.tag && shown.get(o.tag) === n && shown.delete(o.tag));
    if (o.tag) {
      shown.set(o.tag, n);
      if (shown.size > 50) shown.delete(shown.keys().next().value);
    }
    n.show();
  });
  ipcMain.on('fire:usage', (e, o) => {
    if (fromOurPage(e)) usage.addAll(o);
  });
  // The narrow rail: asked by the preload at each page start (a synchronous
  // answer — a boolean of the app's own setting), told when its button is pressed
  ipcMain.on('fire:rail-get', (e) => {
    e.returnValue = settings.get('railNarrow') === true;
  });
  ipcMain.on('fire:rail', (e, v) => {
    if (fromOurPage(e) && typeof v === 'boolean') setRailNarrow(v);
  });
  // The update button at the bottom of the rail (update-button.js): its state
  // when a page is parsed, and a real press — the same path as the menu item
  ipcMain.handle('fire:update-get', (e) => (fromOurPage(e) ? buttonState(update) : null));
  ipcMain.on('fire:update-press', (e, kind) => {
    if (!fromOurPage(e)) return;
    if (kind === 'ready' && update.ready) installUpdate();
    else if (kind === 'manual' && update.manual) openExternal(RELEASES_URL);
  });
  // The «Menu» button of the rail: shown only where the menu bar is hidden (asked by the preload at
  // page start), pressed — the app menu under it
  ipcMain.on('fire:menu-get', (e) => {
    e.returnValue = MENU_HIDDEN;
  });
  ipcMain.on('fire:menu', (e, at) => {
    if (!fromOurPage(e) || !MENU_HIDDEN) return;
    const win = ownerOf(e.sender);
    const x = Number(at?.x);
    const y = Number(at?.y);
    popAppMenu(win, Number.isFinite(x) ? x : 8, Number.isFinite(y) ? y : 8);
  });
  ipcMain.on('fire:unread', (e, n) => {
    if (fromOurPage(e) && Number.isInteger(n) && n >= 0) setUnread(n);
  });

  // ---------- updates (GitHub Releases): one button, like Telegram Desktop ----------
  // Windows (NSIS) and Linux (AppImage): electron-updater downloads by itself.
  // macOS without a Developer ID: our own download, check and swap (mac-update.js).
  // When the update is ready — a notification and «Restart and update to X» at
  // the top of the Help menu, the tray menu and (macOS) the app menu. Nothing
  // restarts without the person pressing it; a plain quit puts the downloaded
  // update in place without starting the app (Windows and Linux — electron-updater's
  // autoInstallOnAppQuit, macOS — installOnQuit), so the next start is the new version.
  const update = { ready: null, manual: null, busy: false, reason: null, swap: null, swapping: false, checkedAt: 0, shutdown: false };
  function updateItems() {
    const l = lang();
    if (update.ready) return [{ label: t(l, 'updateTo', { v: update.ready }), click: () => installUpdate() }, { type: 'separator' }];
    if (update.manual) return [{ label: t(l, 'downloadVersion', { v: update.manual }), click: () => openExternal(RELEASES_URL) }, { type: 'separator' }];
    return [];
  }
  // Menus and the rail button of every page follow the state together
  function updateChanged() {
    rebuildMenus();
    toOurPages('fire:update', buttonState(update));
  }
  function announce(key, v, onClick) {
    if (!Notification.isSupported()) return;
    const n = new Notification({ title: APP_NAME, body: t(lang(), key, { v }), icon: iconPath('icon-192.png') });
    n.on('click', onClick);
    n.show();
  }
  function updateReady(v, swap = null) {
    if (update.ready === v) return;
    update.ready = v;
    update.manual = null;
    update.swap = swap;
    updateChanged();
    announce('updateReady', v, () => installUpdate());
  }
  function installUpdate({ relaunch = true } = {}) {
    if (!update.ready) return;
    if (!isMac) {
      quitting = true;
      return autoUpdater.quitAndInstall();
    }
    const sw = update.swap;
    if (!sw) return;
    try {
      const script = path.join(sw.dir, 'swap.sh');
      fs.writeFileSync(script, swapScript({ pid: process.pid, oldApp: sw.bundle, newApp: sw.newApp, target: sw.target || sw.bundle, backup: `${sw.bundle}.old-${Date.now()}`, relaunch }), { mode: 0o700 });
      const child = spawn('/bin/sh', [script], { detached: true, stdio: 'ignore' });
      child.unref();
      update.swapping = true;
      quitting = true;
      if (relaunch) app.quit();
    } catch {
      if (!relaunch) return;
      update.ready = null;
      update.manual = sw.version;
      updateChanged();
      dialog.showMessageBox({ type: 'warning', message: t(lang(), 'updateError') });
    }
  }

  const run = (cmd, args) =>
    new Promise((resolve, reject) => execFile(cmd, args, { maxBuffer: 4 * 1024 * 1024 }, (err, out) => (err ? reject(err) : resolve(String(out)))));
  const writable = (p) => {
    try {
      fs.accessSync(p, fs.constants.W_OK);
      fs.accessSync(path.dirname(p), fs.constants.W_OK);
      return true;
    } catch {
      return false;
    }
  };
  const plistOf = async (appDir) => {
    const plist = path.join(appDir, 'Contents', 'Info.plist');
    return fs.readFileSync(plist).subarray(0, 6).toString() === 'bplist' ? run('/usr/bin/plutil', ['-convert', 'xml1', '-o', '-', plist]) : fs.readFileSync(plist, 'utf8');
  };
  // macOS, renamed in 0.1.3: started from «BotHub FiRe.app» (0.1.2 updated
  // itself in place) — after quitting, the folder gets the app's own name;
  // an old «BotHub FiRe.app» left next to «FiRe Trading.app» goes to the Trash
  function renameAfterQuit() {
    if (!isMac || !app.isPackaged || SELFTEST || update.swapping) return;
    try {
      const exe = app.getPath('exe');
      const bundle = bundleRootOf(exe);
      const plan = renamePlan(exe, { writable: bundle ? writable(bundle) : false, exists: (p) => fs.existsSync(p) });
      if (!plan) return;
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fire-trading-rename-'));
      const script = path.join(dir, 'rename.sh');
      fs.writeFileSync(script, renameScript({ pid: process.pid, ...plan }), { mode: 0o700 });
      spawn('/bin/sh', [script], { detached: true, stdio: 'ignore' }).unref();
    } catch {}
  }
  async function trashLegacyCopy() {
    if (!isMac || !app.isPackaged || SELFTEST) return;
    const old = legacySibling(app.getPath('exe'));
    if (!old || !fs.existsSync(old)) return;
    // The single-instance lock is shared (the same profile folder): the old copy is not running
    if (legacyRemovable(plistInfo(await plistOf(old)), app.getVersion())) await shell.trashItem(old);
  }

  // macOS, a plain quit with a downloaded update: put it in place, do not start
  // the app (not on shutdown — the swap must not be cut in half)
  function installOnQuit() {
    if (isMac && app.isPackaged && !SELFTEST && update.ready && update.swap && !update.swapping && !update.shutdown) installUpdate({ relaunch: false });
  }

  // macOS: feed → zip of this processor → sha512 → unpack → bundle id and version → ready.
  // Requests — net.request through netFetch: session.fetch cannot stop at a
  // redirect, and that broke every check of 0.1.1–0.1.4 (mac-update.js, netFetch)
  async function macUpdate(manual) {
    const l = lang();
    const ses = session.defaultSession;
    const get = netFetch((o) => net.request({ ...o, session: ses, useSessionCookies: false }));
    const feed = parseLatestYml(await (await guardedFetch(get, FEED_URL)).text());
    if (!feed.version || !isNewer(feed.version, app.getVersion())) {
      if (manual) dialog.showMessageBox({ type: 'info', message: t(l, 'upToDate', { v: app.getVersion() }) });
      return;
    }
    if (update.ready === feed.version) return manual && installUpdate();
    const bundle = bundleRootOf(app.getPath('exe'));
    const can = replaceable(bundle, { writable: bundle ? writable(bundle) : false });
    const zip = pickZip(feed, process.arch, { rosetta: Boolean(app.runningUnderARM64Translation) });
    if (!can.ok || !zip) {
      // The old way: tell about the version and lead to the releases page (once per version unless asked)
      if (!manual && update.manual === feed.version) return;
      update.manual = feed.version;
      update.reason = can.ok ? 'no-zip' : can.reason;
      updateChanged();
      if (manual) {
        const r = await dialog.showMessageBox({ type: 'info', message: t(l, 'updateManual', { v: feed.version }), detail: t(l, can.ok ? 'updateError' : 'updateNoWrite'), buttons: [t(l, 'openInBrowser'), t(l, 'ok')], defaultId: 0, cancelId: 1 });
        if (r.response === 0) openExternal(RELEASES_URL);
      } else announce('updateManual', feed.version, () => openExternal(RELEASES_URL));
      return;
    }
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bothub-fire-update-'));
    try {
      const res = await guardedFetch(get, zip.url);
      const file = path.join(dir, zip.file);
      const hash = createHash('sha512');
      const out = fs.createWriteStream(file);
      let size = 0;
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > MAX_ZIP_BYTES) throw new Error('update: too big');
        hash.update(value);
        if (!out.write(value)) await new Promise((r) => out.once('drain', r));
      }
      await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
      if (!hashMatches(hash.digest('base64'), zip.sha512)) throw new Error('update: sha512 mismatch');
      const unpack = path.join(dir, 'app');
      fs.mkdirSync(unpack);
      await run('/usr/bin/ditto', ['-x', '-k', file, unpack]);
      fs.rmSync(file, { force: true });
      const apps = fs.readdirSync(unpack).filter((n) => n.endsWith('.app'));
      if (apps.length !== 1) throw new Error('update: no app in the zip');
      const newApp = path.join(unpack, apps[0]);
      const xml = await plistOf(newApp);
      if (!unpackedOk(plistInfo(xml), { version: feed.version })) throw new Error('update: not our app or not the announced version');
      // The new app takes its own name («FiRe Trading.app»), the old folder goes
      const target = updateTarget(bundle, apps[0], { exists: (p) => fs.existsSync(p) });
      updateReady(feed.version, { dir, bundle, newApp, target, version: feed.version });
    } catch (e) {
      fs.rmSync(dir, { recursive: true, force: true });
      throw e;
    }
  }

  function checkUpdates(manual = false) {
    if (!app.isPackaged || SELFTEST || update.busy) return;
    const l = lang();
    if (update.ready && manual) return installUpdate();
    update.busy = true;
    update.checkedAt = Date.now();
    const done = () => (update.busy = false);
    if (isMac) {
      macUpdate(manual)
        .catch(() => manual && dialog.showMessageBox({ type: 'warning', message: t(l, 'updateError') }))
        .finally(done);
      return;
    }
    autoUpdater.autoDownload = true;
    autoUpdater
      .checkForUpdates()
      .then((r) => {
        if (manual && (!r || !r.isUpdateAvailable)) dialog.showMessageBox({ type: 'info', message: t(l, 'upToDate', { v: app.getVersion() }) });
        if (manual && r?.isUpdateAvailable) dialog.showMessageBox({ type: 'info', message: t(l, 'updateDownloading', { v: r.updateInfo?.version || '' }) });
      })
      .catch(() => manual && dialog.showMessageBox({ type: 'warning', message: t(l, 'updateError') }))
      .finally(done);
  }
  autoUpdater.on('update-downloaded', (info) => updateReady(info.version));
  // Linux AppImage: the new file carries the new name — start at login follows it
  autoUpdater.on('appimage-filename-updated', (file) => {
    if (settings?.get('autostart')) autostart.set(true, file);
  });
  autoUpdater.on('error', () => {});

  // ---------- start ----------
  app.on('second-instance', () => showWindow());
  app.on('activate', () => showWindow());
  app.on('before-quit', () => {
    if (!quitting) ping(false);
    quitting = true;
    const w = mainWindow();
    if (w) saveBounds(w);
    settings.flush();
  });
  app.on('will-quit', () => {
    installOnQuit();
    renameAfterQuit();
  });
  app.on('window-all-closed', () => {
    // windows hide to the tray instead; real closing happens only on quit
    if (quitting || SELFTEST) app.quit();
  });

  app.whenReady().then(() => {
    settings = createSettings(app.getPath('userData'));
    autostart = createAutostart(app);
    if (!settings.get('lang')) settings.set('lang', lang());
    if (settings.get('autostart')) autostart.set(true);

    const ses = session.defaultSession;
    const ua = desktopUserAgent(ses.getUserAgent(), app.getVersion(), [app.getName(), 'bothub-fire', LEGACY_NAME, APP_NAME]);
    ses.setUserAgent(ua);
    app.userAgentFallback = ua;
    ses.setPermissionRequestHandler((wc, permission, cb, details) => cb(decidePermission(permission, details?.requestingUrl || wc?.getURL())));
    ses.setPermissionCheckHandler((wc, permission, origin) => decidePermission(permission, origin || wc?.getURL()));
    ses.setDevicePermissionHandler(() => false);
    ses.setDisplayMediaRequestHandler((_req, cb) => cb({}));
    ses.on('will-download', (e, item, wc) => {
      // Files saved by our pages (exports, chart pictures) go to the downloads folder; nothing else is downloaded
      if (!wc || wc.isDestroyed() || !isOurUrl(wc.getURL())) e.preventDefault();
    });
    if (CHECK) {
      ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (d, cb) => cb({ cancel: ANALYTICS_RE.test(d.url) }));
      ses.webRequest.onBeforeSendHeaders({ urls: OUR_HOSTS.map((h) => `https://${h}/*`) }, (d, cb) => cb({ requestHeaders: { ...d.requestHeaders, [CHECK_HEADER]: '1' } }));
    }
    // The pages are the site's own; hide its "install the app" links inside the app
    app.on('browser-window-created', (_e, w) => {
      w.webContents.on('dom-ready', () => {
        if (isOurUrl(w.webContents.getURL())) w.webContents.insertCSS('.pwa-hide{display:none!important}').catch(() => {});
      });
    });

    Menu.setApplicationMenu(appMenu());
    try {
      const img = nativeImage.createFromPath(iconPath('icon-192.png')).resize({ width: isMac ? 18 : 24, height: isMac ? 18 : 24 });
      tray = new Tray(img);
      tray.setToolTip(t(lang(), 'tooltip'));
      tray.setContextMenu(trayMenu());
      tray.on('click', () => showWindow());
    } catch {
      tray = null;
    }

    const hidden = !SELFTEST && autostart.startedHidden();
    Promise.all([appCookies(), watchAccount()]).then(() => {
      const win = createWindow(startUrl({ lang: lang(), host: host() }), { hidden });
      if (SELFTEST) runSelftest(win);
      else {
        win.webContents.once('did-finish-load', () => {
          reloginNotice()
            .catch(() => {})
            .finally(() => settings.set('lastVersion', app.getVersion()));
        });
        setTimeout(() => trashLegacyCopy().catch(() => {}), 20000);
        setTimeout(() => checkUpdates(false), 15000);
        // Every hour by the wall clock: timers stand still while the Mac sleeps,
        // so a plain interval never came on a laptop closed overnight
        setInterval(() => updateCheckDue(update.checkedAt, Date.now()) && checkUpdates(false), 10 * 60 * 1000);
        powerMonitor.on('resume', () => setTimeout(() => updateCheckDue(update.checkedAt, Date.now()) && checkUpdates(false), 30000));
        if (isMac) powerMonitor.on('shutdown', () => (update.shutdown = true));
        setTimeout(() => ping(true), 5000);
        checkHost();
        app.on('browser-window-focus', () => {
          checkHost(FOCUS_GAP_MS);
          // Back to the app: an update check if the last one was 20 min ago or more
          if (updateCheckDue(update.checkedAt, Date.now(), FOCUS_CHECK_MS)) checkUpdates(false);
          // Back from «Open in the browser»: the page that sent the person there shows what changed
          // (a linked service, a connected Alor)
          const back = browserReturn;
          browserReturn = null;
          if (!back || Date.now() - back.at > BROWSER_RETURN_MS) return;
          for (const w of windows) {
            for (const c of [w.webContents, sections.get(w)?.view.webContents]) if (c && !c.isDestroyed() && c.id === back.id && isOurUrl(c.getURL())) c.reload();
          }
        });
        setInterval(() => ping(false), PING_EVERY_MS);
      }
    });
  });

  // FIRE_DESKTOP_SELFTEST=<file.json>: open the terminal, write what loaded
  // (address, title, the terminal root, the bridge) and a screenshot, quit.
  function runSelftest(win) {
    const out = SELFTEST;
    const finish = (res) => {
      try {
        fs.writeFileSync(out, JSON.stringify(res, null, 2));
      } catch {}
      quitting = true;
      app.exit(res.ok ? 0 : 1);
    };
    const fail = setTimeout(() => finish({ ok: false, error: 'timeout', url: win.webContents.getURL() }), 90000);
    win.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        try {
          const page = await win.webContents.executeJavaScript(
            `({ url: location.href, title: document.title, terminal: Boolean(document.getElementById('trading')), appMode: document.documentElement.dataset.app || null, siteHeader: Boolean(document.querySelector('.site-head, .cb, h1')), externalScripts: [...document.scripts].map((s) => s.src).filter((u) => u && !u.startsWith(location.origin)), bridge: typeof window.fireDesktop, bridgeKeys: window.fireDesktop ? Object.keys(window.fireDesktop) : [], nodeRequire: typeof window.require, pwaMode: window.FirePwa?.mode?.() ?? null, ua: navigator.userAgent })`,
          );
          const img = await win.webContents.capturePage();
          fs.writeFileSync(out.replace(/\.json$/, '') + '.png', img.toPNG());
          // The News section over the terminal (reported, not required: an older site has no such page)
          let sectionsCheck = null;
          try {
            showSection(win, sectionUrl('news', page.url, { lang: lang(), host: host() }));
            const vc = sections.get(win).view.webContents;
            await new Promise((r) => {
              vc.once('did-finish-load', r);
              setTimeout(r, 20000);
            });
            sectionsCheck = await vc.executeJavaScript(`({ url: location.href, feed: Boolean(document.querySelector('.app-feed')), rail: Boolean(document.querySelector('.app-rail')), siteHeader: Boolean(document.querySelector('.site-head, .cb')) })`);
            fs.writeFileSync(out.replace(/\.json$/, '') + '-news.png', (await vc.capturePage()).toPNG());
          } catch (err) {
            sectionsCheck = { error: String(err?.message || err) };
          }
          clearTimeout(fail);
          // The profile folder of 0.1.2 («BotHub FiRe»), the cookies with it (profile.js)
          const profile = { name: app.getName(), userData: app.getPath('userData'), sessionData: app.getPath('sessionData') };
          const profileOk = path.basename(profile.userData) === LEGACY_NAME && profile.sessionData === profile.userData;
          finish({ ok: profileOk && page.terminal && page.appMode === 'desktop' && !page.siteHeader && !page.externalScripts.length && page.bridge === 'object' && page.nodeRequire === 'undefined', ...page, profile, sections: sectionsCheck });
        } catch (err) {
          clearTimeout(fail);
          finish({ ok: false, error: String(err?.message || err) });
        }
      }, 8000);
    });
  }
}
