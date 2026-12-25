// node --test tests/browser/space-line-landing.test.mjs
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

test('SL-226 keeps Auto-land reachable through rotation and clears guidance at Jezero', async () => {
  const page = await browser.newPage({
    reducedMotion: 'reduce', isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 },
  });
  try {
    page.setDefaultTimeout(90000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(() => {
      // Chromium can report a resize loop on window without a Playwright pageerror.
      window.resizeErrors = [];
      window.addEventListener('error', event => {
        if (event.message?.includes('ResizeObserver loop')) window.resizeErrors.push(event.message);
      });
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
    await page.locator('#mission-overlay.is-flight .skip').click();
    await page.waitForFunction(() => window.__app.modes.mode === 'docking');
    const auto = page.locator('#mission-overlay.is-landing button.auto-land');
    const guide = page.locator('body.sl-landing .sl-guidance');
    await guide.waitFor({ state: 'visible', timeout: 5000 });
    for (const viewport of [page.viewportSize(), { width: 856, height: 226 }, { width: 844, height: 390 }]) {
      await page.setViewportSize(viewport);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await guide.isVisible(), true);
      // Check the actual tap point before Playwright can scroll the control into view.
      const hit = await auto.evaluate(button => {
        const rect = button.getBoundingClientRect();
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;
        const target = document.elementFromPoint(x, y);
        return { x, y, reachable: button.contains(target), target: target?.className };
      });
      assert.ok(hit.reachable, JSON.stringify({ viewport, hit }));
      assert.equal(await auto.isEnabled(), true);
    }
    assert.equal(await auto.getAttribute('aria-pressed'), 'false');
    await auto.tap();
    await page.locator('button.auto-land[aria-pressed="true"]').waitFor({ timeout: 5000 });
    await page.locator('.sl-guidance[data-signal="touchdown"]').waitFor();
    assert.equal(await page.locator('.sl-pad-wave').isVisible(), false, 'Reduced motion suppresses the ripple');
    await page.locator('body.sl-arrival #journey-arrival').waitFor();
    assert.equal(await page.evaluate(() => window.__app.mission.base?.base.id), 'jezero');
    assert.equal(await page.locator('.sl-guidance').isVisible(), false);
    assert.equal(await page.locator('body.sl-landing').count(), 0);
    assert.match(await page.locator('.journey-debrief').textContent(), /SL-226/);
    for (const [width, height] of [[667, 375], [640, 304], [568, 232], [856, 226], [390, 664]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const blocked = await page.evaluate(() => {
        const targets = ['#menu', '#base-panel > .close', '#plan-tanegashima-return', '#journey-explore', '#journey-view-passport'];
        return targets.filter(selector => {
          const button = document.querySelector(selector);
          if (!button) return true;
          const r = button.getBoundingClientRect();
          return !button.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        });
      });
      assert.deepEqual(blocked, [], `${width}x${height}: blocked controls ${blocked}`);
    }
    assert.deepEqual(await page.evaluate(() => window.resizeErrors), []);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
});
