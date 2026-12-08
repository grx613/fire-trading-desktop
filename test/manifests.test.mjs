// Package-manager templates (packaging/) and the release file names.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { artifactNames, listTemplates, render } from '../scripts/manifests.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

test('release file names follow artifactName of electron-builder.yml', () => {
  const yml = fs.readFileSync(path.join(ROOT, 'electron-builder.yml'), 'utf8');
  assert.match(yml, /^artifactName: FiRe-Trading-\$\{version\}-\$\{os\}-\$\{arch\}\.\$\{ext\}$/m);
  const n = artifactNames('1.2.3');
  assert.equal(n.SHA256_MAC_ARM64, 'FiRe-Trading-1.2.3-mac-arm64.dmg');
  assert.equal(n.SHA256_WIN_X64, 'FiRe-Trading-1.2.3-win-x64.exe');
  assert.equal(n.SHA256_DEB_AMD64, 'FiRe-Trading-1.2.3-linux-amd64.deb');
});

test('render fills placeholders and reports the unfilled ones', () => {
  const r = render('v@VERSION@ @SHA256_WIN_X64@ @VERSION@', { VERSION: '0.1.0' });
  assert.equal(r.text, 'v0.1.0 @SHA256_WIN_X64@ 0.1.0');
  assert.deepEqual(r.missing, ['SHA256_WIN_X64']);
});

test('every template is filled completely by a full release', () => {
  const vars = { VERSION: '0.1.0', DATE: '2026-12-05' };
  for (const k of Object.keys(artifactNames('0.1.0'))) vars[k] = 'a'.repeat(64);
  const files = listTemplates();
  let urls = 0;
  for (const want of ['homebrew/fire-trading.rb', 'winget/BotHubFiRe.FiRe.installer.yaml', 'aur/PKGBUILD', 'aur/.SRCINFO', 'flathub/chat.bothub.fire.yml', 'snap/snapcraft.yaml']) {
    assert.ok(files.includes(want), want);
  }
  for (const f of files) {
    const text = fs.readFileSync(path.join(ROOT, 'packaging', f), 'utf8');
    const r = render(text, vars);
    assert.deepEqual(r.missing, [], f);
    // URLs of the release point at the files electron-builder makes
    for (const m of r.text.matchAll(/releases\/download\/v(?:0\.1\.0|#\{version\}|\$\{pkgver\})\/([^\s"')]+)/g)) {
      urls++;
      const name = m[1].replace(/#\{version\}|\$\{pkgver\}/g, '0.1.0').replace(/#\{arch\}/g, 'arm64');
      assert.ok(Object.values(artifactNames('0.1.0')).includes(name), `${f}: ${name}`);
    }
  }
  assert.ok(urls >= 6, `release URLs checked: ${urls}`);
});

test('template paths use "/" on Windows too', () => {
  // Catches the v0.1.0 CI failure on windows-2022: path.relative gave
  // "homebrew\bothub-fire.rb" and the template list did not match
  const posix = listTemplates();
  const relative = path.relative;
  path.relative = path.win32.relative;
  try {
    assert.deepEqual(listTemplates(), posix);
  } finally {
    path.relative = relative;
  }
  assert.ok(posix.includes('homebrew/fire-trading.rb'));
  assert.ok(posix.every((f) => !f.includes('\\')), posix.join(' '));
});

test('templates name no competitor and carry no local paths', () => {
  for (const f of listTemplates()) {
    const text = fs.readFileSync(path.join(ROOT, 'packaging', f), 'utf8');
    assert.doesNotMatch(text, /tradingview|investing\.com|finam/i, f);
    assert.doesNotMatch(text, /\/home\/|\/mnt\//, f);
  }
});
