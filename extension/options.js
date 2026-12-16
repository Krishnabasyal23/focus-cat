// Options page: edits the sites and times. The worker picks changes up via storage.onChanged.
import { CONFIG } from './config.js';
import { parseSettings, matchPatterns } from './settings.js';

const KEY = 'focusCatSettings';
const MIN = 60 * 1000;
const $ = (id) => document.getElementById(id);

function say(text, kind) {
  $('msg').textContent = text;
  $('msg').className = kind;
}

async function fill() {
  const { [KEY]: saved } = await chrome.storage.local.get(KEY);
  const cfg = { ...CONFIG, ...saved };
  $('hosts').value = cfg.trackedHosts.join('\n');
  $('limit').value = cfg.limitMs / MIN;
  $('warn').value = cfg.warnBeforeMs / MIN;
  $('cooldown').value = cfg.cooldownMs / MIN;
  $('style').value = cfg.pounceStyle;
  $('cat').value = cfg.catLook;
}

$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  const { settings, errors } = parseSettings({
    hosts: $('hosts').value,
    limitMin: $('limit').value,
    warnMin: $('warn').value,
    cooldownMin: $('cooldown').value,
    pounceStyle: $('style').value,
    catLook: $('cat').value,
  });
  if (errors) return say(errors.join('\n'), 'error');
  say('', '');

  // Must be called straight from the click, before any await, or Chrome refuses the prompt.
  chrome.permissions.request({ origins: matchPatterns(settings.trackedHosts) }).then(async (granted) => {
    if (!granted) return say('Focus Cat needs access to those sites to see when you are on them.', 'error');
    const { [KEY]: old } = await chrome.storage.local.get(KEY);
    await chrome.storage.local.set({ [KEY]: settings });
    // Give back access to sites that were dropped (the built-in Instagram access can't be removed).
    const dropped = (old?.trackedHosts ?? []).filter((h) => !settings.trackedHosts.includes(h));
    if (dropped.length) await chrome.permissions.remove({ origins: matchPatterns(dropped) }).catch(() => {});
    say('Saved. Reload any tab that is already open on a new site.', 'ok');
  }, (err) => say(`Could not save: ${err.message}`, 'error'));
});

fill();
