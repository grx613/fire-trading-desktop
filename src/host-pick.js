// Which of our hosts the system browser can open (site README, «Режим
// приложения» → «Выбор домена и одна сессия» → «Какой адрес откроет браузер»).
//
// The app's own probe (domains.js) says which host answers the app. The system
// browser may sit on another network: a VPN extension of the browser, a VPN
// that tunnels only some programs, a proxy set only in the browser. Then the
// host the app picked does not open in the browser at all (the owner,
// 09.12.2026: «the sign-in opens fire.bothub.ru, and with my VPN .ru does not
// open»). So the app does not send the browser to a host directly: it opens a
// small page of its own on the loopback (127.0.0.1, the same kind of listener
// as the sign-in return), and that page, from inside the browser, probes both
// hosts (GET /api/app/probe, the same ~48 KB answer; the site allows CORS for
// loopback origins only) and goes on to the first that answers, in the app's
// order — with the same path and query (for the sign-in: the same state and
// challenge). Neither answers — the page says so and shows both links.
//
// Pure functions and the loopback route; main.js opens the browser.
import http from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { OUR_HOSTS } from './nav-rules.js';
import { PROBE_MIN, PROBE_MS, PROBE_PATH } from './domains.js';
import { t } from './i18n.js';

export const PICK_PATH = '/fire-open';
/** A page for an ordinary link lives this long (a reload, the back button). */
export const PICK_TTL_MS = 2 * 60 * 1000;

const same = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

/**
 * The same address of our site on each of our hosts, `first` first:
 * https://fire.bothub.ru/ru/me?x=1 → [ …chat/ru/me?x=1, …ru/ru/me?x=1 ] when
 * first is .chat. null — not our site.
 */
export function hostVariants(url, first) {
  let u;
  try {
    u = new URL(String(url));
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || !OUR_HOSTS.includes(u.hostname) || u.port || u.username || u.password) return null;
  const order = OUR_HOSTS.includes(first) ? [first, ...OUR_HOSTS.filter((h) => h !== first)] : [...OUR_HOSTS];
  return order.map((h) => {
    const x = new URL(u.href);
    x.hostname = h;
    return x.href;
  });
}

/** The loopback address the browser opens. */
export const pickUrl = (port, key) => `http://127.0.0.1:${port}${PICK_PATH}?k=${encodeURIComponent(key)}`;

/**
 * The page's script: every probe at once (each for c.ms at most); the first
 * host in order that came whole wins. __CONF__ — { urls, path, min, ms }. The
 * Android app serves the same script (HostPick.kt; the site's test compares).
 * Old browsers too (Chrome 58 of the Android 8.0 image in Firebase Test Lab,
 * 10.12.2026: no AbortController, no Promise#finally — the page stuck on
 * «Opening FiRe…»): no AbortController — the timer alone ends the probe, and
 * any error shows the links to both hosts instead of hanging.
 */
export const PICK_SCRIPT = `(async()=>{const c=__CONF__;try{const probe=(u)=>new Promise((done)=>{const a=typeof AbortController==='function'?new AbortController():null;const tm=setTimeout(()=>{if(a)a.abort();done(false)},c.ms);const end=(ok)=>{clearTimeout(tm);done(ok)};Promise.resolve().then(()=>fetch(new URL(u).origin+c.path,{cache:'no-store',credentials:'omit',mode:'cors',signal:a?a.signal:undefined})).then((r)=>(r.status===200?r.text():'')).then((b)=>end(b.length>=c.min&&b.startsWith('{"ok":true,"pad":"'))).catch(()=>end(false))});const ps=c.urls.map(probe);for(let i=0;i<ps.length;i++){if(await ps[i]){location.replace(c.urls[i]);return}}}catch(e){}document.getElementById('wait').hidden=true;document.getElementById('none').hidden=false})()`;

const esc = (x) => String(x).replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/**
 * The page: probes the hosts of `urls` (all of them at once, each for
 * PROBE_MS at most) and goes to the first in order that answered whole.
 * Returns { html, csp } — the script runs only with its nonce.
 */
export function pickPage({ urls, lang = 'en', nonce = randomBytes(16).toString('base64') }) {
  const list = (urls || []).filter((u) => hostVariants(u) !== null);
  const conf = JSON.stringify({ urls: list, path: PROBE_PATH, min: PROBE_MIN, ms: PROBE_MS }).replace(/</g, '\\u003c');
  const links = list.map((u) => `<a href="${esc(u)}">${esc(new URL(u).hostname)}</a>`).join(' · ');
  const script = PICK_SCRIPT.replace('__CONF__', () => conf);
  const html = `<!doctype html><html lang="${esc(lang)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="referrer" content="no-referrer"><title>FiRe Trading</title><style>body{background:#07080d;color:#e8eaf0;font:16px/1.5 system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:0 16px;text-align:center;box-sizing:border-box}a{color:#7aa7ff}h1{font-size:20px;font-weight:600}p{color:#a9afbf}</style></head><body><div id="wait"><p>${esc(t(lang, 'pickChecking'))}</p></div><div id="none" hidden><h1>${esc(t(lang, 'pickNone'))}</h1><p>${esc(t(lang, 'pickNoneText'))}</p><p>${links}</p></div><noscript><p>${links}</p></noscript><script nonce="${esc(nonce)}">${script}</script></body></html>`;
  const connect = [...new Set(list.map((u) => new URL(u).origin))].join(' ');
  const csp = `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; connect-src ${connect || "'none'"}; base-uri 'none'; form-action 'none'`;
  return { html, csp };
}

/**
 * The loopback route of the page: handles GET PICK_PATH?k=<key> and returns
 * true; anything else — false (the caller answers it). make() → { urls, lang }.
 */
export function pickRoute({ key, make }) {
  return (reqUrl, res) => {
    let u;
    try {
      u = new URL(String(reqUrl || ''), 'http://127.0.0.1');
    } catch {
      return false;
    }
    if (u.pathname !== PICK_PATH) return false;
    if (!key || !same(u.searchParams.get('k') || '', key)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
      return true;
    }
    const { html, csp } = pickPage(make());
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': csp, 'X-Content-Type-Options': 'nosniff' });
    res.end(html);
    return true;
  };
}

/**
 * A page for one link of our site (not the sign-in, which has its own
 * listener): listens on 127.0.0.1, a random port, for PICK_TTL_MS. Resolves
 * { url, close } — url is what the browser opens.
 */
export function servePick({ urls, lang, ttlMs = PICK_TTL_MS }) {
  const key = randomBytes(16).toString('base64url');
  const route = pickRoute({ key, make: () => ({ urls, lang }) });
  return new Promise((resolve, reject) => {
    let wrong = 0;
    const server = http.createServer((req, res) => {
      const port = server.address()?.port;
      // DNS rebinding: only our own loopback name
      if (req.method !== 'GET' || String(req.headers.host || '') !== `127.0.0.1:${port}` || !route(req.url, res)) {
        if (!res.headersSent) res.writeHead(404).end();
        if (++wrong > 20) close();
      }
    });
    let timer = null;
    const close = () => {
      clearTimeout(timer);
      server.close();
      server.closeAllConnections?.();
    };
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      timer = setTimeout(close, ttlMs);
      timer.unref?.();
      const { port } = server.address();
      resolve({ url: pickUrl(port, key), close });
    });
  });
}
