// node --test tests/browser/space-line-launch.test.mjs
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { warmUp } from './helpers/warmup.mjs';

let browser, server, url;
before(async () => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  server = await createServer({ root, logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  url = server.resolvedUrls.local[0];
  await warmUp(chromium, url);
  browser = await chromium.launch({ args: process.platform === 'win32' ? ['--use-gl=angle', '--use-angle=d3d11'] : [] });
});
after(async () => { await browser?.close(); await server?.close(); });

for (const reducedMotion of ['no-preference', 'reduce']) {
  const abort = reducedMotion === 'no-preference';
  test(abort ? 'SPACE LINE countdown clears on Escape' : 'Reduced motion counts down once and flies directly to Jezero', async () => {
    const page = await browser.newPage({ reducedMotion, viewport: abort ? { width: 1366, height: 768 } : { width: 844, height: 390 } });
    try {
      page.setDefaultTimeout(45000);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.addInitScript(() => {
        localStorage.setItem('gse.quality', 'low');
        navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('test: no camera', 'NotAllowedError'); };
      });
      await page.goto(url + '?site=ground&base=tanegashima&lang=my');
      await page.waitForFunction(() => window.__app?.localSpaceport.active && document.querySelector('#status')?.dataset.kind === 'keyboard');
      await page.locator('#terminal-start:visible, #picker-open:visible').click();
      await page.locator('button.sl-world[data-world="mars"]').click();
      await page.locator('.sl-book').click();
      const pass = page.locator('.picker-card[data-screen="confirm"]');
      await pass.waitFor();
      assert.equal(await page.evaluate(() => window.__app.flow.confirmed), 'jezero');
      // Every second the launch dial shows, noted in the page: on a slow machine one can pass between two questions from here.
      await page.evaluate(() => {
        const seen = window.__dialSeconds = [];
        const note = () => {
          const n = document.querySelector('body.sl-launch #mission-overlay .count[data-seconds]')?.dataset.seconds;
          if (n && n !== seen.at(-1)) seen.push(n);
        };
        new MutationObserver(note).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-seconds', 'class'] });
      });
      await pass.locator('.picker-confirm').click();
      const dial = page.locator('body.sl-launch #mission-overlay.is-countdown .count');
      await dial.waitFor();
      assert.equal(await dial.getAttribute('data-caption'), 'ထွက်ခွာရန်');
      assert.equal(await pass.isVisible(), false);
      for (const viewport of [{width:390,height:844},page.viewportSize()]) {
        await page.setViewportSize(viewport);
        // Each second draws a new dial: ask the page, not one element that may just have been replaced.
        await page.waitForFunction(() => { const el = document.querySelector('#mission-overlay.is-countdown .count'); return el && el.parentElement.getAnimations().every(a => a.playState !== 'running'); });
        assert.equal(await dial.evaluate(el => {
          const box = el.getBoundingClientRect();
          return ['#journey-status','#mission-hud','.japan-site-marker'].every(id => {
            const panel = document.querySelector(id);
            if (!panel) return true;
            const rect = panel.getBoundingClientRect();
            return getComputedStyle(panel).visibility === 'hidden' || rect.bottom <= box.top || rect.right <= box.left || rect.left >= box.right;
          });
        }), true);
      }
      if (abort) {
        await page.keyboard.press('Escape');
        await page.waitForFunction(() => window.__app.modes.mode === 'baseView');
        assert.equal(await page.evaluate(() => window.__app.mission.trip), null);
      } else {
        assert.equal(await dial.evaluate(el => getComputedStyle(el).animationName), 'none');
        await page.waitForFunction(() => window.__app.modes.mode === 'travel');
        assert.deepEqual((await page.evaluate(() => window.__dialSeconds)).filter((n) => Number(n) >= 1 && Number(n) <= 3), ['3', '2', '1'], 'counted down once');
        assert.equal(await page.evaluate(() => window.__app.mission.trip?.to.base.id), 'jezero');
        assert.match(await page.locator('.sl-flight-clock').textContent(), /T\+\d+s/);
        assert.equal(await page.locator('.sl-air-rim').isVisible(), false);
      }
      await page.locator('#mission-overlay .count').waitFor({ state: 'hidden' });
      assert.equal(await page.locator('body.sl-launch').count(), 0);
      assert.equal(await page.evaluate(() => window.__app.mission.countdown), null);
      assert.deepEqual(errors, []);
    } finally {
      await page.close();
    }
  });
}
