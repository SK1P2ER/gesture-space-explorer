import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';
import sharp from 'sharp';
import { createServer } from 'vite';
import { warmUp } from './helpers/warmup.mjs';

let server, browser, url;
before(async () => {
  server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  url = server.resolvedUrls.local[0];
  await warmUp(chromium, url);
  browser = await chromium.launch({ headless: true, ...(process.platform === 'win32' ? { args: ['--use-gl=angle', '--use-angle=d3d11'] } : {}) });
});
after(async () => { await browser?.close(); await server?.close(); });

async function analyzePng(buffer, topFraction = 1) {
  const { data, info } = await sharp(buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const y1 = Math.floor(info.height * topFraction);
  let total = 0, lit = 0, bright = 0, colored = 0;
  for (let y = 0; y < y1; y++) {
    for (let x = 0; x < info.width; x++) {
      const i = (y * info.width + x) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      total++;
      if (luma > 25) lit++;
      if (luma > 60) bright++;
      if (Math.max(r, g, b) - Math.min(r, g, b) > 20 && luma > 25) colored++;
    }
  }
  return { width: info.width, height: info.height, litPct: 100 * lit / total, brightPct: 100 * bright / total, coloredPct: 100 * colored / total };
}

async function pureScenePixels(page) {
  await page.evaluate(() => {
    for (const el of document.body.children) {
      if (el.id !== 'scene' && el instanceof HTMLElement) {
        el.dataset.prevOpacity = el.style.opacity;
        el.style.opacity = '0';
      }
    }
  });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const buf = await page.screenshot();
  await page.evaluate(() => {
    for (const el of document.body.children) {
      if (el.id !== 'scene' && el instanceof HTMLElement && 'prevOpacity' in el.dataset) {
        el.style.opacity = el.dataset.prevOpacity;
        delete el.dataset.prevOpacity;
      }
    }
  });
  return analyzePng(buf);
}

async function assertSurfaceVisible(page, bodyId, baseId, { airless = false, expectEarth = false, minLitPct = 1.5, minBrightPct = 0.2 } = {}) {
  const check = () => page.evaluate(({ bodyId, baseId }) => {
    const app = window.__app;
    const node = app.system.nodes.find((n) => n.body.id === bodyId);
    const sky = app.showcases.sky(baseId);
    return {
      anchorVisible: node?.anchor.visible ?? false,
      baseVisible: app.mission.base?.group.visible ?? false,
      domeVisible: sky?.group.getObjectByName('horizon:sky')?.visible ?? null,
      earthVisible: sky?.group.getObjectByName('horizon:earth')?.visible ?? null,
    };
  }, { bodyId, baseId });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const t0 = await check();
  assert.equal(t0.anchorVisible, true, `${baseId} anchor visible on entry`);
  await page.waitForTimeout(2200);
  const t2 = await check();
  assert.equal(t2.anchorVisible, true, `${baseId} anchor still visible after 2.2s`);
  assert.equal(t2.baseVisible, true, `${baseId} base group still visible after 2.2s`);
  if (airless) assert.equal(t2.domeVisible, false, `${baseId} airless sky dome stays hidden`);
  if (expectEarth) assert.equal(t2.earthVisible, true, `${baseId} Earth in lunar sky stays visible`);
  const px = await pureScenePixels(page);
  assert.ok(px.litPct >= minLitPct && px.brightPct >= minBrightPct, `${baseId} rendered scene pixels non-blank: ${JSON.stringify(px)}`);
}

const stations = [
  { id: 'conamara', world: 'europa', input: 'keyboard', airless: true },
  { id: 'kraken', world: 'titan', input: 'touch', airless: false },
];
for (const { id, world, input, airless } of stations) {
  test(`${id}: surface deep link, Continue and Back to base by ${input}`, async () => {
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
      await assertSurfaceVisible(page, world, id, { airless, minLitPct: 3, minBrightPct: 0.2 });
      const back = page.locator('#return-orbit');
      assert.equal(await back.textContent(), '⬆ Back to base');
      assert.ok((await back.boundingBox()).height >= 44);

      // An ordinary link without a surface view still lets Continue restore the saved surface.
      await page.goto(`${url}?base=${id}&lang=en`);
      await page.locator('#resume-mission-continue').click();
      await surface();
      await assertSurfaceVisible(page, world, id, { airless, minLitPct: 3, minBrightPct: 0.2 });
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

test('Moon Explore stays visible across direct link, reload, Continue, Passport from overview, and Earth View postcard', async () => {
  const moonRecord = { id: 'saved-moon', observed: true, observations: ['earth'], arrivedAt: Date.UTC(2026, 10, 5) };
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    await context.addInitScript((record) => {
      localStorage.setItem('gse.quality', 'high');
      localStorage.setItem(`gse.moon.trip.${record.id}`, JSON.stringify(record));
      navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('test: no camera', 'NotAllowedError'); };
    }, moonRecord);
    const page = await context.newPage();
    page.setDefaultTimeout(45000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));

    // 1. Direct link + Earth View + downloaded postcard PNG pixel verification
    await page.goto(`${url}?base=tranquility&view=horizon&lang=en`);
    await page.waitForFunction(() => window.__app?.mission.base?.base.id === 'tranquility' && window.__app.mission.horizon);
    await assertSurfaceVisible(page, 'moon', 'tranquility', { airless: true, minLitPct: 5, minBrightPct: 1 });

    await page.locator('#moon-observation-earth').click();
    await assertSurfaceVisible(page, 'moon', 'tranquility', { airless: true, expectEarth: true, minLitPct: 1.5, minBrightPct: 0.5 });
    await page.locator('#moon-postcard-create').click();
    await page.locator('#moon-postcard-download[href^="blob:"]').waitFor({ state: 'attached' });
    const base64 = await page.evaluate(async () => {
      const res = await fetch(document.querySelector('#moon-postcard-download').getAttribute('href'));
      const bytes = new Uint8Array(await res.arrayBuffer());
      let bin = '';
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return btoa(bin);
    });
    const postcardPx = await analyzePng(Buffer.from(base64, 'base64'), 0.72);
    assert.equal(postcardPx.width, 1280);
    assert.ok(postcardPx.litPct >= 1.5 && postcardPx.brightPct >= 0.5 && postcardPx.coloredPct >= 0.5,
      `Earth View postcard must capture real Earth pixels: ${JSON.stringify(postcardPx)}`);
    await page.locator('#moon-postcard .postcard-close').click();

    // 2. Reload while exploring (URL carries view=horizon; checkpoint may offer Continue)
    await page.reload();
    const cont = page.locator('#resume-mission-continue');
    if (await cont.isVisible({ timeout: 2500 }).catch(() => false)) await cont.click();
    await page.waitForFunction(() => window.__app?.mission.base?.base.id === 'tranquility' && window.__app.mission.horizon);
    await assertSurfaceVisible(page, 'moon', 'tranquility', { airless: true, minLitPct: 1.5, minBrightPct: 0.5 });

    assert.deepEqual(errors, []);
  } finally { await context.close(); }

  // 3. Fresh context from overview: moons fade in overview, and Passport Earth View immediately restores Moon visibility
  const ovContext = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    await ovContext.addInitScript((record) => {
      localStorage.setItem('gse.quality', 'high');
      localStorage.setItem(`gse.moon.trip.${record.id}`, JSON.stringify(record));
      navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('test: no camera', 'NotAllowedError'); };
    }, moonRecord);
    const page = await ovContext.newPage();
    page.setDefaultTimeout(45000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));

    await page.goto(`${url}?lang=en`);
    await page.waitForFunction(() => window.__app?.modes.mode === 'solarView');
    await page.waitForTimeout(2200);
    assert.equal(await page.evaluate(() => window.__app.system.nodes.find((n) => n.body.id === 'moon')?.anchor.visible), false,
      'moons still fade out in the solar-system overview');
    await page.locator('#menu').click();
    await page.locator('#passport').click();
    const entry = page.locator('#passport-panel details[data-trip-id="saved-moon"]');
    await entry.locator('summary').click();
    await entry.getByRole('button', { name: 'Earth View', exact: true }).click();
    await page.waitForFunction(() => window.__app?.mission.base?.base.id === 'tranquility' && window.__app.mission.horizon);
    await assertSurfaceVisible(page, 'moon', 'tranquility', { airless: true, expectEarth: true, minLitPct: 1.5, minBrightPct: 0.5 });
    assert.deepEqual(errors, []);
  } finally { await ovContext.close(); }
});
