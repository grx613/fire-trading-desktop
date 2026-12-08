// The app's own usage statistics. No third-party counters and no analytics
// cookies: the app itself sends a short report to the site (POST
// /api/app/ping with the header X-Fire-App: desktop/<version>) — at start and
// every 15 minutes while there is something to say. What is in it:
//   i — a random install number made at first start (not the account, not the IP);
//   os, arch, lang — the system, the processor, the app language;
//   ev — counts of actions since the last report: launches, windows, tabs,
//        indicators, drawings… — numbers only, never symbols, texts or drawings.
// Turned off by «Help → Send anonymous usage statistics». Pure functions here;
// sending lives in main.js.
import { randomBytes } from 'node:crypto';

// The same names the site accepts (lib/app-stats.js of the site, APP_EVENTS)
export const EVENTS = ['launch', 'window', 'tab', 'indicator', 'drawing', 'layout', 'symbol', 'interval', 'tour', 'theme', 'fullscreen', 'login', 'logout', 'external', 'section'];
// Events a page may report through the bridge (the rest the app counts itself)
export const PAGE_EVENTS = ['tab', 'indicator', 'drawing', 'layout', 'symbol', 'interval'];
export const PING_PATH = '/api/app/ping';
export const PING_EVERY_MS = 15 * 60 * 1000;
export const HEADER = 'X-Fire-App';
const CAP = 500;
const ID_RE = /^[A-Za-z0-9_-]{16,40}$/;

export const newInstallId = () => randomBytes(16).toString('base64url');
export const isInstallId = (v) => typeof v === 'string' && ID_RE.test(v);

/** A counter: add(name, n), addAll({ name: n }, only), take() → the counts so far (and reset), size(). */
export function createCounter() {
  let acc = {};
  const add = (name, n = 1) => {
    if (!EVENTS.includes(name) || !Number.isFinite(n) || n <= 0) return;
    acc[name] = Math.min(CAP, (acc[name] || 0) + Math.floor(n));
  };
  return {
    add,
    // Counts from a page (the bridge): only PAGE_EVENTS, only small whole numbers
    addAll(o, only = PAGE_EVENTS) {
      if (!o || typeof o !== 'object' || Array.isArray(o)) return;
      for (const [k, v] of Object.entries(o)) if (only.includes(k) && Number.isInteger(v)) add(k, v);
    },
    take() {
      const out = acc;
      acc = {};
      return out;
    },
    size: () => Object.keys(acc).length,
  };
}

/** The report body. */
export function pingBody({ id, os, arch, lang, ev }) {
  return JSON.stringify({ i: id, os, arch, lang, ev });
}

export const headerValue = (version) => `desktop/${String(version || '0.0.0').replace(/[^\d.]/g, '').slice(0, 14)}`;
