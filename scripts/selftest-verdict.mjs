// The verdict on the self-test of a built app (FIRE_DESKTOP_SELFTEST=<file.json>,
// src/main.js runSelftest): every platform of a release checks the file it built
// before anything goes to the draft release (ci/release.yml; Linux — test/smoke-linux.mjs).
//
//   node scripts/selftest-verdict.mjs <selftest.json> <version>   # exit 0 — passed
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

/** → { ok, why } — the app opened the terminal of our site in app mode, as this version. */
export function selftestVerdict(res, version) {
  if (!res || typeof res !== 'object') return { ok: false, why: 'no report: the app did not start or did not finish' };
  if (res.ok !== true) return { ok: false, why: `the app says not ok${res.error ? `: ${res.error}` : ''}` };
  if (!/^https:\/\/fire\.bothub\.(?:chat|ru)\/(?:ru|en|es|fr)\/app\/desktop\/trading(?:[?#]|$)/.test(String(res.url || ''))) return { ok: false, why: `not the terminal: ${res.url}` };
  const esc = String(version).replace(/[.]/g, '\\.');
  if (!new RegExp(`FiReDesktop/${esc}(?:\\s|$)`).test(String(res.ua || ''))) return { ok: false, why: `not version ${version}: ${res.ua}` };
  return { ok: true, why: '' };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [file, version] = process.argv.slice(2);
  let res = null;
  try {
    res = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {}
  if (res) console.log(JSON.stringify(res, null, 2));
  const v = selftestVerdict(res, version);
  console.log(v.ok ? `self-test passed (${version})` : `self-test FAILED: ${v.why}`);
  process.exit(v.ok ? 0 : 1);
}
