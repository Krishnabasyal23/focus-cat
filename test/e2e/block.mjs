// The cover and sign styles block the page, then lift after the budget refills.
import { check, run, shot } from './harness.mjs';

await run(async (ctx, sw) => {
  await new Promise((r) => setTimeout(r, 2000)); // let the worker finish starting
  for (const [style, cat] of [['cover', 'sphynx'], ['sign', 'orange'], ['cover', 'white']]) {
    await sw.evaluate(([style, cat]) => chrome.storage.local.set({ focusCatState: undefined, focusCatSettings: {
      trackedHosts: ['instagram.com'], limitMs: 12000, warnBeforeMs: 5000, cooldownMs: 6000, pounceStyle: style, catLook: cat } }), [style, cat]);
    await new Promise((r) => setTimeout(r, 800));
    const feed = await ctx.newPage();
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
