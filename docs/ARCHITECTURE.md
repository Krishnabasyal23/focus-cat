# Architecture

## Pieces

| File | Runs in | Job |
|---|---|---|
| `extension/timer.js` | imported by the worker and by tests | Pure budget logic. Takes `now` as an argument and never calls `chrome.*`. |
| `extension/config.js` | imported by the worker | All the numbers. |
| `extension/background.js` | MV3 service worker | Source of truth. Listens to browser events, persists state, schedules alarms, closes tabs. |
| `extension/cat.js` | content script on `*.instagram.com` | Draws Miso in a closed shadow DOM and runs the precise warn/pounce timers. |
| `extension/popup.html/js` | toolbar popup | Shows the status (polled every 1 s) and has the snooze button. |
| `demo/cat-demo.html` | any browser | Loads `cat.js` with a fake `chrome.runtime` for visual testing. |

## State (in `chrome.storage.local`, key `focusCatState`)

```js
{
  usedMs: 0,          // time already counted and folded in
  bonusMs: 0,         // extra budget from snoozes (cleared on refill)
  activeSince: null,  // start of the current watching stretch, or the last checkpoint; null = not watching
  activeTabId: null,  // the tab being watched
  lastSeenAt: null,   // when watching last stopped; the 30-min cooldown counts from here
  lastSnoozeAt: null  // for the once-per-hour snooze rule
}
```

The time used at any moment is `usedMs + (now - activeSince)`. Storing a start timestamp instead of a running counter means the count stays right however long the worker sleeps. No timer has to keep running.

## "Is Instagram being looked at?"

The worker re-derives this on every relevant event, and never tracks it incrementally:

1. Screen locked (`chrome.idle.queryState`)? → no.
2. Last-focused browser window not actually focused (another app is in front, or Chrome is minimised)? → no.
3. Active tab of that window on a tracked host? → yes, that tab.

The events that trigger it are `tabs.onActivated`, `tabs.onUpdated` (URL/status), `tabs.onRemoved`, `windows.onFocusChanged`, `idle.onStateChanged`, plus the 1-minute tick. Because the answer is recomputed from scratch, a missed or out-of-order event fixes itself on the next one.

All handlers run through a promise queue (`serial()`), so bursts of events can't interleave their storage read-modify-write.

## Message protocol

| From → to | Message | Meaning |
|---|---|---|
| page → worker | `{type:'hello'}` | The content script just loaded. The reply is a `status` if this tab is being watched, otherwise `pause`. |
| worker → page | `{type:'status', leftMs, warnBeforeMs, phase, ...}` | You're being watched. The page schedules the warning at `leftMs - warnBeforeMs` and the pounce at `leftMs`. |
| worker → page | `{type:'pause'}` | Not being watched any more. The page clears its timers and hides the cat. |
| page → worker | `{type:'pounced'}` | The animation finished, please close me. The worker closes the sender's tab only if `shouldClose()` says the budget is spent. |
| popup → worker | `{type:'getStatus'}` | Returns the `status()` object. |
| popup → worker | `{type:'snooze'}` | Returns `{ok, reason, retryInMs}`. Refused if it comes from a page. |

## Timing

- **Precise pounce:** `setTimeout` in the page. Page timers are precise while the tab is in the foreground, which is the only time the budget is counting.
- **Checkpoint:** a `focus-cat-tick` alarm every minute folds the running time into `usedMs`. On browser start, `recover()` throws away anything after the last checkpoint, so a crash can't count hours of the browser being closed.
- **Backup close:** a `focus-cat-backup` alarm at roughly budget-end + 5 s. Chrome alarms have 30-second granularity since Chrome 120, so it's a safety net, not the main mechanism. It's only re-created when it would otherwise fire too late, because Instagram's in-app navigation fires `onUpdated` constantly.
- **Animation cap:** the pounce waits at most 8 s for its animations. Animations freeze while a tab is hidden (no frames are drawn), and without the cap a pounce that started just before a tab switch would hang.

## Sequence: budget runs out

```
cat.js            background.js                       browser
  │ setTimeout(leftMs) fires
  │ crouch → wiggle → leap → slashes → "Break's over." (≈3.5 s, capped at 8 s)
  │── pounced ─────────▶│
  │                     │ shouldClose(state, now)? yes
  │                     │ stopWatching → save
  │                     │── tabs.remove(sender.tab.id) ─▶ tab closes
  │                     │ evaluate(): is the next active tab Instagram too?
  │                     │  yes → it gets status(phase: pounce) → cat pounces after 1.4 s
```

## v2 sketch (not built)

A desktop overlay app (Electron: frameless, transparent, `alwaysOnTop`, `setIgnoreMouseEvents(true, {forward:true})`) runs a WebSocket server on `127.0.0.1`. The worker would forward its `status` messages there. Chrome 116+ lets service workers keep a WebSocket alive while it's active. The desktop cat walks to the browser, and the extension still performs the close, so the blocker never depends on the desktop app running.
