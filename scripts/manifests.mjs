// Fills the package-manager templates in packaging/ (Homebrew, winget, AUR,
// Flathub, Snap) with the version, the date and the SHA-256 of the release
// files. Nothing is submitted anywhere: the result is a folder for the
// maintainer (README, "Package managers").
//
//   node scripts/manifests.mjs --dir <folder with the release files> --out <folder> [--partial]
//
// Without --partial a missing release file is an error (a manifest with a
// placeholder instead of a checksum must not reach a store).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Release file names — the same pattern as artifactName in electron-builder.yml. */
export function artifactNames(version) {
  const n = (os, arch, ext) => `FiRe-Trading-${version}-${os}-${arch}.${ext}`;
  return {
    SHA256_MAC_ARM64: n('mac', 'arm64', 'dmg'),
    SHA256_MAC_X64: n('mac', 'x64', 'dmg'),
    SHA256_WIN_X64: n('win', 'x64', 'exe'),
    SHA256_DEB_AMD64: n('linux', 'amd64', 'deb'),
    SHA256_APPIMAGE_X64: n('linux', 'x86_64', 'AppImage'),
    SHA256_RPM_X64: n('linux', 'x86_64', 'rpm'),
  };
}

/** Replaces @NAME@ with vars.NAME; returns the text and the names left unfilled. */
export function render(text, vars) {
  const missing = new Set();
  const out = text.replace(/@([A-Z0-9_]+)@/g, (m, k) => {
    if (vars[k] != null && vars[k] !== '') return String(vars[k]);
    missing.add(k);
    return m;
  });
  return { text: out, missing: [...missing] };
}

/**
 * Template paths relative to dir, always with "/" (not path.relative: on Windows
 * that gives "homebrew\bothub-fire.rb" and the v0.1.0 CI build failed on it).
 */
export function listTemplates(dir = path.join(ROOT, 'packaging')) {
  const out = [];
  const walk = (d, rel) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), r);
      else out.push(r);
    }
  };
  walk(dir, '');
  return out.sort();
}

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function main() {
  const args = process.argv.slice(2);
  const opt = (k) => {
    const i = args.indexOf(k);
    return i >= 0 ? args[i + 1] : null;
  };
  const dir = path.resolve(opt('--dir') || path.join(ROOT, 'dist'));
  const out = path.resolve(opt('--out') || path.join(ROOT, 'dist', 'packaging'));
  const partial = args.includes('--partial');
  const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
  const vars = { VERSION: version, DATE: new Date().toISOString().slice(0, 10) };
  for (const [k, name] of Object.entries(artifactNames(version))) {
    const f = path.join(dir, name);
    if (fs.existsSync(f)) vars[k] = sha256(f);
  }
  const src = path.join(ROOT, 'packaging');
  const left = new Set();
  for (const rel of listTemplates(src)) {
    const { text, missing } = render(fs.readFileSync(path.join(src, rel), 'utf8'), vars);
    for (const m of missing) left.add(`${m} (${rel})`);
    fs.mkdirSync(path.dirname(path.join(out, rel)), { recursive: true });
    fs.writeFileSync(path.join(out, rel), text);
  }
  // Snap takes its icon from the project folder
  fs.copyFileSync(path.join(ROOT, 'assets', 'icon-512.png'), path.join(out, 'snap', 'bothub-fire.png'));
  console.log(`manifests ${version} → ${out}`);
  if (left.size) {
    console[partial ? 'warn' : 'error'](`not filled: ${[...left].join(', ')}`);
    if (!partial) process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
