// Self-update on macOS without an Apple Developer ID — one button, like
// Telegram Desktop. Squirrel.Mac (electron-updater on macOS) refuses an app
// without a Developer ID signature, so the app does it itself:
//
//   1. reads latest-mac.yml of the latest GitHub release of this repository
//      (the update feed electron-builder writes next to the files);
//   2. picks the .zip of its own processor (arm64 or x64), downloads it — only
//      from github.com/<this repository>/releases and the GitHub asset hosts it
//      redirects to, every hop checked (guardedFetch over net.request — netFetch;
//      session.fetch cannot stop at a redirect) — and checks its sha512 from the feed;
//   3. unpacks it with `ditto -x -k` into a temporary folder and checks that the
//      .app inside is ours (bundle id) and of the announced version;
//   4. on «Restart and update» (or on a plain quit, without starting it again —
//      like the Windows and Linux builds) a small script, started after the app quits,
//      swaps the current .app for the new one (the old one is kept until the new
//      one is in place, and put back on failure) and starts it. The new one
//      lands under its own name: «FiRe Trading.app» since 0.1.3, so an old
//      «BotHub FiRe.app» is replaced, not kept next to it.
// The app renamed in 0.1.3 («BotHub FiRe» → «FiRe Trading»). 0.1.2 updates
// itself in place, so 0.1.3 first lives at «…/BotHub FiRe.app»; after it quits
// a small script gives the folder the app's own name (renamePlan, renameScript).
// An old copy left next to the new app (the new one dragged from the disk image
// beside it) goes to the Trash (legacySibling, legacyRemovable).
// No write access to the folder of the app, or the app runs from the disk image
// (/Volumes/…) or from App Translocation (a quarantined app started from
// Downloads) — an honest message and the old way: download from the releases page.
//
// Pure functions here (tested by test/mac-update.test.mjs without Electron or
// macOS); downloading, unpacking and the swap are in main.js / doUpdate below
// with the system calls passed in.
import { createHash } from 'node:crypto';
import { Readable } from 'node:stream';

export const OWNER = 'grx613';
export const REPO = 'fire-trading-desktop';
export const BUNDLE_ID = 'chat.bothub.fire';
export const FEED_URL = `https://github.com/${OWNER}/${REPO}/releases/latest/download/latest-mac.yml`;
export const RELEASES_URL = `https://github.com/${OWNER}/${REPO}/releases/latest`;
// Hosts GitHub serves release files from after the redirect
export const ASSET_HOSTS = ['objects.githubusercontent.com', 'release-assets.githubusercontent.com'];
export const MAX_REDIRECTS = 5;
export const MAX_ZIP_BYTES = 400 * 1024 * 1024;
// The name of the .app up to 0.1.2
export const LEGACY_BUNDLE = 'BotHub FiRe.app';

const parse = (u) => {
  try {
    return new URL(String(u || ''));
  } catch {
    return null;
  }
};

/**
 * May the updater fetch this address. The first request — only a release of
 * this repository on github.com; a redirect — the same, or a GitHub asset host.
 */
export function isAllowedUpdateUrl(u, { redirect = false } = {}) {
  const url = parse(u);
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port) return false;
  if (url.hostname === 'github.com') return url.pathname.startsWith(`/${OWNER}/${REPO}/releases/`);
  return redirect && ASSET_HOSTS.includes(url.hostname);
}

/** The address of a file of a release (name from the feed — a bare file name only). */
export function releaseAssetUrl(version, file) {
  if (!/^\d+\.\d+\.\d+$/.test(String(version)) || !/^[\w.-]+$/.test(String(file)) || String(file).startsWith('.')) return null;
  return `https://github.com/${OWNER}/${REPO}/releases/download/v${version}/${file}`;
}

/**
 * latest-mac.yml → { version, files: [{ url, sha512, size }] }. Only the
 * subset electron-builder writes: top-level scalars and the `files` list.
 */
export function parseLatestYml(text) {
  const out = { version: null, files: [] };
  let inFiles = false;
  let cur = null;
  const val = (s) => s.trim().replace(/^(['"])(.*)\1$/, '$2');
  for (const raw of String(text || '').split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    const top = /^([A-Za-z]\w*):\s*(.*)$/.exec(raw);
    if (top) {
      inFiles = top[1] === 'files';
      cur = null;
      if (top[1] === 'version') out.version = val(top[2]);
      continue;
    }
    if (!inFiles) continue;
    const item = /^\s*-\s+(\w+):\s*(.*)$/.exec(raw);
    if (item) {
      cur = {};
      out.files.push(cur);
      cur[item[1]] = val(item[2]);
      continue;
    }
    const field = /^\s+(\w+):\s*(.*)$/.exec(raw);
    if (field && cur) cur[field[1]] = val(field[2]);
  }
  out.files = out.files.map((f) => ({ url: String(f.url || ''), sha512: String(f.sha512 || ''), size: Number(f.size) || 0 }));
  return out;
}

/** a > b for x.y.z versions. */
export function isNewer(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  if (pa.length !== 3 || pb.length !== 3 || [...pa, ...pb].some((n) => !Number.isInteger(n) || n < 0)) return false;
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] > pb[i];
  return false;
}

/**
 * The zip of this processor from the feed: `…-mac-arm64.zip` or `…-mac-x64.zip`
 * (artifactName of electron-builder.yml). An Intel build on Apple Silicon
 * (Rosetta) gets the arm64 one — the native build. null — nothing fits.
 */
export function pickZip(feed, arch, { rosetta = false } = {}) {
  const want = rosetta || arch === 'arm64' ? 'arm64' : arch === 'x64' ? 'x64' : null;
  if (!want || !feed?.version) return null;
  const f = (feed.files || []).find((x) => x.url.endsWith(`-mac-${want}.zip`));
  if (!f || !/^[A-Za-z0-9+/]{86}==$/.test(f.sha512)) return null;
  const url = releaseAssetUrl(feed.version, f.url);
  return url ? { url, file: f.url, sha512: f.sha512, size: f.size } : null;
}

/** sha512 in the feed's form (base64). */
export const sha512Of = (buf) => createHash('sha512').update(buf).digest('base64');
export function hashMatches(actualBase64, expected) {
  return typeof actualBase64 === 'string' && typeof expected === 'string' && expected.length === 88 && actualBase64 === expected;
}

/** The .app folder of the running app from app.getPath('exe') (…/X.app/Contents/MacOS/X), or null. */
export function bundleRootOf(exe) {
  const m = /^(\/.+?\.app)\/Contents\/MacOS\/[^/]+$/.exec(String(exe || ''));
  return m ? m[1] : null;
}

const dirOf = (p) => String(p).replace(/\/[^/]+$/, '') || '/';
const baseOf = (p) => String(p).replace(/^.*\//, '');
const safeAppName = (n) => /^[^/\n]+\.app$/.test(String(n || '')) && !String(n).startsWith('.');

/**
 * The .app name the app should carry — the name of its own executable plus
 * ".app" (electron-builder names both after productName), or null.
 */
export function ownBundleName(exe) {
  const m = /^\/.+?\.app\/Contents\/MacOS\/([^/]+)$/.exec(String(exe || ''));
  return m && safeAppName(`${m[1]}.app`) ? `${m[1]}.app` : null;
}

/**
 * Where an update puts the new app: next to the current one under the new
 * app's own name. Same name — in place; another folder already has that name
 * (two copies side by side) — in place too, nothing is overwritten.
 */
export function updateTarget(bundle, newAppName, { exists = () => false } = {}) {
  if (!bundle || !safeAppName(newAppName)) return bundle;
  const target = `${dirOf(bundle)}/${newAppName}`;
  if (target === bundle) return bundle;
  return exists(target) ? bundle : target;
}

/**
 * Should the app give its folder its own name after it quits:
 * { from, to } or null (already named so, cannot write there, from the disk
 * image or translocated, the name is taken).
 */
export function renamePlan(exe, { writable = false, exists = () => false } = {}) {
  const bundle = bundleRootOf(exe);
  const name = ownBundleName(exe);
  if (!bundle || !name || !replaceable(bundle, { writable }).ok) return null;
  const to = updateTarget(bundle, name, { exists });
  return to === bundle ? null : { from: bundle, to };
}

/** The path of an old «BotHub FiRe.app» next to the running app, or null (the app is that one). */
export function legacySibling(exe) {
  const bundle = bundleRootOf(exe);
  if (!bundle || baseOf(bundle) === LEGACY_BUNDLE || !replaceable(bundle, { writable: true }).ok) return null;
  return `${dirOf(bundle)}/${LEGACY_BUNDLE}`;
}

/** The old copy may go to the Trash: our bundle id and not newer than the running app. */
export function legacyRemovable(info, version) {
  return Boolean(info && info.id === BUNDLE_ID && info.version && /^\d+\.\d+\.\d+$/.test(info.version) && !isNewer(info.version, version));
}

/**
 * Can the app replace itself in place. writable — the folder holding the .app
 * and the .app itself may be written.
 * → { ok: true } | { ok: false, reason: 'not-bundle' | 'dmg' | 'translocated' | 'readonly' }
 */
export function replaceable(bundle, { writable = false } = {}) {
  if (!bundle) return { ok: false, reason: 'not-bundle' };
  if (bundle.includes('/AppTranslocation/')) return { ok: false, reason: 'translocated' };
  if (bundle.startsWith('/Volumes/')) return { ok: false, reason: 'dmg' };
  if (!writable) return { ok: false, reason: 'readonly' };
  return { ok: true };
}

/** Values of an XML Info.plist: { id, version } (CFBundleIdentifier, CFBundleShortVersionString). */
export function plistInfo(xml) {
  const get = (key) => {
    const m = new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(String(xml || ''));
    return m ? m[1].trim() : null;
  };
  return { id: get('CFBundleIdentifier'), version: get('CFBundleShortVersionString') };
}

/** Is the unpacked app the one we expect: our bundle id and exactly the announced version. */
export function unpackedOk(info, { version }) {
  return Boolean(info && info.id === BUNDLE_ID && info.version === version);
}

const q = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

/**
 * The swap script (/bin/sh), run detached after the app quits: wait for the
 * process to end, move the old .app aside, move the new one in, start it;
 * anything fails — the old one goes back and starts again. relaunch: false —
 * the update put in place on a plain quit (installOnQuit): nothing is started.
 */
const pathOk = (p) => Boolean(p) && String(p).startsWith('/') && !String(p).includes('\n');

export function swapScript({ pid, oldApp, newApp, backup, target = oldApp, relaunch = true }) {
  if (!Number.isInteger(pid) || pid <= 0) throw new Error('pid');
  for (const p of [oldApp, newApp, backup, target]) if (!pathOk(p)) throw new Error('path');
  // target — the new app's place (its own name next to the old one, updateTarget);
  // taken by the time the script runs — the old place
  const start = (p) => (relaunch ? `open ${p}; ` : '');
  return `#!/bin/sh
# FiRe Trading update: swap the app after it quits
i=0
while kill -0 ${pid} 2>/dev/null; do
  i=$((i+1)); [ $i -gt 120 ] && exit 1
  sleep 0.5
done
t=${q(target)}
if [ "$t" != ${q(oldApp)} ] && [ -e "$t" ]; then t=${q(oldApp)}; fi
rm -rf ${q(backup)}
if ! mv ${q(oldApp)} ${q(backup)}; then ${start(q(oldApp))}exit 1; fi
if ! mv ${q(newApp)} "$t"; then mv ${q(backup)} ${q(oldApp)}; ${start(q(oldApp))}exit 1; fi
xattr -dr com.apple.quarantine "$t" 2>/dev/null
${relaunch ? 'open "$t"\n' : ''}rm -rf ${q(backup)}
exit 0
`;
}

/**
 * The rename script (/bin/sh), run detached when the app quits: wait for the
 * process to end, then give the .app its own name (renamePlan). Does not start
 * the app again; the name taken or the folder gone — nothing happens.
 */
export function renameScript({ pid, from, to }) {
  if (!Number.isInteger(pid) || pid <= 0) throw new Error('pid');
  for (const p of [from, to]) if (!pathOk(p) || !String(p).endsWith('.app')) throw new Error('path');
  if (dirOf(from) !== dirOf(to) || from === to) throw new Error('path');
  return `#!/bin/sh
# FiRe Trading: take the app's own name after it quits
i=0
while kill -0 ${pid} 2>/dev/null; do
  i=$((i+1)); [ $i -gt 120 ] && exit 1
  sleep 0.5
done
rm -f "$0"
[ -e ${q(to)} ] && exit 0
[ -d ${q(from)} ] || exit 0
mv ${q(from)} ${q(to)} || exit 1
exit 0
`;
}

// Statuses whose Response may not carry a body
const NULL_BODY = new Set([101, 103, 204, 205, 304]);
export const RESPONSE_TIMEOUT_MS = 60_000;

/**
 * The fetch guardedFetch needs, on top of Electron's net.request (request —
 * (options) => ClientRequest, net.request bound to the session). Electron's
 * session.fetch / net.fetch do not do redirect: 'manual': they reject with
 * «Redirect was cancelled» (Electron 45, checked live against GitHub on
 * 09.12.2026), so 0.1.1–0.1.4 stopped at the first redirect of every release
 * file and no Mac ever updated itself. Here a redirect is not followed: the
 * request stops and the answer is the 3xx with its Location; guardedFetch
 * checks the next hop and asks again. Other answers — a web Response with the
 * body streamed. No answer within timeoutMs — an error (the check must not hang:
 * update.busy would block every later check).
 */
export function netFetch(request, { timeoutMs = RESPONSE_TIMEOUT_MS } = {}) {
  return (url, init = {}) =>
    new Promise((resolve, reject) => {
      let req;
      let settled = false;
      let timer = null;
      const done = (fn, v) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn(v);
      };
      try {
        req = request({ url, method: init.method || 'GET', redirect: 'manual' });
      } catch (e) {
        return reject(e);
      }
      timer = setTimeout(() => {
        done(reject, new Error('update: no answer'));
        try {
          req.abort();
        } catch {}
      }, timeoutMs);
      req.on('redirect', (statusCode, _method, redirectUrl) => {
        done(resolve, { status: statusCode, ok: false, url, headers: new Headers({ location: String(redirectUrl || '') }), body: null });
        try {
          req.abort();
        } catch {}
      });
      req.on('response', (msg) => {
        const headers = new Headers();
        for (const [k, v] of Object.entries(msg.headers || {}))
          for (const x of [].concat(v))
            try {
              headers.append(k, String(x));
            } catch {}
        const status = Number(msg.statusCode) || 0;
        if (status < 200 || status > 599) {
          msg.resume?.();
          return done(reject, new Error(`update: HTTP ${status}`));
        }
        if (NULL_BODY.has(status)) msg.resume?.();
        done(resolve, new Response(NULL_BODY.has(status) ? null : Readable.toWeb(msg), { status, headers }));
      });
      req.on('error', (e) => done(reject, e instanceof Error ? e : new Error(String(e))));
      req.on('abort', () => done(reject, new Error('update: aborted')));
      req.end();
    });
}

/**
 * Fetch with the updater's address rules: redirects are followed by hand and
 * every hop is checked (isAllowedUpdateUrl). fetchFn — netFetch over
 * net.request (not session.fetch: it cannot do redirect: 'manual').
 */
export async function guardedFetch(fetchFn, url, init = {}) {
  let cur = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!isAllowedUpdateUrl(cur, { redirect: hop > 0 })) throw new Error(`update: address not allowed: ${parse(cur)?.hostname || '?'}`);
    const r = await fetchFn(cur, { ...init, redirect: 'manual' });
    if (r.status >= 300 && r.status < 400) {
      const next = r.headers.get('location');
      if (!next) throw new Error('update: redirect without location');
      cur = new URL(next, cur).href;
      continue;
    }
    if (!r.ok) throw new Error(`update: HTTP ${r.status}`);
    return r;
  }
  throw new Error('update: too many redirects');
}

// Update checks (0.1.8; the owner, 14.12.2026: "6 hours is far too long"): at
// start, every UPDATE_CHECK_MS by the wall clock and when a window of the app
// comes to the front if the last check was FOCUS_CHECK_MS ago or more. Each
// check is one small file from the release download address (latest*.yml, not
// the GitHub API with its hourly limit per address): at most ~3 an hour per app
export const UPDATE_CHECK_MS = 3600 * 1000;
export const FOCUS_CHECK_MS = 20 * 60 * 1000;
/**
 * Is the next automatic check due (checkedAt — the last one, 0 — none yet;
 * every — the gap: UPDATE_CHECK_MS on the timer, FOCUS_CHECK_MS on focus).
 * The clock went back (now < checkedAt) — due.
 */
export const updateCheckDue = (checkedAt, now, every = UPDATE_CHECK_MS) => !checkedAt || now - checkedAt >= every || now < checkedAt;
