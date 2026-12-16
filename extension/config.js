// All tunable numbers live here. Reload the extension after changing them.
export const MIN = 60 * 1000;

export const CONFIG = {
  // A hostname matches if it equals an entry or is a subdomain of it.
  trackedHosts: ['instagram.com'],

  limitMs: 10 * MIN,        // break budget
  warnBeforeMs: 2 * MIN,    // cat peeks in when this much is left
  cooldownMs: 30 * MIN,     // stay away this long and the budget refills
  // What happens when time is up: 'close' the tab, 'cover' it with a giant cat,
  // or 'sign' (Miso blocks the page holding a "Time to lock in" sign).
  pounceStyle: 'close',
  catLook: 'black',         // black, orange, grey, white or sphynx

  snoozeMs: 5 * MIN,        // "5 more minutes"
  snoozeEveryMs: 60 * MIN,  // at most one snooze per this long

  // If the tab is still open this long after the budget ran out, the worker closes it itself.
  backupCloseDelayMs: 5 * 1000,
  // How early the content script may ask to be closed (its timer and ours drift slightly).
  closeGraceMs: 1500,
};
