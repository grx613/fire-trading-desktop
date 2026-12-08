// Preload of the app windows (sandboxed, contextIsolation on). Gives the pages
// of our site exactly three calls: show a system notification for a triggered
// alert, report the unread count for the tray and hand over counts of actions
// for the app's own usage statistics (numbers only). Nothing else from Node or
// Electron reaches the page. On any other page (a sign-in provider) nothing is
// exposed — the main process checks the sender address again on its side.
const { contextBridge, ipcRenderer } = require('electron');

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
