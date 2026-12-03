import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { warmUp } from './helpers/warmup.mjs';

let server, browser, url;
before(async () => {
  server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  url = server.resolvedUrls.local[0];
  await warmUp(chromium, url);
  browser = await chromium.launch({ headless: true });
});
after(async () => { await browser?.close(); await server?.close(); });

const stations = [
  { id: 'conamara', world: 'europa', input: 'keyboard' },
  { id: 'kraken', world: 'titan', input: 'touch' },
];
for (const { id, world, input } of stations) {
  test(`${id}: surface deep link, Continue and Return to orbit by ${input}`, async () => {
    const touch = input === 'touch';
    const context = await browser.newContext({ reducedMotion: 'reduce', hasTouch: touch,
      ...(touch ? { viewport: { width: 844, height: 390 }, isMobile: true } : {}) });
    try {
      await context.addInitScript(() => {
        localStorage.setItem('gse.quality', 'low');
        navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('test: no camera', 'NotAllowedError'); };
      });
      const page = await context.newPage();
      page.setDefaultTimeout(45000);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      const surface = () => page.waitForFunction(baseId => {
        const app = window.__app;
        return app?.mission.base?.base.id === baseId && app.mission.horizon &&
          app.showcases.sky(baseId)?.group.getObjectByName('horizon:outpost-terrain') &&
          JSON.parse(localStorage.getItem('gse.mission.v1'))?.outpostExplore === true;
      }, id);
      await page.goto(`${url}?base=${id}&view=horizon&lang=en`);
      await surface();
      assert.equal(new URL(page.url()).searchParams.get('base'), id);
      assert.equal(await page.evaluate(() => window.__app.mission.base.base.body), world);
      const back = page.locator('#return-orbit');
      assert.ok((await back.boundingBox()).height >= 44);

      // An ordinary link without a surface view still lets Continue restore the saved surface.
      await page.goto(`${url}?base=${id}&lang=en`);
      await page.locator('#resume-mission-continue').click();
      await surface();
      if (!touch) {
        await page.waitForFunction(() => document.activeElement?.id === 'return-orbit');
        await page.keyboard.press('Enter');
      } else await back.tap();
      await page.waitForFunction(() => window.__app.mission.horizon === null &&
        JSON.parse(localStorage.getItem('gse.mission.v1'))?.outpostExplore === undefined);
      await page.waitForURL(candidate => candidate.searchParams.get('view') === null);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });
}
