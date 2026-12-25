// node --test tests/browser/space-line-journey.test.mjs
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

test('SL-226 shows live mobile telemetry through rotation and clears the rail at docking', async () => {
  const page = await browser.newPage({
    reducedMotion: 'reduce', isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 },
  });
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
    await pass.locator('.picker-confirm').click();
    const route = page.locator('.sl-flight-route');
    await page.locator('body.sl-travel .sl-flight-route').waitFor();
    assert.equal(await route.locator('strong').textContent(), 'SL-226');
    const speed = page.locator('#mission-hud dl dd').filter({ hasText: 'km/s' });
    assert.equal(await speed.isVisible(), true);
    const rail = route.locator('.sl-route-rail');
    const initial = await rail.evaluate(el => parseFloat(el.style.getPropertyValue('--route-progress')));
    for (const viewport of [page.viewportSize(), { width: 844, height: 390 }]) {
      await page.setViewportSize(viewport);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const strip = await route.boundingBox();
      const hud = await page.locator('#mission-hud').boundingBox();
      assert.ok(strip && hud);
      assert.ok(hud.x >= 0 && hud.x + hud.width <= viewport.width && hud.y >= 0 && hud.y + hud.height <= viewport.height);
      assert.ok(strip.x >= 0 && strip.x + strip.width <= viewport.width && strip.y >= 0 && strip.y + strip.height <= viewport.height);
      assert.ok(strip.y + strip.height <= hud.y || hud.y + hud.height <= strip.y ||
        strip.x + strip.width <= hud.x || hud.x + hud.width <= strip.x, JSON.stringify({ strip, hud }));
    }
    assert.ok(await rail.evaluate(el => parseFloat(el.style.getPropertyValue('--route-progress'))) > initial);
    await page.locator('#mission-overlay.is-flight .skip').click();
    await page.waitForFunction(() => window.__app.modes.mode === 'docking');
    assert.equal(await route.isVisible(), false);
    assert.equal(await speed.count(), 0);
    assert.equal(await page.locator('body.sl-travel').count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});
