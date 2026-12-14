// Harness of the end-to-end tests of the app (Playwright for Electron): starts
// the app of this folder against a site on the loopback that answers as
// fire.bothub.chat (--host-resolver-rules; the mirror host never resolves),
// catches what the app hands to the system browser (shell.openExternal is
// replaced in the main process — the same on macOS, Windows and Linux) and
// reads and drives the app's pages and menus from the main process.
//
// Used by test/login-e2e.mjs (a fake site, runs in CI on every OS) and by the
// site's own end-to-end test with the real site (the site repository).
//
// Playwright is not a dependency of the app: loadPlaywright() takes
// playwright-core or playwright from node_modules, or from PLAYWRIGHT_DIR
// (a folder with node_modules/playwright).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import https from 'node:https';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export const APP_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const HOST = 'fire.bothub.chat';
export const ORIGIN = `https://${HOST}`;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

export async function loadPlaywright() {
  const tries = [];
  if (process.env.PLAYWRIGHT_DIR) {
    const req = createRequire(path.join(path.resolve(process.env.PLAYWRIGHT_DIR), 'node_modules', 'x.js'));
    tries.push(() => req('playwright'), () => req('playwright-core'));
  }
  const own = createRequire(path.join(APP_DIR, 'package.json'));
  tries.push(() => own('playwright-core'), () => own('playwright'));
  for (const t of tries) {
    try {
      return t();
    } catch {}
  }
  throw new Error('Playwright is needed: npm i --no-save playwright-core, or PLAYWRIGHT_DIR=<folder with node_modules/playwright>');
}

/** A throwaway certificate for fire.bothub.chat (openssl), in a temp folder. */
export function makeCert(dir) {
  const r = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${dir}/key.pem`, '-out', `${dir}/cert.pem`, '-days', '1', '-subj', `/CN=${HOST}`, '-addext', `subjectAltName=DNS:${HOST}`], { stdio: 'ignore' });
  if (r.status !== 0) throw new Error('openssl is needed');
  return { key: fs.readFileSync(`${dir}/key.pem`), cert: fs.readFileSync(`${dir}/cert.pem`) };
}

/**
 * HTTPS on the loopback as fire.bothub.chat. handler(req, res) — a fake site;
 * or upstream: 'http://127.0.0.1:<port>' — a proxy to a real site, with
 * headers(req) → extra request headers (a visitor address and the like).
 */
export async function startSite({ handler, upstream, headers } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fire-e2e-cert-'));
  const tls = makeCert(dir);
  const up = upstream ? new URL(upstream) : null;
  const server = https.createServer(tls, handler || ((req, res) => {
    const p = http.request({ host: up.hostname, port: up.port, path: req.url, method: req.method, headers: { ...req.headers, host: `${up.hostname}:${up.port}`, ...(headers ? headers(req) : {}) } }, (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    p.on('error', () => res.writeHead(502).end());
    req.pipe(p);
  }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return {
    port: server.address().port,
    close: () => {
      server.closeAllConnections?.();
      server.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** The resolver rule that sends our host to the loopback site and the mirror nowhere. */
export const hostRules = (port) => `MAP ${HOST} 127.0.0.1:${port}, MAP fire.bothub.ru ~NOTFOUND`;

/**
 * A private virtual screen on Linux without one (Xvfb; XVFB, XVFB_LD, XVFB_CWD
 * as in smoke-linux.mjs). Elsewhere, or with DISPLAY set and E2E_OWN_X unset — nothing.
 */
export async function virtualScreen() {
  if (process.platform !== 'linux' || (process.env.DISPLAY && !process.env.E2E_OWN_X)) return { display: process.env.DISPLAY, stop() {} };
  let n = 95;
  while (fs.existsSync(`/tmp/.X11-unix/X${n}`) || fs.existsSync(`/tmp/.X${n}-lock`)) n++;
  const x = spawn(process.env.XVFB || 'Xvfb', [`:${n}`, '-screen', '0', '1440x900x24', '-nolisten', 'tcp'], {
    cwd: process.env.XVFB_CWD || process.cwd(),
    stdio: 'ignore',
    env: { ...process.env, ...(process.env.XVFB_LD ? { LD_LIBRARY_PATH: process.env.XVFB_LD } : {}) },
  });
  for (let i = 0; i < 50 && !fs.existsSync(`/tmp/.X11-unix/X${n}`); i++) await sleep(100);
  if (!fs.existsSync(`/tmp/.X11-unix/X${n}`)) throw new Error('Xvfb did not start');
  return { display: `:${n}`, stop: () => x.kill('SIGTERM') };
}

/**
 * Start the app. → { app, opened(), waitOpened(n), pages(), page(pred),
 * run(id, js), me(), menu(label), signedIn(), close() }.
 * The app's requests carry X-Bothub-Check (FIRE_DESKTOP_CHECK): not a visitor.
 */
export async function startApp({ pw, port, display, lang = 'ru', home, env: extra = {} }) {
  const electron = process.env.ELECTRON || (await import('electron')).default;
  const own = !home;
  home ||= fs.mkdtempSync(path.join(os.tmpdir(), 'fire-e2e-home-'));
  const LANGS = { ru: 'ru_RU.UTF-8', en: 'en_US.UTF-8', es: 'es_ES.UTF-8', fr: 'fr_FR.UTF-8' };
  const appEnv = {
    ...process.env,
    ...homeDirs(home),
    LANG: LANGS[lang] || 'en_US.UTF-8',
    LANGUAGE: lang,
    ELECTRON_DISABLE_SECURITY_WARNINGS: '1',
    FIRE_DESKTOP_CHECK: '1',
    ...(display ? { DISPLAY: display } : {}),
    ...extra,
  };
  delete appEnv.LD_LIBRARY_PATH;
  if (process.env.APP_LD) appEnv.LD_LIBRARY_PATH = process.env.APP_LD;
  const args = [`--host-resolver-rules=${hostRules(port)}`, '--ignore-certificate-errors', `--lang=${lang}`, APP_DIR];
  if (process.platform === 'linux') args.unshift('--no-sandbox');
  // The first start of a freshly unpacked Electron on a CI machine is slow (Windows
  // scans the new binary): 60 s was not enough on windows-2022 (14.12.2026)
  let app;
  try {
    app = await pw._electron.launch({ executablePath: electron, args, env: appEnv, timeout: LAUNCH_TIMEOUT });
  } catch (e) {
    // What the app said when Playwright could not attach: start it plainly for a while
    if (process.env.E2E_OUT) launchDiag(electron, args, appEnv, path.join(process.env.E2E_OUT, 'launch.log'));
    throw e;
  }
  // The system browser: remember the address instead of opening it
  await app.evaluate(({ shell }) => {
    globalThis.__e2eOpened = [];
    shell.openExternal = async (u) => {
      globalThis.__e2eOpened.push(String(u));
    };
  });
  // The app takes its language from the system — English on the macOS and Windows
  // machines of CI, while the tests (the fake site, the menu labels) speak `lang`.
  // Switch it the way «Me → Language» does: open the terminal in that language,
  // the app adopts it for every window and keeps it in its settings (setLang)
  await ensureLang(app, lang);
  const opened = () => app.evaluate(() => globalThis.__e2eOpened.slice());
  const waitOpened = async (n, ms = 15_000) => {
    const t0 = Date.now();
    for (;;) {
      const o = await opened();
      if (o.length >= n) return o[n - 1];
      if (Date.now() - t0 > ms) throw new Error(`the system browser was not opened (${o.length} < ${n})`);
      await sleep(150);
    }
  };
  // Every page of the app on our site: id, address (without the origin), title, visibility
  const pages = () =>
    app.evaluate(async ({ webContents }, origin) => {
      const out = [];
      for (const w of webContents.getAllWebContents()) {
        if (w.isDestroyed() || !w.getURL().startsWith(origin)) continue;
        const info = await Promise.race([w.executeJavaScript('({ title: document.title, vis: document.visibilityState, h: document.body ? document.body.innerText.slice(0, 2000) : "" })').catch(() => ({})), new Promise((r) => setTimeout(() => r({}), 3000))]);
        out.push({ id: w.id, url: w.getURL().slice(origin.length), ...info });
      }
      return out;
    }, ORIGIN);
  const run = (id, js) => app.evaluate(({ webContents }, [id, js]) => webContents.fromId(id).executeJavaScript(js, true), [id, js]);
  // The account the app is signed in to: the site's own answer over the app's session
  const me = () =>
    app.evaluate(async ({ session }, origin) => {
      try {
        const r = await session.defaultSession.fetch(`${origin}/api/app/me`, { credentials: 'include', headers: { 'X-Bothub-Check': '1' } });
        return await r.json();
      } catch (e) {
        return { error: String(e) };
      }
    }, ORIGIN);
  const signedIn = async () => String((await me())?.nick || '');
  // Click a menu item by its label (main process)
  const menu = (label) =>
    app.evaluate(({ Menu }, label) => {
      const walk = (m) => {
        for (const i of m.items) {
          if (i.label === label) return i;
          const s = i.submenu && walk(i.submenu);
          if (s) return s;
        }
        return null;
      };
      const i = walk(Menu.getApplicationMenu());
      if (!i) return 'no item';
      i.click();
      return 'clicked';
    }, label);
  const shot = async (file) => {
    const png = await app.evaluate(async ({ BrowserWindow }) => {
      const w = BrowserWindow.getAllWindows()[0];
      return w ? (await w.webContents.capturePage()).toPNG().toString('base64') : '';
    });
    if (png) fs.writeFileSync(file, Buffer.from(png, 'base64'));
  };
  return {
    app,
    home,
    opened,
    waitOpened,
    pages,
    run,
    me,
    signedIn,
    menu,
    shot,
    close: async () => {
      await Promise.race([app.close().catch(() => {}), sleep(8000)]);
      try {
        app.process()?.kill('SIGKILL');
      } catch {}
      if (own) fs.rmSync(home, { recursive: true, force: true });
    },
  };
}

/**
 * The folders of a private home for the app, created: Electron on Windows takes
 * appData from APPDATA and fails to start when that folder does not exist
 * («Failed to get 'appData' path» — e2e on windows-2022, 14.12.2026).
 */
export function homeDirs(home) {
  const dirs = { HOME: home, USERPROFILE: home, APPDATA: path.join(home, 'AppData', 'Roaming'), LOCALAPPDATA: path.join(home, 'AppData', 'Local'), XDG_CONFIG_HOME: path.join(home, '.config') };
  for (const k of ['APPDATA', 'LOCALAPPDATA', 'XDG_CONFIG_HOME']) fs.mkdirSync(dirs[k], { recursive: true });
  return dirs;
}

export const LAUNCH_TIMEOUT = Number(process.env.E2E_LAUNCH_TIMEOUT) || 180_000;

/** The app address in another language: /<l>/app/… → /<lang>/app/…, or null when it is already `lang`. */
export function relangAppUrl(url, lang) {
  const m = /^(https:\/\/[^/]+)\/(ru|en|es|fr)(\/app\/.*)$/.exec(String(url || ''));
  return m && m[2] !== lang ? `${m[1]}/${lang}${m[3]}` : null;
}

async function ensureLang(app, lang, ms = 60_000) {
  const t0 = Date.now();
  for (;;) {
    const url = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map((w) => w.webContents.getURL()).find((u) => /^https:\/\/[^/]+\/(ru|en|es|fr)\/app\//.test(u)) || '').catch(() => '');
    if (url) {
      const to = relangAppUrl(url, lang);
      if (to) await app.evaluate(({ BrowserWindow }, [from, to]) => BrowserWindow.getAllWindows().find((w) => w.webContents.getURL() === from)?.webContents.loadURL(to).catch(() => {}), [url, to]);
      return;
    }
    if (Date.now() - t0 > ms) return; // the test itself reports what did not open
    await sleep(250);
  }
}

function launchDiag(electron, args, vars, file) {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const r = spawnSync(electron, args, { env: { ...vars, ELECTRON_ENABLE_LOGGING: '1' }, timeout: 30_000, encoding: 'utf8' });
    fs.writeFileSync(file, `status ${r.status} signal ${r.signal} error ${r.error?.message || ''}\n--- stdout\n${r.stdout || ''}\n--- stderr\n${r.stderr || ''}\n`);
  } catch (e) {
    try {
      fs.writeFileSync(file, `diag failed: ${e?.message || e}\n`);
    } catch {}
  }
}

/** Wait until fn() gives a truthy value; → that value. */
export async function until(fn, what, ms = 20_000, step = 250) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < ms) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      last = String(e);
    }
    await sleep(step);
  }
  throw new Error(`${what}: timed out${last !== undefined ? ` (${JSON.stringify(last).slice(0, 400)})` : ''}`);
}

/** Collects named checks; report() prints them and gives the exit code. */
export function checks() {
  const results = [];
  return {
    results,
    ok(name, cond, detail) {
      results.push({ name, ok: Boolean(cond), detail: cond ? undefined : detail });
      log(cond ? 'OK  ' : 'FAIL', name, cond ? '' : JSON.stringify(detail ?? '').slice(0, 600));
      return Boolean(cond);
    },
    async step(name, fn) {
      const t0 = Date.now();
      try {
        await fn();
      } catch (e) {
        results.push({ name, ok: false, detail: String(e?.message || e) });
        log('FAIL', name, String(e?.stack || e).slice(0, 800));
        return false;
      }
      log(`     ${name} — ${((Date.now() - t0) / 1000).toFixed(1)} s`);
      return true;
    },
    report() {
      const bad = results.filter((r) => !r.ok);
      log(bad.length ? `${bad.length} of ${results.length} failed` : `all ${results.length} passed`);
      return bad.length ? 1 : 0;
    },
  };
}
