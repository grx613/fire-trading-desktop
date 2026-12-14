// Every platform of a release checks the file it built (ci/release.yml): the verdict
// on the app's self-test. Catches: 0.1.8 went to a draft with Windows never started
// (14.12.2026) — the mac self-test was the only one and did not stop the release.
import test from 'node:test';
import assert from 'node:assert/strict';
import { selftestVerdict } from '../scripts/selftest-verdict.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { relangAppUrl, LAUNCH_TIMEOUT, homeDirs } from './e2e-harness.mjs';

const good = { ok: true, url: 'https://fire.bothub.chat/en/app/desktop/trading?s=US:AAPL', ua: 'Mozilla/5.0 Chrome/156 Electron/45.6.1 Safari/537.36 FiReDesktop/0.1.8' };

test('self-test: terminal of our site, this version — passes', () => {
  assert.equal(selftestVerdict(good, '0.1.8').ok, true);
  assert.equal(selftestVerdict({ ...good, url: 'https://fire.bothub.ru/ru/app/desktop/trading' }, '0.1.8').ok, true);
});

test('self-test: no report, not ok, wrong page or version — fails', () => {
  assert.equal(selftestVerdict(null, '0.1.8').ok, false);
  assert.equal(selftestVerdict({ ...good, ok: false, error: 'timeout' }, '0.1.8').ok, false);
  assert.equal(selftestVerdict({ ...good, url: 'https://fire.bothub.chat/en/login' }, '0.1.8').ok, false);
  assert.equal(selftestVerdict({ ...good, url: 'https://evil.example/en/app/desktop/trading' }, '0.1.8').ok, false);
  assert.equal(selftestVerdict(good, '0.1.9').ok, false);
  assert.equal(selftestVerdict({ ...good, ua: good.ua.replace('0.1.8', '0.1.80') }, '0.1.8').ok, false);
});

test('e2e harness: the app is switched to the test language; launch waits long enough', () => {
  // Catches: on macOS and Windows CI the app opened /en/… (the system language),
  // the fake site knows /ru/… only — «the terminal opened» timed out (14.12.2026)
  assert.equal(relangAppUrl('https://fire.bothub.chat/en/app/desktop/trading?s=US:AAPL', 'ru'), 'https://fire.bothub.chat/ru/app/desktop/trading?s=US:AAPL');
  assert.equal(relangAppUrl('https://fire.bothub.chat/ru/app/desktop/trading', 'ru'), null);
  assert.equal(relangAppUrl('https://fire.bothub.chat/en/login', 'ru'), null);
  // windows-2022: electron.launch timed out at 60 s twice (14.12.2026)
  assert.ok(LAUNCH_TIMEOUT >= 180_000);
});

test('e2e harness: the private home has the folders the app needs on every OS', () => {
  // Catches: APPDATA pointed at a folder that did not exist — Electron on Windows
  // threw «Failed to get 'appData' path» and electron.launch waited in vain (14.12.2026)
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'fire-home-test-'));
  try {
    const d = homeDirs(home);
    for (const k of ['APPDATA', 'LOCALAPPDATA', 'XDG_CONFIG_HOME']) assert.ok(fs.statSync(d[k]).isDirectory(), k);
    assert.equal(d.HOME, home);
    assert.equal(d.USERPROFILE, home);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
