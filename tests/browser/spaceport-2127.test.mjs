// Tanegashima 2127, the default port, in the real app: the bare address, old links, fallback, clean-up and the launch.
//   node --test --test-concurrency=1 tests/browser/spaceport-2127.test.mjs
// Headless software GL on Linux; no timing is measured here. The camera is always refused.
import assert from 'node:assert/strict';
import { after, before, test as nodeTest } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { warmUp } from './helpers/warmup.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
/** Without a graphics card (Linux CI) the city opens only by name, and the bare address is the solar system. */
const CARD = process.platform === 'win32';
const CITY_LINK = CARD ? '/' : '/?base=tanegashima&site=ground&flags=spaceport2127';
const test = (name, fn) => nodeTest(name, { timeout: 600_000 }, fn);
const PHONE = { width: 390, height: 664 };
/** The city's own code and files. */
const CITY = /\/spaceport2127\//;
let server, browser, url;

before(async () => {
  server = await createServer({ root, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
  await server.listen();
  url = server.resolvedUrls.local[0].replace(/\/$/, '');
  await warmUp(chromium, url);
  browser = await chromium.launch({ args: process.platform === 'win32' ? ['--use-gl=angle', '--use-angle=d3d11'] : [] });
});
after(async () => { await browser?.close(); await server?.close(); });

async function open(address, { block = null, answer = (route) => route.abort(), ground = true, desktop = false } = {}) {
  const context = await browser.newContext(desktop ? { viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' } : { viewport: PHONE, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  if (!desktop) await context.addInitScript(() => localStorage.setItem('gse.quality', 'low'));
  await context.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('test: no camera', 'NotAllowedError'); };
    window.__contexts = [];
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
      const gl = get.call(this, type, ...rest);
      if (gl && /webgl/.test(type) && !window.__contexts.includes(gl)) window.__contexts.push(gl);
      return gl;
    };
  });
  const page = await context.newPage();
  page.setDefaultTimeout(120_000);
  const errors = [], requests = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => requests.push(new URL(r.url()).pathname));
  if (block) await page.route(block, answer);
  await page.goto(url + address);
  if (ground) await grounded(page);
  return { context, page, errors, requests };
}
const grounded = async (page) => {
  await page.waitForFunction(() => window.__app?.localSpaceport?.active);
  await page.waitForSelector('#scene[data-site-detail="ready"]', { state: 'attached' });
};
const designed = (page) => page.evaluate(() => !!window.__app.localSpaceport.scene?.design);
// Exercise the same controls for the automatic fallback and a voluntary switch.
async function roundTripViaEarthMap(page, requests) {
  const before = requests.filter((r) => CITY.test(r)).length;
  await page.locator('#earth-map').evaluate((button) => button.click());
  await page.waitForFunction(() => !window.__app.localSpaceport.requested && !document.querySelector('#enter-spaceport').hidden);
  await page.locator('#enter-spaceport').evaluate((button) => button.click());
  assert.equal(await page.evaluate(() => window.__app.localSpaceport.active), true, 'the ready port returns immediately');
  await grounded(page);
  assert.equal(await designed(page), false);
  assert.equal(requests.filter((r) => CITY.test(r)).length, before, 'Earth map did not restart city downloads');
}
const query = (page) => page.evaluate(() => Object.fromEntries(new URLSearchParams(location.search)));

test('the bare address opens the city, and the address bar then names it', async (t) => {
  if (!CARD) return t.skip('needs a graphics card');
  const { context, page, errors, requests } = await open('/');
  try {
    assert.equal(await designed(page), true);
    assert.ok(requests.some((r) => r.startsWith('/spaceport2127/')));
    const { base, site, flags } = await query(page);
    assert.deepEqual({ base, site, flags }, { base: 'tanegashima', site: 'ground', flags: undefined });
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('the bare address: a journey saved elsewhere is offered, a rest at the port is not, nor after a reload', async (t) => {
  if (!CARD) return t.skip('needs a graphics card');
  const { context, page, errors } = await open('/?base=kraken&lang=en', { ground: false });
  const saved = (base) => page.waitForFunction((b) => JSON.parse(localStorage.getItem('gse.mission.v1') || 'null')?.baseId === b, base);
  const offer = page.locator('#resume-mission');
  try {
    await saved('kraken');
    await page.goto(url + '/');
    await offer.waitFor(); // the port waits for the answer
    await offer.locator('button').last().tap(); // Start fresh
    await offer.waitFor({ state: 'detached' });
    await grounded(page);
    await saved('cape');
    for (const again of [() => page.goto(url + '/'), () => page.reload()]) {
      await again();
      await grounded(page);
      await page.waitForTimeout(500);
      assert.equal(await offer.count(), 0);
    }
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('links to a planet, a language or the authored port load nothing of the city', async () => {
  for (const [address, ground] of [['/?body=mars&lang=en', false], ['/?lang=en', false], ['/?base=tanegashima&site=ground&flags=spaceport2125', true]]) {
    const { context, page, errors, requests } = await open(address, { ground });
    try {
      await page.waitForFunction(() => document.querySelector('#status')?.dataset.kind === 'keyboard');
      assert.equal(await page.evaluate(() => window.__app.localSpaceport.active), ground, address);
      if (ground) assert.equal(await designed(page), false);
      assert.deepEqual(requests.filter((r) => CITY.test(r)), [], address);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});

test('without a graphics card the bare address opens the solar system, and the port is the authored one', async () => {
  const software = await chromium.launch();
  try {
    const page = await software.newPage({ viewport: PHONE });
    const requests = []; page.on('request', (r) => requests.push(new URL(r.url()).pathname));
    page.setDefaultTimeout(120_000);
    await page.goto(url + '/');
    await page.waitForFunction(() => window.__app?.localSpaceport && document.querySelector('#status')?.dataset.kind);
    assert.equal(await page.evaluate(() => window.__app.localSpaceport.active), false);
    await page.goto(url + '/?base=tanegashima&site=ground&lang=en');
    await grounded(page);
    assert.equal(await designed(page), false);
    assert.deepEqual(requests.filter((r) => CITY.test(r)), []);
  } finally { await software.close(); }
});

test('a city that cannot be downloaded leaves the authored port, and a flight can still be planned', async () => {
  const { context, page, errors, requests } = await open(CITY_LINK, { block: /\/spaceport2127\/[^?]*\.(glb|bin|json|hdr)/ });
  try {
    assert.equal(await designed(page), false);
    await roundTripViaEarthMap(page, requests);
    await page.locator('#terminal-start').click();
    await page.locator('#destination-picker .sl-selector').waitFor();
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('on a phone, switch a slow city to the smaller port, preview it and retry the city', async () => {
  const held = [];
  let slow = true;
  const { context, page, errors, requests } = await open('/?base=tanegashima&site=ground&flags=spaceport2127&lang=en', {
    block: /\/spaceport2127\/[^?]*\.glb$/, ground: false,
    answer: (route) => { if (slow) held.push(route.request()); else return route.continue(); },
  });
  try {
    const button = page.locator('#spaceport-data-mode');
    await page.locator('.spaceport-view-caption').filter({ hasText: /Files loaded [1-9]/ }).waitFor();
    if (!held.length) await page.waitForRequest(/\/spaceport2127\/[^?]*\.glb$/);
    assert.equal(await button.textContent(), 'Use less data');
    await button.tap();
    await grounded(page);
    assert.equal(await designed(page), false);
    assert.ok(held.length && held.every((r) => r.failure()), 'the smaller port cancels the pending city files');
    await roundTripViaEarthMap(page, requests);
    const count = () => requests.filter((r) => CITY.test(r)).length;
    const before = count();
    await page.locator('#terminal-details').tap();
    await page.locator('[data-ui="spaceport-entry"]').tap();
    await page.waitForFunction(() => window.__app.spaceport.viewer && document.querySelector('#spaceport-view .spaceport-status')?.hidden);
    assert.equal(await page.evaluate(() => !!window.__app.spaceport.viewer.design), false);
    assert.equal(count(), before, 'preview respects the smaller port');
    await page.locator('[data-ui="spaceport-close"]').tap();
    if (!await button.isVisible()) await page.locator('#terminal-details').tap();
    assert.equal(await button.textContent(), 'Retry city');
    slow = false;
    await button.tap();
    await page.waitForFunction(() => !!window.__app.localSpaceport.scene?.design);
    await grounded(page);
    assert.ok(count() > before);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('a connection that resets every file once still brings the city, at most three files at a time', async () => {
  const tries = new Map();
  let now = 0, most = 0;
  const answer = async (route) => {
    const { pathname } = new URL(route.request().url()), n = (tries.get(pathname) ?? 0) + 1;
    tries.set(pathname, n); most = Math.max(most, ++now);
    await new Promise((r) => setTimeout(r, 30));
    now--;
    await (n === 1 ? route.abort('connectionreset') : route.continue());
  };
  const { context, page, errors } = await open(CITY_LINK, { block: /\/spaceport2127\/[^?]*\.(glb|bin|json|hdr)$/, answer });
  try {
    assert.equal(await designed(page), true);
    assert.ok(tries.size > 10, `${tries.size} files`);
    assert.ok([...tries.values()].every((n) => n === 2), JSON.stringify([...tries]));
    assert.ok(most <= 3, `${most} at once`);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('a city whose walkers and wakes do not arrive opens without them', async (t) => {
  if (!CARD) return t.skip('needs a graphics card');
  const { context, page, errors, requests } = await open(CITY_LINK, { block: /\/(people|wakes)_[^/]*\.bin$/, desktop: true });
  try {
    assert.equal(await designed(page), true);
    assert.ok(requests.some((r) => /people_/.test(r)), 'the walkers were asked for');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('leaving the port while the city loads ends its downloads', async () => {
  const held = []; // never answered
  const { context, page, errors } = await open(CITY_LINK, { block: /\/spaceport2127\/[^?]*\.glb$/, answer: (route) => { held.push(route.request()); }, ground: false });
  try {
    while (held.length < 3) await page.waitForTimeout(50);
    await page.evaluate(() => window.__app.localSpaceport.map());
    await page.waitForTimeout(500);
    assert.ok(held.every((request) => !request.failure()), 'behind the picker the city keeps loading');
    await page.evaluate(() => window.__app.localSpaceport.leave());
    await page.waitForTimeout(1500);
    const asked = held.length;
    assert.ok(asked <= 3, `${asked} at once`);
    assert.ok(held.every((request) => request.failure()), 'every open request is ended');
    await page.waitForTimeout(1500);
    assert.equal(held.length, asked, 'nothing is asked for again');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('leaving and entering again gives the WebGL context back and does not grow', async () => {
  const { context, page, errors } = await open(CITY_LINK);
  try {
    const live = () => page.evaluate(() => window.__contexts.filter((gl) => !gl.isContextLost()).length);
    const memory = () => page.evaluate(() => { const m = window.__app.localSpaceport.renderer.info.memory; return [m.geometries, m.textures]; });
    const contexts = await live(), first = await memory();
    for (let i = 0; i < 3; i++) {
      await page.evaluate(() => { window.__app.localSpaceport.map(); window.__app.localSpaceport.release(); });
      assert.equal(await live(), contexts - 1);
      await page.evaluate(() => window.__app.localSpaceport.enter());
      await grounded(page);
      assert.equal(await designed(page), true);
      assert.equal(await live(), contexts);
      const now = await memory();
      assert.ok(now.every((n, k) => Math.abs(n - first[k]) <= 2), `round ${i + 1}: ${now} for ${first}`);
    }
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('the Launch Preview shows the city, every view moves the camera, and the launch runs to its end', async () => {
  const { context, page, errors } = await open(CITY_LINK);
  try {
    await page.locator('#terminal-details').click();
    await page.locator('[data-ui="spaceport-entry"]').click();
    await page.waitForFunction(() => window.__app.spaceport.viewer && document.querySelector('#spaceport-view .spaceport-status')?.hidden);
    const seen = await page.evaluate(() => {
      const viewer = window.__app.spaceport.viewer, out = {};
      for (const view of ['overview', 'terminal', 'deck', 'pad']) { viewer.setView(view, { animate: false }); viewer.update(1 / 60, true); out[view] = viewer.camera.position.toArray().map(Math.round); }
      return { designed: !!viewer.design, out };
    });
    assert.equal(seen.designed, true);
    assert.equal(new Set(Object.values(seen.out).map(String)).size, 4, JSON.stringify(seen.out));
    for (const [x, y, z] of Object.values(seen.out)) assert.ok(y > 3 && Math.hypot(x, z) < 3000, `${x} ${y} ${z}`);
    const heights = await page.evaluate(() => {
      const viewer = window.__app.spaceport.viewer; viewer.setView('launch', { animate: false });
      return [0, 9.5, 14].map((time) => { viewer.seek(time); viewer.update(1 / 60, true); return viewer.camera.position.y; });
    });
    assert.ok(heights.every(Number.isFinite), `${heights}`);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('on small phones the floating port marker never covers the progress or the data saver', async () => {
  for (const [width, height] of [[320, 568], [360, 640]]) for (const lang of ['en', 'my', 'ja']) {
    const { context, page, errors } = await open('/?base=tanegashima&site=ground&flags=spaceport2127&lang=' + lang, {
      block: /\/spaceport2127\/[^?]*\.glb$/, ground: false, answer: () => {}, // keep the city loading
    });
    try {
      await page.setViewportSize({ width, height });
      await page.locator('.spaceport-view-caption').filter({ hasText: /[1-9]/ }).waitFor();
      await page.waitForTimeout(1500); // the globe settles, and the marker with it
      const covered = await page.evaluate(() => {
        const marker = document.querySelector('#japan-site-marker'), m = marker.getBoundingClientRect();
        return marker.hidden ? [] : ['.spaceport-view-caption', '#spaceport-data-mode'].filter((selector) => {
          const r = document.querySelector(selector).getBoundingClientRect();
          return Math.min(m.right, r.right) > Math.max(m.left, r.left) && Math.min(m.bottom, r.bottom) > Math.max(m.top, r.top);
        });
      });
      assert.deepEqual(covered, [], [lang, width, height].join(' '));
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});

test('loading the city shows progress and the data saver before scrolling, including after rotation', async () => {
  for (const lang of ['en', 'my', 'ja']) {
    const { context, page, errors } = await open('/?base=tanegashima&site=ground&flags=spaceport2127&lang=' + lang, {
      block: /\/spaceport2127\/[^?]*\.glb$/, ground: false, answer: () => {}, // keep the city loading
    });
    try {
      await page.locator('.spaceport-view-caption').filter({ hasText: /[1-9]/ }).waitFor();
      for (const [width, height] of [[390, 664], [844, 390], [856, 226], [568, 232], [390, 844], [1366, 768]]) {
        await page.setViewportSize({ width, height });
        await page.waitForFunction(() => {
          const panel = document.querySelector('#base-panel');
          const box = panel.getBoundingClientRect();
          const menu = document.querySelector('#menu').getBoundingClientRect();
          const hit = document.elementFromPoint(menu.left + menu.width / 2, menu.top + menu.height / 2);
          if (hit?.closest('#picker-entry')) return false;
          return panel.scrollTop === 0 && ['.spaceport-view-caption', '#spaceport-data-mode'].every((selector) => {
            const node = document.querySelector(selector), r = node.getBoundingClientRect();
            return r.width && r.height && r.top >= box.top && r.bottom <= box.bottom &&
              r.left >= box.left && r.right <= box.right && node.scrollWidth <= node.clientWidth &&
              node.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
          });
        }, null, { timeout: 5000 }).catch((e) => assert.fail([lang, width, height, e.message].join(' ')));
      }
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});
