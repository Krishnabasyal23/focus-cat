# Focus Cat 🐈‍⬛

[![Tests](https://github.com/Krishnabasyal23/focus-cat/actions/workflows/test.yml/badge.svg)](https://github.com/Krishnabasyal23/focus-cat/actions/workflows/test.yml)

A Chrome/Edge extension that gives you a short break on distracting sites, then a cat ends it.

You get a 10-minute budget by default. It counts only while a tracked tab is the one you're actually looking at: the active tab, window focused, screen unlocked. The cat peeks in near the end. When time is up, it pounces. The budget refills after you've stayed away for 30 minutes.

## Install

1. Download this repo (**Code → Download ZIP**) and unzip it, or `git clone` it.
2. Open `chrome://extensions` (or `edge://extensions`).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and pick the `extension/` folder.
5. Pin Focus Cat from the puzzle-piece menu.

Needs Chrome or Edge 120+.

## Settings

Click the toolbar icon, then **Sites and times…**

- **Sites:** one per line, e.g. `instagram.com`, `tiktok.com`. Subdomains count. The browser asks for access when you add one.
- **Budget, warning, refill time** in minutes.
- **Your cat:** black, orange, grey, white or sphynx.
- **When time is up:**
  - **close** the tab
  - **cover** the page with the cat
  - show a sign (**"Time to lock in"**, "Back to work", "Not today" and more)

  The cover and sign styles block the page until the budget refills. Wave the pointer at the cat there, and it watches for a few seconds before eating your cursor (with a crunch, generated in the browser, no sound files).

Deleting or hiding the overlay in DevTools just brings it back. It's a nudge, not a lock: disabling the extension still gets around it.

The popup also has a **5 more minutes** snooze, usable once an hour.

## Privacy

Nothing leaves your browser. See [PRIVACY.md](PRIVACY.md).

## Development

```bash
npm test   # Node 22+, no dependencies
```

Design notes are in [docs/](docs/).

## License

MIT
