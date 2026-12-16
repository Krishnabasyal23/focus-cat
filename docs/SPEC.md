# Spec: Focus Cat v1 (browser extension only)

## Problem
I open Instagram "for a second" while working and lose twenty minutes. Site blockers are easy to switch off and feel like punishment. I want something that lets me have a short break, warns me, and then ends it for me in a way that's funny instead of annoying.

## What v1 does
1. Counts the time I actually spend **looking at** Instagram. A tab only counts when it is the active tab of the focused browser window and the screen isn't locked. A tab sitting in the background doesn't count.
2. At **8 minutes** a small cat peeks in from the bottom-right corner of the page with a speech bubble saying how much time is left.
3. At **10 minutes** the cat crouches, wiggles, pounces across the screen, swipes, and the tab closes.
4. The 10 minutes are a **budget, not per tab**. Closing the tab and reopening it doesn't reset it. The budget only refills after I've stayed away for **30 minutes**. If I come back early, the cat pounces again within a few seconds.
5. A toolbar popup shows the time used, the time left, when the budget refills, and a **"5 more minutes"** snooze button that works once per hour.
6. If the cat animation can't run (the content script failed or the page is weird), the background worker still closes the tab.

## Acceptance criteria
- AC1: Time only counts while an Instagram tab is active in the focused window and the screen is unlocked.
- AC2: The warning cat appears when the budget has 2 minutes left (configurable).
- AC3: When the budget runs out, the pounce animation plays and then that tab closes. Only Instagram tabs can ever be closed. A second Instagram tab is closed only if I switch to it while the budget is still spent.
- AC4: Reopening Instagram within 30 minutes of the last visit keeps the used time. After 30 minutes away it resets to 0.
- AC5: Snooze adds 5 minutes. It's refused if used less than 60 minutes ago, and the popup says when it's available again.
- AC6: The used time survives the service worker sleeping and restarting. A browser crash loses at most about 1 minute.
- AC7: Backup close: if the tab is still open 5 seconds after the budget runs out, the worker closes it directly. Chrome's alarms only fire at 30-second granularity, so in practice the backup lands within about 30 seconds.
- AC8: With "reduce motion" turned on in the OS, the cat skips the leap and shows the end screen straight away.

## Out of scope for v1
- A desktop cat (v2: Electron overlay plus a localhost WebSocket bridge).
- An options page. Limits live in `extension/config.js`.
- Other sites. The host list is in config, so adding one is a one-line change, but only Instagram is tested.
- Sync across devices, statistics or history.
