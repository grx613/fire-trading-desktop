// BotHub FiRe for the desktop: a window onto the site (FiRe Trading terminal),
// tray, alerts as system notifications while the window is closed, start at
// login, several chart windows, shortcuts, auto-update.
//
// The app holds no copy of the site: every page comes from fire.bothub.chat
// (or the fire.bothub.ru mirror). What may open in the window, what goes to the
// system browser and which permissions a page gets is decided by the pure rules
// in nav-rules.js (tested without Electron).
import { app, BrowserWindow, Menu, Notification, Tray, clipboard, dialog, ipcMain, nativeImage, screen, session, shell } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import updaterPkg from 'electron-updater';
import {
  OUR_HOSTS,
  accelerator,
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
  sectionUrl,
  shortcutFor,
  startUrl,
  SHORTCUTS,
} from './nav-rules.js';
import { t } from './i18n.js';
import { createSettings } from './settings.js';
import { createAutostart } from './autostart.js';
import { ANALYTICS_RE, CHECK_HEADER } from './self-check.js';

const { autoUpdater } = updaterPkg;
const here = path.dirname(fileURLToPath(import.meta.url));
const ASSETS = path.join(here, '..', 'assets');
const PRELOAD = path.join(here, 'preload.cjs');
const RELEASES_URL = 'https://github.com/grx613/fire-trading-desktop/releases/latest';
const AUTH_FLOW_MS = 10 * 60 * 1000;
const isMac = process.platform === 'darwin';

const SELFTEST = process.env.FIRE_DESKTOP_SELFTEST || '';
const CHECK = process.env.FIRE_DESKTOP_CHECK === '1' || Boolean(SELFTEST);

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
  const notifyGate = createNotifyGate();
  const shown = new Map(); // tag → Notification (kept so the click handler is not collected)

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
    if (canOpenExternal(url)) shell.openExternal(url).catch(() => {});
  };

  const googleDialog = async (win, fromUrl) => {
    const r = await dialog.showMessageBox(win || undefined, {
      type: 'info',
      title: t(lang(), 'googleTitle'),
      message: t(lang(), 'googleTitle'),
      detail: t(lang(), 'googleText'),
      buttons: [t(lang(), 'openInBrowser'), t(lang(), 'ok')],
      defaultId: 1,
      cancelId: 1,
    });
    if (r.response === 0) openExternal(isOurUrl(fromUrl) ? fromUrl : startUrl({ lang: lang(), host: host() }));
  };

  const onNavigate = (contents, e, to, kind) => {
    if (e.isMainFrame === false) return; // frames inside our pages (sign-in widgets) live by the page's own rules
    if (offline.has(contents.id) && kind === 'navigate') offline.delete(contents.id);
    const from = kind === 'redirect' ? navCur.get(contents.id) || contents.getURL() : contents.getURL();
    const d = decideNavigation({ from, to, authFlow: inAuth(contents.id) });
    if (d.action === 'allow') {
      setAuth(contents.id, d.authFlow);
      navCur.set(contents.id, to);
      return;
    }
    e.preventDefault();
    if (d.action === 'external') openExternal(to);
    else if (d.action === 'google') googleDialog(BrowserWindow.fromWebContents(contents), from);
  };

  // Safety net: whatever way a window got to a page (history, a missed event),
  // a non-site page is allowed only during a sign-in; otherwise back to the site.
  const guardLoaded = (contents, url) => {
    const kind = classifyUrl(url);
    if (kind === 'ours') {
      setAuth(contents.id, false);
      const l = langFromUrl(url);
      if (l && l !== settings.get('lang')) {
        settings.set('lang', l);
        rebuildMenus();
      }
      return;
    }
    if (offline.has(contents.id) && url.startsWith('data:text/html')) return;
    if (kind === 'auth' && inAuth(contents.id)) return;
    if (url === 'about:blank') return;
    contents.loadURL(startUrl({ lang: lang(), host: host() })).catch(() => {});
  };

  app.on('web-contents-created', (_e, contents) => {
    contents.on('will-navigate', (e, url) => onNavigate(contents, e, e.url || url, 'navigate'));
    contents.on('will-redirect', (e, url) => onNavigate(contents, e, e.url || url, 'redirect'));
    contents.on('did-navigate', (_e, url) => guardLoaded(contents, url));
    contents.on('will-attach-webview', (e) => e.preventDefault());
    contents.on('destroyed', () => {
      authFlow.delete(contents.id);
      navCur.delete(contents.id);
      offline.delete(contents.id);
    });
    contents.setWindowOpenHandler(({ url }) => {
      const d = decideWindowOpen({ opener: contents.getURL(), to: url, authFlow: inAuth(contents.id) });
      if (d === 'window') {
        createWindow(url);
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
      else if (d === 'google') googleDialog(BrowserWindow.fromWebContents(contents), contents.getURL());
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
    const saved = first ? settings.get('bounds') : null;
    const area = screen.getPrimaryDisplay().workAreaSize;
    const bounds = saved && screen.getDisplayMatching(saved) ? saved : { width: Math.min(1440, area.width), height: Math.min(900, area.height) };
    const win = new BrowserWindow({
      ...(saved ? { x: bounds.x, y: bounds.y } : {}),
      width: bounds.width,
      height: bounds.height,
      minWidth: 400,
      minHeight: 300,
      show: false,
      backgroundColor: '#07080d',
      title: 'BotHub FiRe',
      icon: isMac ? undefined : iconPath('icon-512.png'),
      autoHideMenuBar: true,
      webPreferences: webPrefs(),
    });
    if (!isMac) win.setMenu(null);
    windows.add(win);
    const contents = win.webContents;
    if (saved?.maximized) win.maximize();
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
    });
    contents.on('page-title-updated', (e) => {
      e.preventDefault();
      win.setTitle(`${contents.getTitle() || 'BotHub FiRe'}`);
    });

    win.on('close', (e) => {
      if (win === mainWindow()) saveBounds(win);
      if (quitting || SELFTEST) return;
      // The last window goes to the tray instead of closing: alerts keep coming
      if (windows.size === 1) {
        e.preventDefault();
        win.hide();
        if (!settings.get('trayHintShown')) {
          settings.set('trayHintShown', true);
          if (Notification.isSupported()) new Notification({ title: 'BotHub FiRe', body: t(lang(), 'inTray'), icon: iconPath('icon-192.png') }).show();
        }
      }
    });
    win.on('closed', () => windows.delete(win));

    if (CHECK) contents.setAudioMuted(true);
    contents.loadURL(isOurUrl(url) ? url : startUrl({ lang: lang(), host: host() })).catch(() => {});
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
    const html = `<!doctype html><html lang="${l}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>BotHub FiRe</title><style>body{background:#07080d;color:#e8eaf0;font:16px/1.5 system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center}a{color:#ff7a3d}</style></head><body><div><h1>${esc(t(l, 'offlineTitle'))}</h1><p>${esc(t(l, 'offlineText'))}</p><p><a href="${esc(url)}">${esc(t(l, 'retry'))}</a></p></div></body></html>`;
    contents.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`).catch(() => {});
    setTimeout(() => {
      if (!contents.isDestroyed() && offline.get(contents.id) === url) contents.loadURL(url).catch(() => {});
    }, 30000);
  }

  // ---------- actions (shortcuts, menus) ----------
  function runAction(action, win = BrowserWindow.getFocusedWindow() || mainWindow()) {
    const c = win?.webContents;
    const cur = c?.getURL() || '';
    const fallback = { lang: lang(), host: host() };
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
      case 'open-trading':
      case 'open-alerts':
      case 'open-news':
      case 'open-portfolio':
        return c?.loadURL(sectionUrl(action.slice(5), cur, fallback)).catch(() => {});
      case 'copy-link':
        if (isOurUrl(cur)) clipboard.writeText(cur);
        return;
      default:
    }
  }

  function contextMenu(win, p) {
    const l = lang();
    const items = [];
    if (p.linkURL && /^https:/.test(p.linkURL)) {
      if (isOurUrl(p.linkURL)) items.push({ label: t(l, 'openLinkNewWindow'), click: () => createWindow(p.linkURL) });
      else items.push({ label: t(l, 'openInBrowser'), click: () => openExternal(p.linkURL) });
      items.push({ label: t(l, 'copyLink'), click: () => clipboard.writeText(p.linkURL) }, { type: 'separator' });
    }
    if (p.isEditable) items.push({ label: t(l, 'cut'), role: 'cut' }, { label: t(l, 'copy'), role: 'copy' }, { label: t(l, 'paste'), role: 'paste' }, { label: t(l, 'selectAll'), role: 'selectAll' });
    else if (p.selectionText) items.push({ label: t(l, 'copy'), role: 'copy' });
    if (!items.length) {
      const h = win.webContents.navigationHistory;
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
      { label: t(l, 'checkUpdates'), click: () => checkUpdates(true) },
      { label: t(l, 'version', { v: app.getVersion() }), enabled: false },
      { type: 'separator' },
      { label: t(l, 'quit'), click: () => runAction('quit') },
    ]);
  }

  function appMenu() {
    if (!isMac) return null;
    const l = lang();
    const item = (action, label) => {
      const s = SHORTCUTS.find((x) => x.action === action);
      return { label, accelerator: s ? accelerator(s) : undefined, click: () => runAction(action) };
    };
    return Menu.buildFromTemplate([
      {
        label: 'BotHub FiRe',
        submenu: [
          { role: 'about' },
          { label: t(l, 'checkUpdates'), click: () => checkUpdates(true) },
          { type: 'separator' },
          { role: 'hide' },
          { role: 'hideOthers' },
          { role: 'unhide' },
          { type: 'separator' },
          item('quit', t(l, 'quit')),
        ],
      },
      { role: 'editMenu' },
      {
        label: 'FiRe',
        submenu: [
          item('new-window', t(l, 'newWindow')),
          item('open-trading', 'FiRe Trading'),
          item('open-alerts', t(l, 'alerts')),
          item('open-news', 'FiRe News'),
          item('open-portfolio', t(l, 'portfolio')),
          { type: 'separator' },
          item('reload', t(l, 'reload')),
          item('back', t(l, 'back')),
          item('forward', t(l, 'forward')),
          item('copy-link', t(l, 'copyLink')),
          { type: 'separator' },
          item('zoom-in', t(l, 'zoomIn')),
          item('zoom-out', t(l, 'zoomOut')),
          item('zoom-reset', t(l, 'zoomReset')),
          { role: 'togglefullscreen' },
        ],
      },
      { role: 'windowMenu' },
    ]);
  }

  function rebuildMenus() {
    if (tray) tray.setContextMenu(trayMenu());
    if (isMac) Menu.setApplicationMenu(appMenu());
  }

  function switchHost(h) {
    if (!OUR_HOSTS.includes(h) || h === host()) return;
    settings.set('host', h);
    for (const w of windows) {
      const cur = w.webContents.getURL();
      const u = isOurUrl(cur) ? cur.replace(/^https:\/\/[^/]+/, `https://${h}`) : startUrl({ lang: lang(), host: h });
      w.webContents.loadURL(u).catch(() => {});
    }
    rebuildMenus();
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
    const n = new Notification({ title: 'BotHub FiRe', body: o.body.slice(0, 500), icon: iconPath('icon-192.png'), silent: false });
    const href = isOurUrl(o.href) ? o.href : null;
    n.on('click', () => {
      const win = showWindow();
      if (href) win.webContents.loadURL(href).catch(() => {});
    });
    n.on('close', () => o.tag && shown.get(o.tag) === n && shown.delete(o.tag));
    if (o.tag) {
      shown.set(o.tag, n);
      if (shown.size > 50) shown.delete(shown.keys().next().value);
    }
    n.show();
  });
  ipcMain.on('fire:unread', (e, n) => {
    if (fromOurPage(e) && Number.isInteger(n) && n >= 0) setUnread(n);
  });

  // ---------- updates (GitHub Releases) ----------
  let updatePrompted = false;
  function checkUpdates(manual = false) {
    if (!app.isPackaged || SELFTEST) return;
    const l = lang();
    // macOS without a Developer ID signature cannot install updates by itself
    // (Squirrel.Mac checks the signature): only tell about the new version.
    autoUpdater.autoDownload = !isMac;
    autoUpdater
      .checkForUpdates()
      .then((r) => {
        const v = r?.updateInfo?.version;
        if (manual && (!r || !r.isUpdateAvailable)) dialog.showMessageBox({ type: 'info', message: t(l, 'upToDate', { v: app.getVersion() }) });
        if (isMac && r?.isUpdateAvailable && v && !updatePrompted) {
          updatePrompted = true;
          const n = new Notification({ title: 'BotHub FiRe', body: t(l, 'updateManual', { v }) });
          n.on('click', () => openExternal(RELEASES_URL));
          n.show();
        }
      })
      .catch(() => manual && dialog.showMessageBox({ type: 'warning', message: t(l, 'updateError') }));
  }
  autoUpdater.on('update-downloaded', (info) => {
    const n = new Notification({ title: 'BotHub FiRe', body: t(lang(), 'updateReady', { v: info.version }) });
    n.on('click', () => {
      quitting = true;
      autoUpdater.quitAndInstall();
    });
    n.show();
  });
  autoUpdater.on('error', () => {});

  // ---------- start ----------
  app.on('second-instance', () => showWindow());
  app.on('activate', () => showWindow());
  app.on('before-quit', () => {
    quitting = true;
    const w = mainWindow();
    if (w) saveBounds(w);
    settings.flush();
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
    const ua = desktopUserAgent(ses.getUserAgent(), app.getVersion(), [app.getName(), 'bothub-fire', 'BotHub FiRe']);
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

    if (isMac) Menu.setApplicationMenu(appMenu());
    else Menu.setApplicationMenu(null);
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
    const win = createWindow(startUrl({ lang: lang(), host: host() }), { hidden });
    if (SELFTEST) runSelftest(win);
    else {
      setTimeout(() => checkUpdates(false), 15000);
      setInterval(() => checkUpdates(false), 6 * 3600 * 1000);
    }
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
            `({ url: location.href, title: document.title, terminal: Boolean(document.getElementById('trading')), bridge: typeof window.fireDesktop, bridgeKeys: window.fireDesktop ? Object.keys(window.fireDesktop) : [], nodeRequire: typeof window.require, pwaMode: window.FirePwa?.mode?.() ?? null, ua: navigator.userAgent })`,
          );
          const img = await win.webContents.capturePage();
          fs.writeFileSync(out.replace(/\.json$/, '') + '.png', img.toPNG());
          clearTimeout(fail);
          finish({ ok: page.terminal && page.bridge === 'object' && page.nodeRequire === 'undefined', ...page });
        } catch (err) {
          clearTimeout(fail);
          finish({ ok: false, error: String(err?.message || err) });
        }
      }, 8000);
    });
  }
}
