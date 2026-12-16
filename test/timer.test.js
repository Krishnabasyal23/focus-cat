import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyState, isTrackedUrl, usedAt, startWatching, stopWatching,
  checkpoint, recover, status, snooze, shouldClose,
} from '../extension/timer.js';

const MIN = 60 * 1000;
const cfg = {
  trackedHosts: ['instagram.com'],
  limitMs: 10 * MIN,
  warnBeforeMs: 2 * MIN,
  cooldownMs: 30 * MIN,
  snoozeMs: 5 * MIN,
  snoozeEveryMs: 60 * MIN,
  backupCloseDelayMs: 5000,
  closeGraceMs: 1500,
  pounceStyle: 'close',
};
const T0 = 1_000_000_000_000;

// Watch tab 1 from `from` to `to`, starting from `state`.
function watch(state, from, to, tabId = 1) {
  return stopWatching(startWatching(state, tabId, from, cfg), to);
}

test('matches instagram and its subdomains only', () => {
  const h = cfg.trackedHosts;
  assert.equal(isTrackedUrl('https://www.instagram.com/reels/', h), true);
  assert.equal(isTrackedUrl('https://instagram.com/', h), true);
  assert.equal(isTrackedUrl('https://help.instagram.com/x', h), true);
  assert.equal(isTrackedUrl('https://notinstagram.com/', h), false);
  assert.equal(isTrackedUrl('https://instagram.com.evil.example/', h), false);
  assert.equal(isTrackedUrl('chrome://newtab/', h), false);
  assert.equal(isTrackedUrl('not a url', h), false);
  assert.equal(isTrackedUrl(undefined, h), false);
});

test('only time between start and stop counts (AC1)', () => {
  let s = startWatching(emptyState(), 1, T0, cfg);
  assert.equal(usedAt(s, T0 + 3 * MIN), 3 * MIN);
  s = stopWatching(s, T0 + 3 * MIN);
  // Time passing while not watching adds nothing.
  assert.equal(usedAt(s, T0 + 20 * MIN), 3 * MIN);
});

test('starting twice does not restart the stretch', () => {
  const a = startWatching(emptyState(), 1, T0, cfg);
  const b = startWatching(a, 1, T0 + MIN, cfg);
  assert.equal(b.activeSince, T0);
});

test('hopping between two tracked tabs keeps counting', () => {
  let s = startWatching(emptyState(), 1, T0, cfg);
  s = startWatching(s, 2, T0 + 2 * MIN, cfg);
  assert.equal(s.activeTabId, 2);
  assert.equal(s.activeSince, T0);
  assert.equal(usedAt(s, T0 + 5 * MIN), 5 * MIN);
});

test('phase is ok, then warn, then pounce (AC2, AC3)', () => {
  const s = startWatching(emptyState(), 1, T0, cfg);
  assert.equal(status(s, T0 + 7 * MIN, cfg).phase, 'ok');
  assert.equal(status(s, T0 + 8 * MIN, cfg).phase, 'warn');
  assert.equal(status(s, T0 + 10 * MIN - 1, cfg).phase, 'warn');
  assert.equal(status(s, T0 + 10 * MIN, cfg).phase, 'pounce');
  assert.equal(status(s, T0 + 10 * MIN, cfg).leftMs, 0);
});

test('reopening within the cooldown keeps used time (AC4)', () => {
  let s = watch(emptyState(), T0, T0 + 10 * MIN); // spent the whole budget
  s = startWatching(s, 5, T0 + 20 * MIN, cfg);   // back 10 min later, new tab
  assert.equal(status(s, T0 + 20 * MIN, cfg).phase, 'pounce');
});

test('budget refills after staying away for the cooldown (AC4)', () => {
  let s = watch(emptyState(), T0, T0 + 9 * MIN);
  assert.equal(status(s, T0 + 9 * MIN + 30 * MIN - 1, cfg).usedMs, 9 * MIN);
  assert.equal(status(s, T0 + 9 * MIN + 30 * MIN, cfg).usedMs, 0);
  s = startWatching(s, 1, T0 + 40 * MIN, cfg);
  assert.equal(usedAt(s, T0 + 41 * MIN), 1 * MIN);
});

test('popup shows when the budget refills', () => {
  const s = watch(emptyState(), T0, T0 + 4 * MIN);
  assert.equal(status(s, T0 + 14 * MIN, cfg).refillInMs, 20 * MIN);
  assert.equal(status(emptyState(), T0, cfg).refillInMs, null);
  assert.equal(status(startWatching(s, 1, T0 + 5 * MIN, cfg), T0 + 5 * MIN, cfg).refillInMs, null);
});

test('checkpoint keeps the total and moves activeSince forward (AC6)', () => {
  let s = startWatching(emptyState(), 1, T0, cfg);
  s = checkpoint(s, T0 + MIN);
  assert.equal(s.usedMs, MIN);
  assert.equal(s.activeSince, T0 + MIN);
  assert.equal(usedAt(s, T0 + 3 * MIN), 3 * MIN);
});

test('recover after a crash drops only time since the last checkpoint (AC6)', () => {
  let s = startWatching(emptyState(), 1, T0, cfg);
  s = checkpoint(s, T0 + 4 * MIN);
  // Browser died at T0+4.5min and was reopened two hours later.
  s = recover(s);
  assert.equal(s.activeSince, null);
  assert.equal(usedAt(s, T0 + 120 * MIN), 4 * MIN);
  assert.equal(s.lastSeenAt, T0 + 4 * MIN);
});

test('snooze is refused before the warning starts', () => {
  const s = startWatching(emptyState(), 1, T0, cfg);
  const r = snooze(s, T0 + MIN, cfg);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'not-needed');
});

test('snooze adds five minutes, then is limited to once per hour (AC5)', () => {
  let s = watch(emptyState(), T0, T0 + 10 * MIN);
  let r = snooze(s, T0 + 10 * MIN, cfg);
  assert.equal(r.ok, true);
  s = r.state;
  assert.equal(status(s, T0 + 10 * MIN, cfg).leftMs, 5 * MIN);

  s = watch(s, T0 + 11 * MIN, T0 + 16 * MIN); // used the extra five
  r = snooze(s, T0 + 16 * MIN, cfg);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'cooldown');
  assert.equal(r.retryInMs, 54 * MIN);
  assert.equal(status(s, T0 + 16 * MIN, cfg).canSnooze, false);
});

test('snooze bonus is cleared when the budget refills', () => {
  let s = watch(emptyState(), T0, T0 + 10 * MIN);
  s = snooze(s, T0 + 10 * MIN, cfg).state;
  assert.equal(status(s, T0 + 10 * MIN + 30 * MIN, cfg).limitMs, 10 * MIN);
});

test('close request is honoured only when the budget is really spent', () => {
  const s = startWatching(emptyState(), 1, T0, cfg);
  assert.equal(shouldClose(s, T0 + 5 * MIN, cfg), false);
  assert.equal(shouldClose(s, T0 + 10 * MIN - 1000, cfg), true); // within grace
  assert.equal(shouldClose(s, T0 + 10 * MIN, cfg), true);
  assert.equal(shouldClose(s, T0 + 10 * MIN, { ...cfg, pounceStyle: 'sign' }), false); // blocking styles never close
});
