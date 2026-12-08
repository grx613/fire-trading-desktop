// Self-update on macOS without an Apple Developer ID — one button, like
// Telegram Desktop. Squirrel.Mac (electron-updater on macOS) refuses an app
// without a Developer ID signature, so the app does it itself:
//
//   1. reads latest-mac.yml of the latest GitHub release of this repository
//      (the update feed electron-builder writes next to the files);
//   2. picks the .zip of its own processor (arm64 or x64), downloads it — only
//      from github.com/<this repository>/releases and the GitHub asset hosts it
//      redirects to — and checks its sha512 from the feed;
//   3. unpacks it with `ditto -x -k` into a temporary folder and checks that the
//      .app inside is ours (bundle id) and of the announced version;
//   4. on «Restart and update» a small script, started after the app quits,
//      swaps the current .app for the new one (the old one is kept until the new
//      one is in place, and put back on failure) and starts it.
// No write access to the folder of the app, or the app runs from the disk image
// (/Volumes/…) or from App Translocation (a quarantined app started from
// Downloads) — an honest message and the old way: download from the releases page.
//
// Pure functions here (tested by test/mac-update.test.mjs without Electron or
// macOS); downloading, unpacking and the swap are in main.js / doUpdate below
// with the system calls passed in.
import { createHash } from 'node:crypto';

export const OWNER = 'grx613';
export const REPO = 'fire-trading-desktop';
export const BUNDLE_ID = 'chat.bothub.fire';
export const FEED_URL = `https://github.com/${OWNER}/${REPO}/releases/latest/download/latest-mac.yml`;
export const RELEASES_URL = `https://github.com/${OWNER}/${REPO}/releases/latest`;
// Hosts GitHub serves release files from after the redirect
export const ASSET_HOSTS = ['objects.githubusercontent.com', 'release-assets.githubusercontent.com'];
export const MAX_REDIRECTS = 5;
export const MAX_ZIP_BYTES = 400 * 1024 * 1024;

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
 * anything fails — the old one goes back and starts again.
 */
export function swapScript({ pid, oldApp, newApp, backup }) {
  if (!Number.isInteger(pid) || pid <= 0) throw new Error('pid');
  for (const p of [oldApp, newApp, backup]) if (!p || !String(p).startsWith('/') || String(p).includes('\n')) throw new Error('path');
  return `#!/bin/sh
# BotHub FiRe update: swap the app after it quits
i=0
while kill -0 ${pid} 2>/dev/null; do
  i=$((i+1)); [ $i -gt 120 ] && exit 1
  sleep 0.5
done
rm -rf ${q(backup)}
if ! mv ${q(oldApp)} ${q(backup)}; then open ${q(oldApp)}; exit 1; fi
if ! mv ${q(newApp)} ${q(oldApp)}; then mv ${q(backup)} ${q(oldApp)}; open ${q(oldApp)}; exit 1; fi
xattr -dr com.apple.quarantine ${q(oldApp)} 2>/dev/null
open ${q(oldApp)}
rm -rf ${q(backup)}
exit 0
`;
}

/**
 * Fetch with the updater's address rules: redirects are followed by hand and
 * every hop is checked (isAllowedUpdateUrl). fetchFn — session.fetch.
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
