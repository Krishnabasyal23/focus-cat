# Testing

## Automated

```bash
npm test
```

There are 20 `node:test` cases. The ones in `test/timer.test.js` cover the budget logic: host matching, what counts as watching, the ok/warn/pounce boundaries, keeping time on reopen, refilling after the cooldown, checkpoint and crash recovery, the snooze rules, and the guard on close requests. Each test that maps to an acceptance criterion in `SPEC.md` has the AC number in its name.

## Browser tests

`test/e2e` drives a real browser with the unpacked extension through Playwright. A made-up feed stands in for instagram.com, so no real site is opened.

- `close.mjs`: the options page, the tab closing when the budget runs out, and closing again on reopening.
- `block.mjs`: the cover and sign styles block the page and lift after the refill.
- `tamper.mjs`: the sign can't be deleted or hidden from the page.

```bash
cd test/e2e
npm ci
node close.mjs "/path/to/msedge"   # or run `npx playwright-core install chromium` and leave the path out
```

Leave the computer alone while they run, because time only counts while the browser window has focus. They also run on every push in GitHub Actions, using Chromium.

## Cat animation (no extension needed)

Serve the repo (`py -m http.server 8765 --bind 127.0.0.1`) and open `/demo/cat-demo.html`.

- [x] "Warn: 2 min left": the cat slides in at the bottom right with "2 minutes left. I'm watching."
- [x] "Return with empty budget": "Nope. Budget's empty.", then crouch, wiggle, leap to the centre, three slashes in front of the cat, and the "Break's over." screen. The log shows `pounced`, then the cat resets.
- [x] With the preview tab hidden (animations frozen), `pounced` is still sent after the 8 s cap.
- [x] The popup renders with a stubbed worker and shows the snooze cooldown message.
- [ ] "Pause" during a warning hides the cat.
- [ ] With Windows "Animation effects" turned off (reduced motion), the pounce goes straight to the end screen.

## Real extension: manual checklist

**Speed it up first.** In `extension/config.js` temporarily set `limitMs: 1 * MIN`, `warnBeforeMs: 30 * 1000`, `cooldownMs: 2 * MIN`, `snoozeMs: 30 * 1000`, `snoozeEveryMs: 3 * MIN`, then reload the extension. **Put the defaults back before committing.**

Inspect the worker from `chrome://extensions` → Focus Cat → "service worker" link. Its console shows any `[focus-cat]` errors, and you can watch the state with:
```js
(await chrome.storage.local.get('focusCatState')).focusCatState
```

| # | Steps | Expected | AC |
|---|---|---|---|
| 1 | Open instagram.com and watch for 20 s. Switch to another tab for 20 s. Check the popup. | Used ≈ 20 s, not 40 s. | AC1 |
| 2 | Instagram active, click into VS Code for 20 s. | The popup used time didn't grow (the window wasn't focused). | AC1 |
| 3 | Instagram active, lock the screen (Win+L) for 20 s, unlock. | Lock time not counted. | AC1 |
| 4 | Stay on Instagram until 30 s are left. | The cat peeks in with a bubble. | AC2 |
| 5 | Keep watching until the budget ends. | Pounce animation, then only the Instagram tab closes. | AC3 |
| 6 | Reopen Instagram straight away. | "Nope. Budget's empty." and a pounce within about 2 s. | AC4 |
| 7 | Stay away for the cooldown (2 min in the sped-up config), then open Instagram. | Popup shows 0:00 used. No cat. | AC4 |
| 8 | In the warning, click "5 more minutes". Click it again. | First click: +snooze, the cat hides. Second: "Already snoozed. Next one in …". | AC5 |
| 9 | Watch for 40 s, then click "Stop" on the service worker in `chrome://extensions` (kills it). Keep watching, then check the popup. | Used time continues from where it was, with no reset. | AC6 |
| 10 | Remove the `content_scripts` block from the manifest and reload the extension, so no cat runs. Watch until the budget ends. | Tab closes within about 35 s of the budget ending (backup alarm). **Restore the manifest.** | AC7 |
| 11 | Turn off Windows Settings → Accessibility → Visual effects → Animation effects. Let the budget end. | No leap, straight to "Break's over.", then close. | AC8 |
| 12 | Have two Instagram tabs. Let the budget end on tab A. | A closes. If B becomes the active tab, it gets pounced too (the budget is spent). | AC3 |

Record the results in `docs/PROGRESS.md`.
