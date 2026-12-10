// The «Update to X» button at the bottom of the section rail, like Telegram
// Desktop (README, «Обновления — одной кнопкой» → «Кнопка на полосе разделов»).
// The rail is the site's markup: the site draws an empty hidden slot
// ([data-app-update], lib/app-rail.js), the app fills and shows it through the
// preload. This file is what the main process sends (buttonState); the
// sandboxed preload cannot import it and checks the message on its own side.
import { t } from './i18n.js';

export const LANGS = ['ru', 'en', 'es', 'fr'];
const VERSION_RE = /^\d{1,4}\.\d{1,4}\.\d{1,6}(?:-[0-9A-Za-z.-]{1,20})?$/;

/**
 * The button from the update state of main.js: null — nothing to show (no new
 * version, or it is still downloading); `ready` — downloaded, a press restarts
 * into it; `manual` — the app cannot update itself here (disk image,
 * «Downloads», no write access), a press opens the releases page. Texts in all
 * four languages: the page picks its own (the site's language may differ from
 * the app menu's).
 */
export function buttonState(update) {
  const kind = update?.ready ? 'ready' : update?.manual ? 'manual' : null;
  if (!kind) return null;
  const v = String(kind === 'ready' ? update.ready : update.manual);
  if (!VERSION_RE.test(v)) return null;
  const short = kind === 'ready' ? 'updateShort' : 'downloadShort';
  const long = kind === 'ready' ? 'updateTo' : 'downloadVersion';
  const labels = {};
  for (const l of LANGS) labels[l] = { short: t(l, short), title: t(l, long, { v }) };
  return { kind, v, labels };
}
