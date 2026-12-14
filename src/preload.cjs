// Preload of the app windows (sandboxed, contextIsolation on). Gives the pages
// of our site exactly three calls: show a system notification for a triggered
// alert, report the unread count for the tray and hand over counts of actions
// for the app's own usage statistics (numbers only). Nothing else from Node or
// Electron reaches the page. On any other page (a sign-in provider) nothing is
// exposed — the main process checks the sender address again on its side.
// Besides, it fills the rail's update button (below) without giving the page a call.
//
// The narrow section rail (README, «Узкая полоса разделов»): the rail is the
// site's markup; the preload puts `fd-rail` (the toggle at its bottom is shown)
// and `app-rail-narrow` (icons only) on <html> before the page draws, flips
// them on a click of [data-app-rail-toggle] and on the main process's
// `fire:rail`, and tells the main process the choice — it keeps it and passes
// it to every other page. The page's own scripts get nothing new.
const { contextBridge, ipcRenderer, webFrame } = require('electron');

const OUR_HOSTS = ['fire.bothub.chat', 'fire.bothub.ru'];
const ours = location.protocol === 'https:' && OUR_HOSTS.includes(location.hostname) && !location.port;

if (ours) {
  const arg = (process.argv || []).find((a) => a.startsWith('--fire-desktop-version='));
  const version = arg ? arg.slice('--fire-desktop-version='.length) : '';
  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  contextBridge.exposeInMainWorld('fireDesktop', {
    version,
    notify(o) {
      if (!o || typeof o !== 'object') return;
      ipcRenderer.send('fire:notify', { body: str(o.body, 500), tag: str(o.tag, 200), href: str(o.href, 2000), again: o.again === true });
    },
    unread(n) {
      ipcRenderer.send('fire:unread', Number.isFinite(n) ? Math.max(0, Math.min(9999, Math.floor(n))) : 0);
    },
    usage(o) {
      if (!o || typeof o !== 'object') return;
      const out = {};
      for (const k of Object.keys(o).slice(0, 20)) if (/^[a-z]{1,20}$/.test(k) && Number.isInteger(o[k]) && o[k] > 0) out[k] = Math.min(500, o[k]);
      ipcRenderer.send('fire:usage', out);
    },
  });
}

if (ours) {
  let narrow = false;
  try {
    narrow = ipcRenderer.sendSync('fire:rail-get') === true;
  } catch {}
  const apply = () => {
    const h = document.documentElement;
    if (!h) return false;
    h.classList.add('fd-rail');
    h.classList.toggle('app-rail-narrow', narrow);
    return true;
  };
  // At document start there is no <html> yet: put the classes on it as soon as
  // the parser inserts it (a microtask — before any script and paint of the page)
  if (!apply()) {
    const mo = new MutationObserver(() => apply() && mo.disconnect());
    mo.observe(document, { childList: true });
  }
  // After a flip the page's own overlays placed by the window size (the tour
  // bubble, the toolbar fit) are placed again: the terminal got narrower or wider
  const flip = (v) => {
    if (narrow === v) return;
    narrow = v;
    if (apply() && typeof requestAnimationFrame === 'function') requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  };
  ipcRenderer.on('fire:rail', (_e, v) => flip(v === true));
  document.addEventListener(
    'click',
    (e) => {
      const b = e.target && e.target.closest ? e.target.closest('[data-app-rail-toggle]') : null;
      if (!b) return;
      e.preventDefault();
      flip(!narrow);
      ipcRenderer.send('fire:rail', narrow);
    },
    true,
  );
}

// The «Update to X» button at the bottom of the rail, like Telegram Desktop
// (README, «Обновления — одной кнопкой» → «Кнопка на полосе разделов»). The
// site draws an empty hidden slot [data-app-update]; the preload fills it from
// the main process's state (asked once the page is parsed, then `fire:update`
// on every change), shows it, and on a real press (not a script's .click())
// asks the main process to restart into the update or open the releases page.
// The page's own scripts get nothing new: no call, no event, only the button.
if (ours) {
  const LANGS = ['ru', 'en', 'es', 'fr'];
  const VERSION_RE = /^\d{1,4}\.\d{1,4}\.\d{1,6}(?:-[0-9A-Za-z.-]{1,20})?$/;
  const norm = (o) => {
    if (!o || typeof o !== 'object' || (o.kind !== 'ready' && o.kind !== 'manual')) return null;
    if (typeof o.v !== 'string' || !VERSION_RE.test(o.v)) return null;
    const labels = {};
    for (const l of LANGS) {
      const x = o.labels && o.labels[l];
      if (!x || typeof x.short !== 'string' || typeof x.title !== 'string') return null;
      labels[l] = { short: x.short.slice(0, 40), title: x.title.slice(0, 120) };
    }
    return { kind: o.kind, v: o.v, labels };
  };
  let state = null;
  const paint = () => {
    const b = document.querySelector && document.querySelector('[data-app-update]');
    if (!b) return;
    if (!state) {
      b.hidden = true;
      return;
    }
    const l = String((document.documentElement && document.documentElement.lang) || '').toLowerCase().slice(0, 2);
    const s = state.labels[LANGS.includes(l) ? l : 'en'];
    const t = b.querySelector('.app-rail-upd-t');
    const v = b.querySelector('.app-rail-upd-v');
    if (t) t.textContent = s.short;
    if (v) v.textContent = state.v;
    b.title = s.title;
    b.setAttribute('aria-label', s.title);
    b.dataset.kind = state.kind;
    b.hidden = false;
  };
  const set = (o) => {
    state = norm(o);
    paint();
  };
  ipcRenderer.on('fire:update', (_e, o) => set(o));
  const ask = () => {
    paint();
    ipcRenderer
      .invoke('fire:update-get')
      .then(set)
      .catch(() => {});
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ask);
  else ask();
  // A section switched without a reload may bring the rail anew — fill it again
  document.addEventListener('soft-nav', paint);
  document.addEventListener(
    'click',
    (e) => {
      const b = e.target && e.target.closest ? e.target.closest('[data-app-update]') : null;
      if (!b) return;
      e.preventDefault();
      if (!e.isTrusted || !state) return;
      ipcRenderer.send('fire:update-press', state.kind);
    },
    true,
  );
}

// The «Menu» button of the rail (full audit 12.12.2026, V8): where the app hides the system menu
// bar (Linux: GTK draws it light over the dark app), the site's hidden slot [data-app-menu] is
// shown and a real press opens the app menu under it. Elsewhere the slot stays hidden.
if (ours) {
  let on = false;
  try {
    on = ipcRenderer.sendSync('fire:menu-get') === true;
  } catch {}
  if (on) {
    const paint = () => {
      const b = document.querySelector && document.querySelector('[data-app-menu]');
      if (b) b.hidden = false;
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', paint);
    else paint();
    document.addEventListener('soft-nav', paint);
    document.addEventListener(
      'click',
      (e) => {
        const b = e.target && e.target.closest ? e.target.closest('[data-app-menu]') : null;
        if (!b) return;
        e.preventDefault();
        if (!e.isTrusted) return;
        const r = b.getBoundingClientRect();
        // CSS pixels of the page → points of the window (the page may be zoomed: View → Zoom)
        let z = 1;
        try {
          z = webFrame.getZoomFactor() || 1;
        } catch {}
        ipcRenderer.send('fire:menu', { x: Math.round(r.right * z), y: Math.round(r.top * z) });
      },
      true,
    );
  }
}
