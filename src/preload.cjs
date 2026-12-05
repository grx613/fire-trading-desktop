// Preload of the app windows (sandboxed, contextIsolation on). Gives the pages
// of our site exactly two calls: show a system notification for a triggered
// alert and report the unread count for the tray. Nothing else from Node or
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
  });
}
