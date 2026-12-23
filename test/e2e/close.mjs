// The options page works, and the tab closes when the budget runs out, again on reopening.
import { check, run, shot } from './harness.mjs';

await run(async (ctx, sw) => {
  // Options page: validation, then defaults shown.
  const opts = await ctx.newPage();
  await opts.goto(`chrome-extension://${new URL(sw.url()).host}/options.html`);
  check((await opts.inputValue('#hosts')) === 'instagram.com', 'options page shows default site');
  check((await opts.inputValue('#limit')) === '10', 'options page shows default 10 min budget');
  await opts.fill('#hosts', 'not a site');
  await opts.click('button[type=submit]');
  check((await opts.textContent('#msg')).includes('not a site'), 'bad site name is rejected');

  // Save short times. instagram.com already has permission, so there is no prompt.
  await opts.fill('#hosts', 'instagram.com');
  await opts.fill('#limit', '0.25');
  await opts.fill('#warn', '0.1');
  await opts.click('button[type=submit]');
  await opts.waitForTimeout(1500);
  check((await opts.textContent('#msg')).startsWith('Saved'), 'options page confirms the save');
  const { focusCatSettings: stored } = await sw.evaluate(() => chrome.storage.local.get('focusCatSettings'));
  check(stored?.limitMs === 15000, `saved budget is stored: ${JSON.stringify(stored)}`);

  // A new site needs a permission prompt automation can't click (left open, it also takes focus from the window),
  // so write the settings directly and confirm the worker re-registers the cat for the custom site.
  await sw.evaluate(() => chrome.storage.local.set({ focusCatSettings: {
    trackedHosts: ['instagram.com', 'example-feed.test'], limitMs: 15000, warnBeforeMs: 6000, cooldownMs: 60000 } }));
  await opts.waitForTimeout(1000);
  const scripts = await sw.evaluate(() => chrome.scripting.getRegisteredContentScripts());
  check(JSON.stringify(scripts[0]?.matches).includes('example-feed.test'), `cat registered for custom site: ${JSON.stringify(scripts[0]?.matches)}`);
  await opts.close();

  // Open the fictional feed on a tracked host and wait for the pounce to close it.
  const feed = await ctx.newPage();
  await feed.goto('https://www.instagram.com/');
  await feed.bringToFront();
  const opened = Date.now();
  const status = () => sw.evaluate(async () => {
    const s = (await chrome.storage.local.get('focusCatState')).focusCatState;
    return { activeTabId: s?.activeTabId, usedMs: s?.usedMs };
  });
  await feed.waitForTimeout(3000);
  const s1 = await status();
  check(s1.activeTabId != null, `worker is counting the tracked tab ${JSON.stringify(s1)}`);
  await feed.waitForTimeout(9500);
  await feed.screenshot({ path: shot('warn') }).catch(() => {});
  const closed = await feed.waitForEvent('close', { timeout: 40000 }).then(() => true, () => false);
  const left = await sw.evaluate(() => chrome.tabs.query({ url: '*://*.instagram.com/*' }));
  check(left.length === 0, `browser itself reports no instagram tabs open (found ${left.length})`);
  check(closed, `tab closed by the pounce after ${((Date.now() - opened) / 1000).toFixed(1)}s (budget 15s + up to 8s animation)`);

  // Budget spent: reopening should get pounced again quickly.
  const again = await ctx.newPage();
  await again.goto('https://instagram.com/');
  await again.bringToFront();
  const t2 = Date.now();
  const closed2 = await again.waitForEvent('close', { timeout: 30000 }).then(() => true, () => false);
  check((await sw.evaluate(() => chrome.tabs.query({ url: '*://*.instagram.com/*' }))).length === 0, 'browser reports reopened tab gone');
  check(closed2, `reopened tab closed again after ${((Date.now() - t2) / 1000).toFixed(1)}s (budget survives reopening)`);

  // An untracked site is never counted.
  await sw.evaluate(() => chrome.storage.local.set({ focusCatState: undefined }));
  const other = await ctx.newPage();
  await other.goto('https://127.0.0.1:8766/');
  await other.bringToFront();
  await other.waitForTimeout(3000);
  check((await status()).activeTabId == null, 'untracked site is not counted');
});
