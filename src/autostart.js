// Start at login (off by default; the tray menu turns it on). macOS and Windows —
// the system login items; Linux — a .desktop file in ~/.config/autostart (XDG).
// The app then starts with --hidden: straight to the tray, alerts keep coming.
// Linux: the entry points at a path that survives updates — the AppImage file
// (a new one after an update: «appimage-filename-updated»), or the
// /usr/bin/bothub-fire link of the .deb/.rpm (the folder under /opt carries the
// product name and moved from «BotHub FiRe» to «FiRe Trading» in 0.1.3).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const HIDDEN_ARG = '--hidden';
export const LINUX_BIN = '/usr/bin/bothub-fire';

/**
 * What the Linux autostart entry starts: the AppImage; else the package's
 * /usr/bin link when it leads to this very binary; else the binary itself.
 */
export function linuxExec({ appImage, execPath, realpath = (p) => fs.realpathSync(p) } = {}) {
  if (appImage) return appImage;
  try {
    if (realpath(LINUX_BIN) === realpath(execPath)) return LINUX_BIN;
  } catch {}
  return execPath;
}

/** Text of the XDG autostart entry. exec — the AppImage path or the installed binary. */
export function linuxDesktopEntry(exec) {
  const q = `"${String(exec).replace(/(["\\`$])/g, '\\$1')}"`;
  return ['[Desktop Entry]', 'Type=Application', 'Name=FiRe Trading', `Exec=${q} ${HIDDEN_ARG}`, 'Icon=bothub-fire', 'X-GNOME-Autostart-enabled=true', 'NoDisplay=false', ''].join('\n');
}

export function createAutostart(app) {
  const linuxFile = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'autostart', 'bothub-fire.desktop');
  const exec = () => linuxExec({ appImage: process.env.APPIMAGE, execPath: process.execPath });
  return {
    /** file — Linux: the new AppImage after an update (instead of the running one). */
    set(on, file = null) {
      if (process.platform === 'linux') {
        try {
          if (on) {
            fs.mkdirSync(path.dirname(linuxFile), { recursive: true });
            fs.writeFileSync(linuxFile, linuxDesktopEntry(file || exec()));
          } else fs.rmSync(linuxFile, { force: true });
        } catch {}
        return;
      }
      app.setLoginItemSettings({ openAtLogin: Boolean(on), args: [HIDDEN_ARG] });
    },
    /** Started by the system at login (then the window stays in the tray). */
    startedHidden(argv = process.argv) {
      if (argv.includes(HIDDEN_ARG)) return true;
      if (process.platform === 'darwin') {
        try {
          return app.getLoginItemSettings().wasOpenedAtLogin === true;
        } catch {
          return false;
        }
      }
      return false;
    },
  };
}
