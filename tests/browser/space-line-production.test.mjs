import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

test('production SL-226 from dashboard to Passport with an interruptible camera', { timeout: 360000 }, async t => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const server = await preview({ root, logLevel: 'error', preview: { host: '127.0.0.1', port: 0 } });
  t.after(() => server.close());
  const browser = await chromium.launch({ args: [
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
    ...(process.platform === 'win32' ? ['--use-gl=angle', '--use-angle=d3d11'] : []),
  ] });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 667, height: 375 }, hasTouch: true, reducedMotion: 'reduce' });
  page.setDefaultTimeout(120000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    localStorage.setItem('gse.quality', 'low');
    const get = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    window.qaTracks = [];
    navigator.mediaDevices.getUserMedia = async constraints => {
      const stream = await get(constraints);
      window.qaTracks.push(...stream.getVideoTracks());
      return stream;
    };
  });
  await page.goto(new URL('dashboard.html?lang=my', server.resolvedUrls.local[0]).href);
  await page.locator('a[href*="SL-226"]').tap();
  await page.locator('.sl-world[data-world="mars"][aria-pressed="true"]').waitFor();
  await page.waitForFunction(() => document.querySelector('#status')?.dataset.kind === 'tracking');
  assert.equal(await page.evaluate(() => window.__app === undefined), true);
  await page.locator('.sl-book').tap();
  // The pass is drawn with the next frame, flight number and all: wait for the card, then read it.
  await page.locator('.picker-card[data-screen="confirm"]').waitFor();
  assert.equal(await page.locator('.picker-flight').textContent(), 'SL-226');
  await page.locator('.picker-card[data-screen="confirm"] .picker-confirm').tap();

  const off = page.locator('#mission-camera[data-action="off"]');
  const on = page.locator('#mission-camera[data-action="on"]');
  const live = () => page.evaluate(() => window.qaTracks.filter(track => track.readyState === 'live').length);
  await page.locator('body.sl-launch #mission-camera').waitFor();
  assert.equal(await live(), 1);
  await off.tap();
  await on.waitFor();
  assert.equal(await live(), 0);
  await page.locator('body.sl-travel #mission-camera').waitFor();
  assert.equal(await live(), 0);
  await on.tap();
  await page.waitForFunction(() => window.qaTracks.some(track => track.readyState === 'live'));
  await page.locator('#mission-overlay.is-flight .skip').tap();
  await page.locator('body.sl-landing #mission-camera').waitFor();
  await off.tap();
  await on.waitFor();
  assert.equal(await live(), 0);
  await page.locator('button.auto-land[aria-pressed="false"]').tap();
  await page.locator('body.sl-arrival #journey-arrival').waitFor();
  assert.equal(await page.locator('#mission-camera').isVisible(), false);
  assert.match(await page.locator('.journey-debrief').textContent(), /SL-226.*✓/);
  await page.locator('#journey-view-passport').tap();
  assert.match(await page.locator('#passport-panel .stamp.latest').textContent(), /Jezero/);
  assert.equal(await live(), 0);
  assert.equal(await page.evaluate(() => window.qaTracks.length), 2);
  assert.deepEqual(errors, []);
});
