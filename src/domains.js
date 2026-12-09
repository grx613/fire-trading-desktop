// Which of our two hosts the app talks to. fire.bothub.chat goes through
// Cloudflare and in some countries does not open; the mirror fire.bothub.ru
// (the same site, languages and paths) goes through another server. The app
// tries .chat first; when it does not answer within PROBE_MS (timeout or a
// network error), the app takes .ru and remembers that. .chat is tried again
// once a day (RECHECK_MS) and whenever .ru fails. A host the person picked by
// hand (File → Site address) stays while it answers. Nothing here looks at the
// country, the IP or the language: only at which host answers.
//
// The probe is a GET of PROBE_PATH (no cookie, no cache) that must come back
// whole as the site's JSON — a captive portal or a block page does not count.
// It is ~48 KB on purpose: from Russia .chat behind Cloudflare is cut at
// 15–22 KB while a short answer gets through.
//
// Pure rules, no Electron (test/domains.test.mjs); the probe and the switch
// live in main.js. The Android app has the same rules (Domains.kt).
import { OUR_HOSTS } from './nav-rules.js';

export const [PRIMARY, MIRROR] = OUR_HOSTS;
/** A probe waits this long for a host, all in all. */
export const PROBE_MS = 3500;
/** How long the mirror is trusted before .chat is tried again. */
export const RECHECK_MS = 24 * 3600 * 1000;
/** The site's probe answer: {"ok":true,"pad":"<48 000 base64>"}, no-store. */
export const PROBE_PATH = '/api/app/probe';
/** The probe must come whole: at least this many characters (APP_PROBE_MIN of the site). */
export const PROBE_MIN = 40000;
/** A page failed: hosts are checked at most this often. */
export const ERROR_GAP_MS = 30 * 1000;
/** The window came to the front: hosts are checked at most this often. */
export const FOCUS_GAP_MS = 30 * 60 * 1000;

/**
 * The hosts to try, in order. A host picked by hand goes first always; the
 * mirror chosen by the app — only while .chat failed less than a day ago.
 */
export function probeOrder(host, failedAt, now, manual = false) {
  const other = (h) => (h === MIRROR ? PRIMARY : MIRROR);
  if (manual && OUR_HOSTS.includes(host)) return [host, other(host)];
  const fail = Number(failedAt) || 0;
  if (host === MIRROR && now - fail >= 0 && now - fail < RECHECK_MS) return [MIRROR, PRIMARY];
  return [PRIMARY, MIRROR];
}

/** The probe's answer is our site and came whole: 200, the JSON of PROBE_PATH, PROBE_MIN characters. */
export function probeAnswerOk(status, body) {
  const b = String(body ?? '');
  return status === 200 && b.length >= PROBE_MIN && b.startsWith('{"ok":true,"pad":"');
}

/**
 * The chooser. store — { host(), setHost(h), failedAt(), setFailedAt(t), manual() };
 * probe(host) → Promise<boolean>; now() — the clock.
 * check() probes in order and remembers the first host that answers (nothing
 * answers — offline — the host stays); one check at a time.
 */
export function createDomains({ store, probe, now = Date.now }) {
  let running = null;
  let lastRun = -Infinity;
  const current = () => (OUR_HOSTS.includes(store.host()) ? store.host() : PRIMARY);
  async function run() {
    const cur = current();
    lastRun = now();
    for (const h of probeOrder(cur, store.failedAt(), lastRun, store.manual())) {
      let ok = false;
      try {
        ok = Boolean(await probe(h));
      } catch {
        ok = false;
      }
      if (ok) {
        if (h !== cur) store.setHost(h);
        return h;
      }
      if (h === PRIMARY) store.setFailedAt(now());
    }
    return cur;
  }
  return {
    host: current,
    /** Was a check run less than gapMs ago (a burst of errors must not probe on every one). */
    recent: (gapMs) => now() - lastRun < gapMs,
    check() {
      if (!running) running = run().finally(() => (running = null));
      return running;
    },
  };
}
