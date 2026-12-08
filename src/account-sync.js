// What the app's pages do when the account of its cookie jar changes: a sign-in
// (through the browser, in the window, Telegram popup…) or a sign-out (the
// menu, the site's «Log out» button, «Log out everywhere»). Every page of our
// site the app shows — the terminal and the section over it (News, Favourites,
// Alerts, Me) — was drawn for the previous account and must be drawn again;
// a sign-in page goes where it was taking the person. main.js watches the
// session cookie and calls these. Pure rules, no Electron (test/account-sync.test.mjs).
import { LANGS, OUR_HOSTS, appUrlFor, isOurUrl, langFromUrl, sectionOf, sectionUrl, startUrl } from './nav-rules.js';

export const SESSION_COOKIE = 'bd_session';

/**
 * The account a set of cookies (session.cookies.get) is signed in to: one line
 * per host of ours, "<host>=<account key>.<generation>". The expiry and the
 * signature are left out: they say nothing about who is signed in. The
 * generation is kept: «Log out everywhere» changes it and the old cookie stops
 * working, so a new sign-in to the same account is a change too.
 */
export function accountStateOf(cookies) {
  const by = new Map();
  for (const c of Array.isArray(cookies) ? cookies : []) {
    if (!c || c.name !== SESSION_COOKIE) continue;
    const host = String(c.domain || '').replace(/^\./, '').toLowerCase();
    if (!OUR_HOSTS.includes(host)) continue;
    const parts = String(c.value || '').split('.');
    if (!parts[0]) continue;
    // key.generation.expiry.signature; an old token is key.signature (generation 0)
    by.set(host, `${parts[0]}.${parts.length === 4 ? parts[1] : '0'}`);
  }
  return OUR_HOSTS.map((h) => `${h}=${by.get(h) || ''}`).join('|');
}

/** Is any host of ours signed in in this state. */
export const isSignedIn = (state) => /=[^|]/.test(String(state || ''));

/** Is a change of the session cookie one the pages must follow. */
export const isSessionCookie = (cookie) => Boolean(cookie && cookie.name === SESSION_COOKIE && OUR_HOSTS.includes(String(cookie.domain || '').replace(/^\./, '').toLowerCase()));

// Sign-in pages of the site (not /me: that is the account page itself)
const SIGN_IN = /^\/(?:(?:ru|en|es|fr)\/)?(?:login|register|auth)(?:\/|$)/;
const parse = (u) => {
  try {
    return new URL(String(u || ''));
  } catch {
    return null;
  }
};

/**
 * Where a sign-in page was taking the person: its `next` (or `back`), as an
 * address of the app on the same host, with the language of the page when the
 * address has none. null — no such address, a foreign one, or a sign-in page
 * again (the site's own sign-in links end in /login/app/… in the browser).
 */
export function nextOf(current) {
  const cur = parse(current);
  if (!cur || !isOurUrl(current)) return null;
  const raw = cur.searchParams.get('next') || cur.searchParams.get('back') || '';
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return null;
  let to;
  try {
    to = new URL(raw, cur.origin);
  } catch {
    return null;
  }
  if (to.origin !== cur.origin) return null;
  if (!/^\/(?:ru|en|es|fr)(?:\/|$)/.test(to.pathname)) {
    const l = langFromUrl(current);
    if (l) to.pathname = `/${l}${to.pathname === '/' ? '' : to.pathname}`;
  }
  if (SIGN_IN.test(to.pathname)) return null;
  return appUrlFor(to.href);
}

/**
 * What a page of the app does after the account changed.
 *   current  — its address (for a page that failed to load: the address it tried)
 *   signedIn — the app is signed in now
 *   role     — 'terminal' (the window's own page) or 'section' (the view over it)
 * Answer: { load: url } — go there; { reload: true } — draw the same address
 * again; null — not a page of ours, leave it.
 * A sign-in page after a sign-in goes where it was taking the person (the
 * terminal stays a terminal, the section view stays a section), otherwise to
 * the home of its place: the terminal, or «Me» for the section view.
 */
export function pageAfterAccountChange(current, { signedIn, role = 'terminal', lang, host } = {}) {
  if (!isOurUrl(current)) return null;
  const cur = parse(current);
  if (!signedIn || !SIGN_IN.test(cur.pathname)) return { reload: true };
  const fallback = { lang: langFromUrl(current) || (LANGS.includes(lang) ? lang : 'en'), host: cur.hostname || host };
  const next = nextOf(current);
  const sec = next && sectionOf(next);
  if (role === 'section') return { load: next && sec && sec !== 'trading' ? next : sectionUrl('me', current, fallback) };
  return { load: next && (sec === 'trading' || (!sec && /\/app\/desktop\//.test(parse(next).pathname))) ? next : startUrl(fallback) };
}

/**
 * Did a page already get its current address with the new cookie, so a reload
 * would only repeat it (the page where the person just signed in or out):
 * its last main-frame navigation committed at or after the last change of the
 * cookie, or it is still loading a navigation that started (or was
 * redirected) at or after it. nav — { start, commit, loading }.
 */
export function freshSince(nav, changedAt) {
  const at = Number(changedAt) || 0;
  if (!nav || !at) return false;
  if (nav.loading) return Number(nav.start) >= at;
  return Number(nav.commit) >= at && Number(nav.start || 0) <= Number(nav.commit);
}
