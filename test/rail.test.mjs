// The narrow section rail (README, «Узкая полоса разделов»): the setting and
// its memory between starts, the shortcut and the menu string, and the preload
// that puts the classes on our pages before they draw, flips them on a click
// of the rail's toggle and on the main process's message — with no reload.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createSettings, normSettings } from '../src/settings.js';
import { SHORTCUTS, accelerator, shortcutFor } from '../src/nav-rules.js';
import { rowOf } from '../src/i18n.js';

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src');

test('setting: wide by default, only a real true makes it narrow', () => {
  assert.equal(normSettings(null).railNarrow, false);
  assert.equal(normSettings({ railNarrow: true }).railNarrow, true);
  for (const v of ['true', 1, null, {}]) assert.equal(normSettings({ railNarrow: v }).railNarrow, false, String(v));
});

test('setting: the choice survives a restart (settings file)', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fire-rail-'));
  try {
    const a = createSettings(dir);
    assert.equal(a.get('railNarrow'), false);
    a.set('railNarrow', true);
    a.flush();
    assert.equal(createSettings(dir).get('railNarrow'), true, 'next start — narrow');
    const b = createSettings(dir);
    b.set('railNarrow', false);
    b.flush();
    assert.equal(createSettings(dir).get('railNarrow'), false, 'back to wide');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('shortcut Mod+B and the View menu string in four languages', () => {
  const k = (key, o = {}) => ({ type: 'keyDown', key, ...o });
  assert.equal(shortcutFor(k('b', { control: true }), 'linux'), 'toggle-rail');
  assert.equal(shortcutFor(k('B', { meta: true }), 'darwin'), 'toggle-rail');
  assert.equal(shortcutFor(k('b'), 'win32'), null, 'a plain B is typing');
  assert.equal(accelerator(SHORTCUTS.find((s) => s.action === 'toggle-rail')), 'CmdOrCtrl+B');
  const row = rowOf('railNarrow');
  for (const l of ['ru', 'en', 'es', 'fr']) assert.ok(row?.[l], l);
});

test('main process: always answers the preload (a sync question must not hang the page), menu and action', () => {
  const main = fs.readFileSync(path.join(SRC, 'main.js'), 'utf8');
  assert.match(main, /ipcMain\.on\('fire:rail-get', \(e\) => \{\s*e\.returnValue = /);
  assert.match(main, /case 'toggle-rail':/);
  assert.match(main, /item\('toggle-rail', t\(l, 'railNarrow'\), \{ type: 'checkbox', checked: settings\.get\('railNarrow'\) \}\)/);
  assert.match(main, /toOurPages\('fire:rail', narrow\)/, 'every page of every window gets the new state');
  assert.match(main, /function toOurPages\(ch, v\) \{[\s\S]{0,260}sections\.get\(w\)\?\.view\.webContents[\s\S]{0,120}c\.send\(ch, v\)/, 'terminal and section view');
});

// ---------- the preload, in a sandbox with a fake page ----------
function fakeClassList() {
  const set = new Set();
  return {
    set,
    add: (c) => set.add(c),
    toggle: (c, on) => (on ? set.add(c) : set.delete(c)),
    contains: (c) => set.has(c),
  };
}
function runPreload({ host = 'fire.bothub.chat', narrow = false, htmlAtStart = false } = {}) {
  const sent = [];
  const handlers = {};
  let clickHandler = null;
  const observers = [];
  const html = { classList: fakeClassList() };
  const document = {
    documentElement: htmlAtStart ? html : null,
    // the first click listener is the rail toggle's; the update button's is tested in update-button.test.mjs
    addEventListener: (type, fn) => type === 'click' && !clickHandler && (clickHandler = fn),
  };
  class MutationObserver {
    constructor(fn) {
      this.fn = fn;
      this.on = false;
    }
    observe() {
      this.on = true;
      observers.push(this);
    }
    disconnect() {
      this.on = false;
    }
  }
  const electron = {
    contextBridge: { exposeInMainWorld: () => {} },
    ipcRenderer: {
      sendSync: (ch) => (ch === 'fire:rail-get' ? narrow : undefined),
      send: (ch, v) => sent.push([ch, v]),
      on: (ch, fn) => (handlers[ch] = fn),
      invoke: () => Promise.resolve(null), // the update button's question (update-button.test.mjs)
    },
  };
  const code = fs.readFileSync(path.join(SRC, 'preload.cjs'), 'utf8');
  const resizes = [];
  vm.runInNewContext(code, {
    requestAnimationFrame: (fn) => fn(),
    window: { dispatchEvent: (e) => resizes.push(e.type) },
    Event: class { constructor(type) { this.type = type; } },
    require: (m) => (m === 'electron' ? electron : null),
    location: { protocol: 'https:', hostname: host, port: '' },
    process: { argv: [] },
    document,
    MutationObserver,
  });
  return {
    html,
    sent,
    resizes,
    handlers,
    // The parser inserts <html>: observers fire
    insertHtml() {
      document.documentElement = html;
      for (const o of observers) if (o.on) o.fn();
    },
    click(target) {
      const e = { target, prevented: false, preventDefault() { this.prevented = true; } };
      clickHandler?.(e);
      return e;
    },
    observing: () => observers.some((o) => o.on),
  };
}
const toggleButton = { closest: (sel) => (sel === '[data-app-rail-toggle]' ? toggleButton : null) };
const otherLink = { closest: () => null };

test('preload: classes go on <html> as soon as it exists, from the saved choice', () => {
  const p = runPreload({ narrow: true });
  assert.equal(p.html.classList.set.size, 0, 'nothing before <html>');
  p.insertHtml();
  assert.ok(p.html.classList.contains('fd-rail'), 'the toggle is shown');
  assert.ok(p.html.classList.contains('app-rail-narrow'), 'narrow from the setting');
  assert.equal(p.observing(), false, 'the observer is gone after use');
  const w = runPreload({ narrow: false, htmlAtStart: true });
  assert.ok(w.html.classList.contains('fd-rail'));
  assert.ok(!w.html.classList.contains('app-rail-narrow'), 'wide');
});

test('preload: the toggle flips the page at once and tells the app; other clicks are left alone', () => {
  const p = runPreload({ htmlAtStart: true });
  const e = p.click(toggleButton);
  assert.ok(e.prevented);
  assert.ok(p.html.classList.contains('app-rail-narrow'));
  assert.deepEqual(p.sent, [['fire:rail', true]]);
  p.click(toggleButton);
  assert.ok(!p.html.classList.contains('app-rail-narrow'), 'a second press — wide again');
  assert.deepEqual(p.sent.at(-1), ['fire:rail', false]);
  const o = p.click(otherLink);
  assert.equal(o.prevented, false);
  assert.equal(p.sent.length, 2);
});

test('preload: the app’s message (menu, shortcut, another page) changes this page without reload', () => {
  const p = runPreload({ htmlAtStart: true });
  p.handlers['fire:rail']({}, true);
  assert.ok(p.html.classList.contains('app-rail-narrow'));
  p.handlers['fire:rail']({}, false);
  assert.ok(!p.html.classList.contains('app-rail-narrow'));
  p.handlers['fire:rail']({}, 'yes');
  assert.ok(!p.html.classList.contains('app-rail-narrow'), 'only a real true');
  assert.equal(p.sent.length, 0, 'a message from the app is not sent back');
  assert.deepEqual(p.resizes, ['resize', 'resize'], 'overlays placed again after each real flip, not on a repeat');
});

test('preload: a foreign page (a sign-in provider) gets nothing', () => {
  const p = runPreload({ host: 'oauth.telegram.org', narrow: true, htmlAtStart: true });
  assert.equal(p.html.classList.set.size, 0);
  assert.equal(p.handlers['fire:rail'], undefined);
});
