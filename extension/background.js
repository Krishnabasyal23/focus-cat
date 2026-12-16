// Service worker: the single source of truth for the break budget.
//
// MV3 workers are killed after ~30s idle, so nothing important lives in memory.
// Every event re-derives "is an Instagram tab being looked at right now?" from the
// browser and folds the answer into the persisted state (see timer.js).
import * as T from './timer.js';
import { matchPatterns, SETTINGS_KEY, withDefaults } from './settings.js';

const KEY = 'focusCatState';
const TICK = 'focus-cat-tick';     // 1-minute checkpoint while watching
const BACKUP = 'focus-cat-backup'; // closes the tab if the content script never asks
const SCRIPT_ID = 'focus-cat';

async function loadConfig() {
  const { [SETTINGS_KEY]: saved } = await chrome.storage.local.get(SETTINGS_KEY);
  return withDefaults(saved);
}
let configP = loadConfig();

// The cat is injected only on tracked sites, so the content script is registered from settings.
async function registerCat() {
  const matches = matchPatterns((await configP).trackedHosts);
  await chrome.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] }).catch(() => {});
  await chrome.scripting.registerContentScripts([
    { id: SCRIPT_ID, matches, js: ['cat.js'], runAt: 'document_idle' },
  ]);
}

// Events arrive in bursts (tab switch = onActivated + onFocusChanged + onUpdated).
// Run handlers one at a time so two read-modify-writes on storage can't interleave.
let queue = Promise.resolve();
function serial(fn) {
  const run = queue.then(fn);
  queue = run.catch((err) => console.error('[focus-cat]', err));
  return run;
}
function fire(fn) {
  serial(fn).catch(() => {}); // already logged by the queue
}

async function load() {
  const { [KEY]: state } = await chrome.storage.local.get(KEY);
  return state ?? T.emptyState();
}

async function save(state) {
  await chrome.storage.local.set({ [KEY]: state });
}

function tell(tabId, msg) {
  // Fails harmlessly if the content script hasn't loaded yet; it says hello when it does.
  chrome.tabs.sendMessage(tabId, msg).catch(() => {});
}

function statusMessage(state, now, cfg) {
  return { type: 'status', ...T.status(state, now, cfg), pounceStyle: cfg.pounceStyle, catLook: cfg.catLook };
}

// The tab counts only if it's the active tab of the focused window and the screen is unlocked.
// Without host access to a site, tab.url is undefined, so only tracked sites can match.
async function watchedTab(cfg) {
  if ((await chrome.idle.queryState(60)) === 'locked') return null;
  let win;
  try {
    win = await chrome.windows.getLastFocused();
  } catch {
    return null; // no windows open
  }
  if (!win?.focused) return null;
  const [tab] = await chrome.tabs.query({ active: true, windowId: win.id });
  return tab && T.isTrackedUrl(tab.url, cfg.trackedHosts) ? tab : null;
}

async function scheduleAlarms(state, now, cfg) {
  if (state.activeSince == null) {
    await chrome.alarms.clear(TICK);
    await chrome.alarms.clear(BACKUP);
    return;
  }
  if (!(await chrome.alarms.get(TICK))) {
    await chrome.alarms.create(TICK, { periodInMinutes: 1 });
  }
  // Instagram fires tab updates on every in-app navigation, so this runs often. Re-creating
  // the alarm each time would keep pushing it into the future (Chrome clamps `when` to at
  // least 30s away). Keep an existing one unless it would fire too late; firing early is
  // harmless because onBackup re-checks the budget.
  const { leftMs } = T.status(state, now, cfg);
  const when = now + leftMs + cfg.backupCloseDelayMs;
  const existing = await chrome.alarms.get(BACKUP);
  if (existing && existing.scheduledTime <= Math.max(when, now) + 31 * 1000) return;
  await chrome.alarms.create(BACKUP, { when });
}

async function evaluate() {
  const cfg = await configP;
  const now = Date.now();
  const prev = await load();
  const tab = await watchedTab(cfg);
  const next = tab
    ? T.startWatching(prev, tab.id, now, cfg)
    : T.stopWatching(prev, now);
  await save(next);

  if (prev.activeTabId != null && prev.activeTabId !== next.activeTabId) {
    tell(prev.activeTabId, { type: 'pause' });
  }
  if (tab) tell(tab.id, statusMessage(next, now, cfg));
  await scheduleAlarms(next, now, cfg);
}

async function closeTab(tabId) {
  await save(T.stopWatching(await load(), Date.now()));
  await chrome.tabs.remove(tabId).catch(() => {}); // already gone is fine
  await evaluate(); // the next active tab might be Instagram too
}

async function onTick() {
  await save(T.checkpoint(await load(), Date.now()));
  await evaluate(); // also catches anything an event missed
}

async function onBackup() {
  const s = await load();
  const cfg = await configP;
  if (s.activeTabId != null && T.shouldClose(s, Date.now(), cfg)) {
    await closeTab(s.activeTabId);
  } else {
    await evaluate();
  }
}

async function handleMessage(msg, sender) {
  const cfg = await configP;
  const fromPage = sender.tab != null; // content script vs. our own popup
  switch (msg?.type) {
    case 'hello': {
      // A content script just loaded. Only the watched tab gets a live countdown.
      await evaluate();
      const s = await load();
      return sender.tab?.id === s.activeTabId ? statusMessage(s, Date.now(), cfg) : { type: 'pause' };
    }
    case 'pounced': {
      // The animation finished. Close the sender's tab only if the budget really is spent,
      // so a stray or early message can never close anything.
      if (!fromPage) return { closed: false };
      if (!T.shouldClose(await load(), Date.now(), cfg)) return { closed: false };
      await closeTab(sender.tab.id);
      return { closed: true };
    }
    case 'getStatus':
      return T.status(await load(), Date.now(), cfg);
    case 'snooze': {
      if (fromPage) return { ok: false, reason: 'popup-only' };
      const now = Date.now();
      const r = T.snooze(await load(), now, cfg);
      if (r.ok) {
        await save(r.state);
        await evaluate(); // reschedules the cat on the open tab
      }
      return { ok: r.ok, reason: r.reason, retryInMs: r.retryInMs };
    }
    default:
      return { error: 'unknown message' };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  serial(() => handleMessage(msg, sender)).then(
    sendResponse,
    (err) => sendResponse({ error: String(err) }),
  );
  return true; // respond asynchronously
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === TICK) fire(onTick);
  else if (alarm.name === BACKUP) fire(onBackup);
});

chrome.tabs.onActivated.addListener(() => fire(evaluate));
chrome.tabs.onRemoved.addListener(() => fire(evaluate));
chrome.tabs.onUpdated.addListener((_id, info) => {
  // Without host access to the new site, info.url is missing, but status still changes.
  if (info.url || info.status) fire(evaluate);
});
chrome.windows.onFocusChanged.addListener(() => fire(evaluate));
chrome.idle.onStateChanged.addListener(() => fire(evaluate));

chrome.storage.onChanged.addListener((changes, area) => {
  const change = changes[SETTINGS_KEY];
  if (area !== 'local' || !change) return;
  fire(async () => {
    configP = Promise.resolve(withDefaults(change.newValue));
    // Only a change of sites needs the cat re-registered; times, style and look don't.
    const hosts = (v) => JSON.stringify(withDefaults(v).trackedHosts);
    if (hosts(change.oldValue) !== hosts(change.newValue)) await registerCat();
    await evaluate(); // the current tab may have just become tracked or untracked
  });
});

chrome.runtime.onInstalled.addListener(() =>
  fire(async () => {
    await registerCat();
    await evaluate();
  }),
);
chrome.runtime.onStartup.addListener(() =>
  fire(async () => {
    // A fresh browser session: any running stretch is left over from a crash or hard quit.
    await save(T.recover(await load()));
    await evaluate();
  }),
);
