// Icons of the app: the same as the site's (web app manifest). In the site
// repository they are copied from ../public; in the standalone repository they
// are already in assets/ and build-res/ (the export puts them there).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
// Only inside the site repository (desktop/ next to public/); a standalone
// checkout keeps its own copies in assets/
const site = path.basename(root) === 'desktop' ? path.join(root, '..', 'public') : null;
const FILES = ['icon-512.png', 'icon-192.png', 'favicon-32.png'];

export function prepareAssets(from = site, to = root) {
  fs.mkdirSync(path.join(to, 'assets'), { recursive: true });
  fs.mkdirSync(path.join(to, 'build-res'), { recursive: true });
  if (from && fs.existsSync(path.join(from, 'icon-512.png'))) {
    for (const f of FILES) fs.copyFileSync(path.join(from, f), path.join(to, 'assets', f));
  }
  for (const f of FILES) if (!fs.existsSync(path.join(to, 'assets', f))) throw new Error(`no icon assets/${f}`);
  // electron-builder makes .icns / .ico / Linux sizes from one 512×512 picture
  fs.copyFileSync(path.join(to, 'assets', 'icon-512.png'), path.join(to, 'build-res', 'icon.png'));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) prepareAssets();
