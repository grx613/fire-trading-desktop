// The «Update to X» button at the bottom of the section rail, like Telegram
// Desktop (README, «Обновления — одной кнопкой» → «Кнопка на полосе разделов»):
// what the main process sends, how the preload fills the site's slot (in a
// sandbox with a fake page), that a press takes the menu item's path, and that
// the page's own scripts get nothing new.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { buttonState, LANGS } from '../src/update-button.js';
import { rowOf } from '../src/i18n.js';

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');

test('state: nothing while there is no new version or it is still downloading', () => {
  assert.equal(buttonState(null), null);
  assert.equal(buttonState({ ready: null, manual: null, busy: true }), null);
});

test('state: downloaded — «Update» with the version, title as the menu item, four languages', () => {
  const s = buttonState({ ready: '0.1.7', manual: null });
  assert.equal(s.kind, 'ready');
  assert.equal(s.v, '0.1.7');
  assert.deepEqual(Object.keys(s.labels), LANGS);
  assert.deepEqual(s.labels.ru, { short: 'Обновить', title: 'Перезапустить и обновить до 0.1.7' });
  assert.deepEqual(s.labels.en, { short: 'Update', title: 'Restart and update to 0.1.7' });
  for (const l of LANGS) assert.ok(s.labels[l].short && s.labels[l].title.includes('0.1.7'), l);
});

test('state: cannot update itself — «Download» leading to the releases page', () => {
  const s = buttonState({ ready: null, manual: '0.1.7' });
  assert.equal(s.kind, 'manual');
  assert.deepEqual(s.labels.ru, { short: 'Скачать', title: 'Скачать версию 0.1.7' });
  assert.equal(s.labels.fr.short, 'Télécharger');
  assert.equal(buttonState({ ready: '0.1.8', manual: '0.1.7' }).kind, 'ready', 'downloaded wins');
});

test('state: a strange version is not shown', () => {
  assert.equal(buttonState({ ready: '<b>1</b>' }), null);
  assert.equal(buttonState({ manual: '1.0' }), null);
});

test('strings: short words in four languages', () => {
  for (const k of ['updateShort', 'downloadShort', 'updateTo', 'downloadVersion']) for (const l of LANGS) assert.ok(rowOf(k)?.[l], `${k} ${l}`);
  for (const l of LANGS) assert.ok(rowOf('updateShort')[l].length <= 14 && rowOf('downloadShort')[l].length <= 14, `fits the rail: ${l}`);
});

test('main process: the same path as the menu item, only from our page, every page told on change', () => {
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  assert.match(main, /ipcMain\.handle\('fire:update-get', \(e\) => \(fromOurPage\(e\) \? buttonState\(update\) : null\)\)/);
  assert.match(main, /ipcMain\.on\('fire:update-press', \(e, kind\) => \{\s*if \(!fromOurPage\(e\)\) return;\s*if \(kind === 'ready' && update\.ready\) installUpdate\(\);\s*else if \(kind === 'manual' && update\.manual\) openExternal\(RELEASES_URL\);/);
  assert.match(main, /function updateChanged\(\) \{\s*rebuildMenus\(\);\s*toOurPages\('fire:update', buttonState\(update\)\);/);
  // every change of the state goes through updateChanged, not a bare rebuildMenus
  const body = main.slice(main.indexOf('const update = {'), main.indexOf("autoUpdater.on('update-downloaded'"));
  for (const m of body.matchAll(/update\.(?:ready|manual) = [^;]+;\n[^\n]*\n?[^\n]*/g)) assert.doesNotMatch(m[0], /^\s*rebuildMenus\(\);/m, m[0]);
  assert.equal((body.match(/updateChanged\(\);/g) || []).length, 3, 'ready, swap failed, manual');
});

// ---------- the preload, in a sandbox with a fake page ----------
function fakeButton() {
  const t = { textContent: '' };
  const v = { textContent: '' };
  const attrs = {};
  const b = {
    hidden: true,
    title: '',
    dataset: {},
    t,
    v,
    attrs,
    querySelector: (sel) => (sel === '.app-rail-upd-t' ? t : sel === '.app-rail-upd-v' ? v : null),
    setAttribute: (k, val) => (attrs[k] = val),
  };
  b.closest = (sel) => (sel === '[data-app-update]' ? b : null);
  return b;
}
function runPreload({ host = 'fire.bothub.chat', lang = 'ru', initial = null, readyState = 'complete', slot = true } = {}) {
  const sent = [];
  const handlers = {};
  const listeners = {};
  const exposed = {};
  const button = slot ? fakeButton() : null;
  const html = { lang, classList: { add() {}, toggle() {} } };
  const document = {
    readyState,
    documentElement: html,
    querySelector: (sel) => (sel === '[data-app-update]' ? button : null),
    addEventListener: (type, fn) => (listeners[type] ||= []).push(fn),
  };
  let resolveGet;
  const got = new Promise((r) => (resolveGet = r));
  const electron = {
    contextBridge: { exposeInMainWorld: (k, v) => (exposed[k] = v) },
    ipcRenderer: {
      sendSync: () => false,
      send: (ch, v) => sent.push([ch, v]),
      on: (ch, fn) => (handlers[ch] = fn),
      invoke: (ch) => {
        sent.push(['invoke', ch]);
        return Promise.resolve(ch === 'fire:update-get' ? initial : null).finally(() => setImmediate(resolveGet));
      },
    },
  };
  const code = fs.readFileSync(path.join(SRC, 'preload.cjs'), 'utf8');
  vm.runInNewContext(code, {
    require: (m) => (m === 'electron' ? electron : null),
    location: { protocol: 'https:', hostname: host, port: '' },
    process: { argv: [] },
    document,
    window: { dispatchEvent() {} },
    Event: class {},
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: (fn) => fn(),
  });
  const fire = (type, e = {}) => (listeners[type] || []).forEach((fn) => fn(e));
  return {
    button,
    sent,
    handlers,
    exposed,
    html,
    got,
    fire,
    click(target, isTrusted = true) {
      const e = { target, isTrusted, prevented: false, preventDefault() { this.prevented = true; } };
      fire('click', e);
      return e;
    },
  };
}

test('preload: an already downloaded update shows on a newly opened page, in the page’s language', async () => {
  const p = runPreload({ lang: 'es', initial: buttonState({ ready: '0.1.7' }) });
  await p.got;
  assert.equal(p.button.hidden, false);
  assert.equal(p.button.t.textContent, 'Actualizar');
  assert.equal(p.button.v.textContent, '0.1.7');
  assert.equal(p.button.title, 'Reiniciar y actualizar a 0.1.7');
  assert.equal(p.button.attrs['aria-label'], 'Reiniciar y actualizar a 0.1.7');
  assert.equal(p.button.dataset.kind, 'ready');
});

test('preload: asks after the page is parsed, not before', async () => {
  const p = runPreload({ readyState: 'loading', initial: buttonState({ ready: '0.1.7' }) });
  assert.ok(!p.sent.some((s) => s[0] === 'invoke'), 'nothing while parsing');
  p.fire('DOMContentLoaded');
  await p.got;
  assert.equal(p.button.hidden, false);
});

test('preload: nothing to update — the slot stays hidden; a later message shows it without reload', async () => {
  const p = runPreload({ lang: 'fr-CA' });
  await p.got;
  assert.equal(p.button.hidden, true);
  p.handlers['fire:update']({}, buttonState({ manual: '0.1.7' }));
  assert.equal(p.button.hidden, false);
  assert.equal(p.button.t.textContent, 'Télécharger', 'fr-CA → fr');
  assert.equal(p.button.dataset.kind, 'manual');
  p.handlers['fire:update']({}, null);
  assert.equal(p.button.hidden, true, 'gone again (swap failed back to manual etc.)');
});

test('preload: an unknown language — English', async () => {
  const p = runPreload({ lang: 'de', initial: buttonState({ ready: '0.1.7' }) });
  await p.got;
  assert.equal(p.button.t.textContent, 'Update');
});

test('preload: a broken message is not drawn', async () => {
  const p = runPreload({ initial: { kind: 'ready', v: '0.1.7<img>', labels: {} } });
  await p.got;
  assert.equal(p.button.hidden, true);
  const ok = buttonState({ ready: '0.1.7' });
  p.handlers['fire:update']({}, { ...ok, kind: 'run' });
  assert.equal(p.button.hidden, true);
  p.handlers['fire:update']({}, { ...ok, labels: { ...ok.labels, fr: null } });
  assert.equal(p.button.hidden, true);
  p.handlers['fire:update']({}, { ...ok, labels: { ...ok.labels, ru: { short: 'x'.repeat(500), title: 'y' } } });
  assert.equal(p.button.t.textContent.length, 40, 'long strings are cut');
});

test('preload: a real press asks the app; a script’s .click() or a press with nothing ready does not', async () => {
  const p = runPreload({ initial: buttonState({ ready: '0.1.7' }) });
  await p.got;
  const fake = p.click(p.button, false);
  assert.ok(fake.prevented);
  assert.ok(!p.sent.some((s) => s[0] === 'fire:update-press'), 'synthetic click ignored');
  p.click(p.button, true);
  assert.deepEqual(p.sent.at(-1), ['fire:update-press', 'ready']);
  const other = p.click({ closest: () => null });
  assert.equal(other.prevented, false, 'other clicks are left alone');
  const q = runPreload();
  await q.got;
  q.click(q.button, true);
  assert.ok(!q.sent.some((s) => s[0] === 'fire:update-press'), 'hidden button: nothing to do');
});

test('preload: a section switched without reload gets the button again', async () => {
  const p = runPreload({ initial: buttonState({ ready: '0.1.7' }) });
  await p.got;
  p.button.hidden = true; // the rail re-rendered from the server's markup
  p.fire('soft-nav');
  assert.equal(p.button.hidden, false);
});

test('preload: a page without the slot (old site markup) — nothing breaks', async () => {
  const p = runPreload({ slot: false, initial: buttonState({ ready: '0.1.7' }) });
  await p.got;
  p.handlers['fire:update']({}, buttonState({ ready: '0.1.8' }));
});

test('preload: the page gets no new call; a foreign page gets nothing', async () => {
  const p = runPreload({ initial: buttonState({ ready: '0.1.7' }) });
  await p.got;
  assert.deepEqual(Object.keys(p.exposed.fireDesktop).sort(), ['notify', 'unread', 'usage', 'version']);
  const f = runPreload({ host: 'oauth.telegram.org', initial: buttonState({ ready: '0.1.7' }) });
  assert.equal(f.handlers['fire:update'], undefined);
  assert.ok(!f.sent.length);
  assert.equal(f.button.hidden, true);
});
