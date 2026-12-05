// Start at login (off by default; the tray menu turns it on). macOS and Windows —
// the system login items; Linux — a .desktop file in ~/.config/autostart (XDG).
// The app then starts with --hidden: straight to the tray, alerts keep coming.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const HIDDEN_ARG = '--hidden';

/** Text of the XDG autostart entry. exec — the AppImage path or the installed binary. */
export function linuxDesktopEntry(exec) {
  const q = `"${String(exec).replace(/(["\\`$])/g, '\\$1')}"`;
  return ['[Desktop Entry]', 'Type=Application', 'Name=BotHub FiRe', `Exec=${q} ${HIDDEN_ARG}`, 'Icon=bothub-fire', 'X-GNOME-Autostart-enabled=true', 'NoDisplay=false', ''].join('\n');
}

export function createAutostart(app) {
  const linuxFile = path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'autostart', 'bothub-fire.desktop');
  const exec = () => process.env.APPIMAGE || process.execPath;
  return {
    set(on) {
      if (process.platform === 'linux') {
        try {
          if (on) {
            fs.mkdirSync(path.dirname(linuxFile), { recursive: true });
            fs.writeFileSync(linuxFile, linuxDesktopEntry(exec()));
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
