// Pure budget logic. No chrome.* calls and no Date.now(): callers pass `now` in,
// so every function here is deterministic and unit-testable.
//
// State shape (persisted as-is in chrome.storage.local):
//   usedMs       time already counted and folded in
//   bonusMs      extra budget granted by snoozes
//   activeSince  timestamp the current watching stretch started (or last checkpoint), null if not watching
//   activeTabId  the tab being watched, null if not watching
//   lastSeenAt   when watching last stopped; the cooldown is measured from here
//   lastSnoozeAt when the last snooze was granted

export function emptyState() {
  return {
    usedMs: 0,
    bonusMs: 0,
    activeSince: null,
    activeTabId: null,
    lastSeenAt: null,
    lastSnoozeAt: null,
  };
}

export function isTrackedUrl(url, hosts) {
  let host;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    host = parsed.hostname;
  } catch {
    return false;
  }
  return hosts.some((h) => host === h || host.endsWith('.' + h));
}

export function usedAt(state, now) {
  const running = state.activeSince == null ? 0 : Math.max(0, now - state.activeSince);
  return state.usedMs + running;
}

export function limitOf(state, cfg) {
  return cfg.limitMs + state.bonusMs;
}

// Refill the budget once we've stayed away for the cooldown. Never refills mid-stretch.
export function refresh(state, now, cfg) {
  if (state.activeSince != null || state.lastSeenAt == null) return state;
  if (now - state.lastSeenAt < cfg.cooldownMs) return state;
  return { ...state, usedMs: 0, bonusMs: 0, lastSeenAt: null };
}

export function startWatching(state, tabId, now, cfg) {
  if (state.activeSince != null) {
    // Hopping between two tracked tabs is one continuous stretch.
    return state.activeTabId === tabId ? state : { ...state, activeTabId: tabId };
  }
  return { ...refresh(state, now, cfg), activeSince: now, activeTabId: tabId };
}

export function stopWatching(state, now) {
  if (state.activeSince == null) return state;
  return {
    ...state,
    usedMs: usedAt(state, now),
    activeSince: null,
    activeTabId: null,
    lastSeenAt: now,
  };
}

// Fold the running stretch into usedMs. Called every minute so a crash loses at most that much.
export function checkpoint(state, now) {
  if (state.activeSince == null) return state;
  return { ...state, usedMs: usedAt(state, now), activeSince: now };
}

// On browser start, a non-null activeSince is left over from a crash or a hard quit.
// Trust nothing after the last checkpoint: that's the last moment we know we were watching.
export function recover(state) {
  if (state.activeSince == null) return state;
  return { ...state, activeSince: null, activeTabId: null, lastSeenAt: state.activeSince };
}

export function status(state, now, cfg) {
  const s = refresh(state, now, cfg);
  const usedMs = usedAt(s, now);
  const limitMs = limitOf(s, cfg);
  const leftMs = Math.max(0, limitMs - usedMs);
  const phase = leftMs === 0 ? 'pounce' : leftMs <= cfg.warnBeforeMs ? 'warn' : 'ok';
  const watching = s.activeSince != null;
  const refillInMs =
    !watching && s.lastSeenAt != null && usedMs > 0
      ? Math.max(0, s.lastSeenAt + cfg.cooldownMs - now)
      : null;
  const snoozeInMs =
    s.lastSnoozeAt == null ? 0 : Math.max(0, s.lastSnoozeAt + cfg.snoozeEveryMs - now);
  return {
    usedMs,
    limitMs,
    leftMs,
    warnBeforeMs: cfg.warnBeforeMs,
    phase,
    watching,
    refillInMs,
    snoozeInMs,
    canSnooze: phase !== 'ok' && snoozeInMs === 0,
  };
}

// Returns { state, ok, reason? }. A snooze is only useful once the warning has started.
export function snooze(state, now, cfg) {
  const st = status(state, now, cfg);
  if (st.phase === 'ok') return { state, ok: false, reason: 'not-needed' };
  if (st.snoozeInMs > 0) return { state, ok: false, reason: 'cooldown', retryInMs: st.snoozeInMs };
  const s = refresh(state, now, cfg);
  return { state: { ...s, bonusMs: s.bonusMs + cfg.snoozeMs, lastSnoozeAt: now }, ok: true };
}

// The content script asks to be closed after its pounce animation. Only honour it if the
// budget really is spent (with a little grace for timer drift between page and worker).
// Only the 'close' style ever closes a tab; 'cover' and 'sign' block the page instead.
export function shouldClose(state, now, cfg) {
  return cfg.pounceStyle === 'close' && usedAt(state, now) >= limitOf(state, cfg) - cfg.closeGraceMs;
}
