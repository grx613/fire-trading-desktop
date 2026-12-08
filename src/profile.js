// The app is called «FiRe Trading» since 0.1.3 (productName); up to 0.1.2 it
// was «BotHub FiRe». Electron derives from the name things that must not move
// with it, or the people who installed an older version lose their sign-in,
// settings and window layout:
//   • the profile folder (userData: cookies, settings.json, Local State with the
//     Windows cookie key) — fixed at «<appData>/BotHub FiRe» on every system,
//     for new installs too, so there is one rule and nothing to migrate;
//   • on Linux, the keyring entry that encrypts the cookies («<name> Safe
//     Storage», libsecret/KWallet) and the window class (WM_CLASS, matched by
//     StartupWMClass of the .desktop file) — the internal name stays «BotHub FiRe»
//     there; the name people see comes from the .desktop file («FiRe Trading»).
// macOS (mock keychain, a fixed key) and Windows (the key in Local State) do not
// tie the cookies to the name. README, «Имя приложения: FiRe Trading».
import path from 'node:path';

export const APP_NAME = 'FiRe Trading';
export const LEGACY_NAME = 'BotHub FiRe';

/** The profile folder inside appData — the same name as up to 0.1.2. */
export const profileDir = (appData) => path.join(String(appData), LEGACY_NAME);

/** The internal Electron name on this system: null — keep productName. */
export const internalName = (platform) => (platform === 'linux' ? LEGACY_NAME : null);
