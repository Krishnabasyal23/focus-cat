// Pure parsing for the options page. No chrome.* calls, so it is unit-tested.
import { CONFIG, MIN } from './config.js';

export const SETTINGS_KEY = 'focusCatSettings'; // chrome.storage.local key written by the options page

// Saved settings layered over the defaults in config.js.
export const withDefaults = (saved) => ({ ...CONFIG, ...saved });
const HOST_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)*$/;
const POUNCE_STYLES = ['close', 'cover', 'sign'];
const CAT_LOOKS = ['black', 'orange', 'grey', 'white', 'sphynx'];
const IP_RE = /^\d{1,3}(\.\d{1,3}){3}$/;

// Accepts "tiktok.com", "www.tiktok.com" or a pasted URL. Returns a bare hostname or null.
export function parseHost(line) {
  let s = line.trim().toLowerCase();
  if (!s) return null;
  if (!s.includes('://')) s = 'http://' + s;
  let host;
  try {
    host = new URL(s).hostname;
  } catch {
    return null;
  }
  host = host.replace(/^www\./, '');
  if (host.length > 253 || !HOST_RE.test(host)) return null;
  if (!host.includes('.') && host !== 'localhost') return null;
  return host;
}

// Match patterns for content scripts and permissions. Ports are ignored by Chrome's matching.
// Must agree with timer.js isTrackedUrl (exact host or any subdomain).
export function matchPatterns(hosts) {
  return hosts.flatMap((h) =>
    h === 'localhost' || IP_RE.test(h) ? [`*://${h}/*`] : [`*://${h}/*`, `*://*.${h}/*`],
  );
}

// form: { hosts: string (one per line), limitMin, warnMin, cooldownMin, pounceStyle } as typed.
// Returns { settings } in the CONFIG shape, or { errors: [...] }.
export function parseSettings(form) {
  const errors = [];
  const hosts = [];
  for (const line of String(form.hosts ?? '').split(/[\n,]/)) {
    if (!line.trim()) continue;
    const h = parseHost(line);
    if (!h) errors.push(`"${line.trim()}" is not a site name.`);
    else if (!hosts.includes(h)) hosts.push(h);
  }
  if (!hosts.length && !errors.length) errors.push('Add at least one site.');

  const limit = Number(form.limitMin);
  const warn = Number(form.warnMin);
  const cooldown = Number(form.cooldownMin);
  if (!(limit > 0 && limit <= 24 * 60)) errors.push('Budget must be between 0 and 1440 minutes.');
  if (!(warn >= 0 && warn < limit)) errors.push('Warning must be at least 0 and less than the budget.');
  if (!(cooldown > 0 && cooldown <= 24 * 60)) errors.push('Refill time must be between 0 and 1440 minutes.');

  const pounceStyle = form.pounceStyle ?? 'close';
  if (!POUNCE_STYLES.includes(pounceStyle)) errors.push('Pick what happens when time is up.');
  const catLook = form.catLook ?? 'black';
  if (!CAT_LOOKS.includes(catLook)) errors.push('Pick a cat.');

  if (errors.length) return { errors };
  return {
    settings: {
      trackedHosts: hosts,
      limitMs: Math.round(limit * MIN),
      warnBeforeMs: Math.round(warn * MIN),
      cooldownMs: Math.round(cooldown * MIN),
      pounceStyle,
      catLook,
    },
  };
}
