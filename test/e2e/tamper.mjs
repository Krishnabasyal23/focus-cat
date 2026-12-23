// The sign cannot be removed or hidden from the page, and still lifts after the refill.
import { check, log, run, shot } from './harness.mjs';

await run(async (ctx, sw) => {
  await new Promise((r) => setTimeout(r, 2000)); // let the worker finish starting
  for (const [style, cat] of [['sign', 'grey']]) {
    await sw.evaluate(([style, cat]) => chrome.storage.local.set({ focusCatState: undefined, focusCatSettings: {
      trackedHosts: ['instagram.com'], limitMs: 12000, warnBeforeMs: 5000, cooldownMs: 6000, pounceStyle: style, catLook: cat } }), [style, cat]);
    await new Promise((r) => setTimeout(r, 800));
    const feed = await ctx.newPage();
    feed.on('console', (m) => m.type() === 'error' && log('console error:', m.text()));
    feed.on('pageerror', (e) => check(false, `page error: ${e.message}`));
    await feed.goto('https://www.instagram.com/');
    await feed.bringToFront();
    await feed.waitForTimeout(24000); // 12s budget + up to 8s animation
    check(!feed.isClosed(), `${style}: tab stays open after the budget runs out`);
    await feed.screenshot({ path: shot(`${style}-${cat}`) });
    const y0 = await feed.evaluate(() => scrollY);
    await feed.keyboard.press('PageDown');
    await feed.mouse.wheel(0, 800);
    await feed.waitForTimeout(500);
    check((await feed.evaluate(() => scrollY)) === y0, `${style}: page can't be scrolled while blocked`);
    // Tamper: delete the overlay, then hide it with a style edit, like someone in DevTools.
    await feed.evaluate(() => document.querySelector('focus-cat').remove());
    await feed.waitForTimeout(200);
    check(await feed.evaluate(() => !!document.querySelector('focus-cat')), 'overlay comes back after being deleted');
    await feed.evaluate(() => { document.querySelector('focus-cat').style.display = 'none'; });
    await feed.waitForTimeout(200);
    check(await feed.evaluate(() => getComputedStyle(document.querySelector('focus-cat')).display !== 'none'), 'overlay un-hides after a style edit');
    await feed.evaluate(() => { const st = document.createElement('style'); st.textContent = 'focus-cat{display:none!important}'; document.head.append(st); });
    await feed.waitForTimeout(200);
    check(await feed.evaluate(() => getComputedStyle(document.querySelector('focus-cat')).display !== 'none'), 'page stylesheet with !important cannot hide it');
    await feed.screenshot({ path: shot('tamper') });
    await feed.mouse.move(1150, 120, { steps: 5 });
    await feed.waitForTimeout(400);
    await feed.screenshot({ path: shot(`eat-stare-${cat}`) });
    await feed.mouse.move(200, 600, { steps: 5 });
    await feed.waitForTimeout(2900);
    await feed.screenshot({ path: shot('eat-mid') });
    await feed.waitForTimeout(400);
    await feed.screenshot({ path: shot('eat-end') });

    // Stay away longer than the 6s refill, then come back: the block should lift.
    const other = await ctx.newPage();
    await other.goto('https://127.0.0.1:8766/');
    await other.bringToFront();
    await other.waitForTimeout(8000);
    await feed.bringToFront();
    await feed.waitForTimeout(2500);
    await feed.screenshot({ path: shot(`${style}-after`) });
    await feed.keyboard.press('PageDown');
    await feed.waitForTimeout(500);
    check((await feed.evaluate(() => scrollY)) > y0, `${style}: page usable again after the budget refills`);
    await other.close();
    await feed.close();
  }
});
