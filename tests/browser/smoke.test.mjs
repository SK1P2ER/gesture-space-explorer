// Release smoke tests: one short case per area that must never break, run on every PR (CI).
// They use only what a visitor can see or do (no dev-only window.__app), so the same suite runs
// against the dev server, the production build, or a deployed preview:
//   node --test --test-concurrency=1 tests/browser/smoke.test.mjs                 # dev server
//   npm run build; SMOKE_PREVIEW=1 node --test ... tests/browser/smoke.test.mjs   # the built app
//   SMOKE_SHARD=1/2 ... runs one of n shards (as CI does); unset, every case runs
//   SMOKE_URL=https://<preview>.vercel.app node --test ... tests/browser/smoke.test.mjs
//     (with VERCEL_AUTOMATION_BYPASS_SECRET set if the preview has Deployment Protection)
// PLAYWRIGHT_MODULE may point at a playwright-core install; Chromium must already be installed.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { after, afterEach, before, test as rawTest } from 'node:test';
import sharp from 'sharp';
import { headersForPath, readVercelConfig } from '../helpers/vercelHeaders.mjs';
import { warmUp } from './helpers/warmup.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const root = fileURLToPath(new URL('../../', import.meta.url));
const version = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;
const vercelConfig = readVercelConfig(root);
const productionPreview = process.env.SMOKE_PREVIEW === '1' || Boolean(process.env.SMOKE_URL);
let server, baseURL, browser, page, problems;

// SMOKE_SHARD=k/n runs the k-th of n shards (CI runs them as parallel jobs); unset, every case runs. Cases are dealt
// in file order to the shard with the least estimated time so far, so the split only changes when this file does.
// Estimates (seconds, from CI) for the slow cases; any other case counts as 5.
const SLOW_CASES = [
  ['Tanegashima → Tranquility:', 75], ['Jezero return:', 65], ['AstroLife: board, fly', 50], ['opt-in Launch Preview', 40],
  ['AstroLife releases a late camera grant', 35], ['Launch Preview recovers', 30], ['AstroLife: book', 25],
  ['AstroLife accessibility basics', 20], ['missions:', 15], ['saved mission names', 15], ['AstroLife (?flags=astrolife)', 15],
  ['AstroLife: the passport holds', 15], ['the picker stays open', 10], ['Mars with every flag off', 10],
];
const shardSpec = process.env.SMOKE_SHARD?.match(/^(\d+)\/(\d+)$/);
if (process.env.SMOKE_SHARD && !(shardSpec && +shardSpec[1] >= 1 && +shardSpec[1] <= +shardSpec[2])) {
  throw new Error(`SMOKE_SHARD must look like 1/2, got ${process.env.SMOKE_SHARD}`);
}
const shardLoads = shardSpec ? Array(+shardSpec[2]).fill(0) : null;
function test(name, fn) {
  if (!shardLoads) return rawTest(name, fn);
  const k = shardLoads.indexOf(Math.min(...shardLoads));
  shardLoads[k] += SLOW_CASES.find(([prefix]) => name.startsWith(prefix))?.[1] ?? 5;
  if (k === +shardSpec[1] - 1) return rawTest(name, fn);
}

before(async () => {
  if (process.env.SMOKE_URL) {
    baseURL = process.env.SMOKE_URL.replace(/\/$/, '');
    return;
  }
  const vite = await import('vite');
  if (process.env.SMOKE_PREVIEW === '1') {
    const vercelHeadersPlugin = {
      name: 'smoke-vercel-headers',
      configurePreviewServer(previewServer) {
        previewServer.middlewares.use((req, res, next) => {
          const pathname = new URL(req.url || '/', 'http://127.0.0.1').pathname;
          for (const [key, value] of Object.entries(headersForPath(pathname, vercelConfig))) {
            res.setHeader(key, value);
          }
          next();
        });
      },
    };
    server = await vite.preview({
      root,
      logLevel: 'error',
      plugins: [vercelHeadersPlugin],
      preview: { host: '127.0.0.1', port: 0 },
    });
  } else {
    server = await vite.createServer({ root, logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
    await server.listen();
  }
  baseURL = server.resolvedUrls.local[0].replace(/\/$/, '');
  if (!process.env.SMOKE_PREVIEW) await warmUp(chromium, baseURL); // a built app or a deployment has no cold compile
});
after(() => server?.close()); // dev and preview servers both close their own sockets
afterEach(async () => {
  try {
    const cspViolations = page && !page.isClosed()
      ? await page.evaluate(() => window.__cspViolations ?? []).catch(() => [])
      : [];
    assert.deepEqual(
      [...problems, ...cspViolations.map((v) => `csp: ${v}`)],
      [],
      'page errors, failed/external requests, or CSP violations',
    );
  } finally {
    await browser?.close();
  }
});

/**
 * A fresh browser on the app. `camera`: 'denied' (keyboard mode), or 'fake' (Chromium's fake camera,
 * every stream kept in window.__cameraStreams). Quality starts on Low unless `storage` says otherwise.
 */
async function open({ path = '/', camera = 'denied', delayFirstCamera = false, viewport = { width: 1100, height: 760 }, phone = false, storage = {}, savedLanguage = "en", setup, permissions = [] } = {}) {
  browser = await chromium.launch({ headless: true, args: camera === 'fake' ? ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] : [] });
  // A protected Vercel preview lets automation in with its bypass secret (Deployment Protection).
  const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
  const context = await browser.newContext({
    viewport, reducedMotion: 'reduce', acceptDownloads: true, permissions: [...(camera === 'fake' ? ['camera'] : []), ...permissions],
    ...(bypass ? { extraHTTPHeaders: { 'x-vercel-protection-bypass': bypass, 'x-vercel-set-bypass-cookie': 'true' } } : {}),
    ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' } : {}),
  });
  page = await context.newPage();
  page.setDefaultTimeout(30000);
  problems = [];
  const allowedOrigin = new URL(baseURL).origin;
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && /Content Security Policy/i.test(msg.text())) {
      problems.push(`csp: ${msg.text()}`);
    }
  });
  page.on('request', (r) => {
    const url = r.url();
    if (!/^(data|blob|about):/.test(url) && new URL(url).origin !== allowedOrigin) {
      problems.push(`external request: ${url}`);
    }
  });
  page.on('response', (r) => { if (r.status() >= 400 && !page.__expectedFailure?.(r.url())) problems.push(`${r.status()} ${r.url()}`); });
  await page.addInitScript(({ camera, delayFirstCamera, storage, savedLanguage }) => {
    window.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (event) => {
      window.__cspViolations.push(`${event.effectiveDirective}: ${event.blockedURI || 'inline'}`);
    });
    localStorage.setItem('gse.quality', 'low');
    localStorage.setItem('gse.passport', JSON.stringify({ jezero: Date.UTC(2026, 0, 1), tranquility: Date.UTC(2026, 0, 1) }));
    // These checks read English messages: a saved English preference (a new visit defaults to Japanese). A test's own
    // storage, or a lang= in its link, still decides.
    if (savedLanguage) localStorage.setItem('gse.lang', savedLanguage);
    for (const [k, v] of Object.entries(storage)) localStorage.setItem(k, v);
    window.__cameraStreams = [];
    window.__cameraAsks = 0;
    const acquire = navigator.mediaDevices?.getUserMedia?.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      window.__cameraAsks++;
      if (camera === 'denied') throw new DOMException('Smoke test: camera denied', 'NotAllowedError');
      if (delayFirstCamera && window.__cameraAsks === 1) {
        await new Promise((resolve) => { window.__allowFirstCamera = resolve; });
      }
      const stream = await acquire(constraints);
      window.__cameraStreams.push(stream);
      return stream;
    };
  }, { camera, delayFirstCamera, storage, savedLanguage });
  await setup?.(page);
  await page.goto(`${baseURL}${path}`, { waitUntil: 'domcontentloaded' });
}
const statusKind = (kind) => page.waitForFunction((kind) => document.querySelector('#status')?.dataset.kind === kind, kind, { timeout: 90000 });
const text = (sel) => page.locator(sel).textContent();
const frames = (n = 2) => page.evaluate(async (n) => { for (let i = 0; i < n; i++) await new Promise(requestAnimationFrame); }, n);
async function sceneFocus() {
  await page.locator('#scene').evaluate((canvas) => { canvas.tabIndex = -1; canvas.focus(); });
}
const atJezero = () => page.waitForFunction(() => !document.querySelector('#base-panel').hidden && /Jezero/.test(document.querySelector('#base-panel h2')?.textContent ?? ''));

/** Waits for the AstroLife shell's screen heading to match. */
const heading = (pattern) => page.waitForFunction((source) => new RegExp(source).test(document.querySelector('#shell h2')?.textContent ?? ''), pattern.source);

test('starts in keyboard mode without a camera, with its version and no errors', async () => {
  const requested = [];
  await open({ setup: (p) => p.on('request', (r) => requested.push(new URL(r.url()).pathname)) });
  await statusKind('keyboard');
  assert.match(await text('#status'), /Keyboard mode/);
  assert.equal(await text('#version'), `v${version}`);
  assert.equal(await page.locator('#hand-control').isVisible(), true); // the camera can be retried
  // Without ?flags=astrolife the AstroLife shell is neither on the page nor downloaded.
  assert.equal(await page.locator('#shell, #to-hub').count(), 0);
  assert.deepEqual(requested.filter((path) => /\/shell[.-]/.test(path)), []);
  // Without ?flags=astrodynamics the Astrodynamics Lab is neither on the page nor downloaded.
  assert.equal(await page.locator('#astro-lab-panel').count(), 0);
  assert.deepEqual(requested.filter((path) => /\/(?:astrodynamicsLab|astro\.worker)[.-]/.test(path)), []);
});

test('Planetarium starts paused and accepts one camera tap on a short Burmese screen', async () => {
  await open({ path: '/?flags=planetarium&base=tanegashima&lang=my', phone: true,
    viewport: { width: 568, height: 320 }, camera: 'fake' });
  await statusKind('keyboard');
  const mars = page.locator('#destination-picker .picker-target[data-base="jezero"]');
  await mars.waitFor({ state: 'visible' });
  assert.equal(await page.evaluate(() => window.__cameraAsks), 0);
  await page.locator('#hand-control').tap();
  await statusKind('tracking');
  assert.equal(await page.evaluate(() => window.__cameraAsks), 1);
  await page.locator('#preview').waitFor({ state: 'visible' });
  await mars.tap();
  await page.locator('#destination-picker .picker-plan').tap();
  await page.locator('#destination-picker .picker-confirm').tap();
  await page.locator('#destination-picker .picker-card[data-screen="confirm"] .picker-confirm').tap({ trial: true });
});

test('Tanegashima ground keeps the webcam and its toggle above the 3D canvas', async () => {
  await open({ path: '/?site=ground&base=tanegashima&lang=ja', phone: true, viewport: { width: 390, height: 844 } });
  await statusKind('keyboard');
  await page.locator('#spaceport-ground-canvas').waitFor();
  // Exercise the actual preview geometry without starting a camera or loading a detector.
  const preview = page.locator('#preview');
  await preview.evaluate(el => { el.hidden = false; });
  const toggle = preview.locator('.preview-toggle');
  for (const [width, height] of [[390, 844], [844, 390]]) {
    await page.setViewportSize({ width, height });
    await page.mouse.move(width / 2, height / 2);
    await frames(3);
    assert.ok(await preview.evaluate(el => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }), 'preview must receive hits over the ground scene at ' + width);
    await toggle.tap();
    await page.locator('#preview.tucked').waitFor();
    await toggle.tap();
    await page.locator('#preview:not(.tucked)').waitFor();
  }
});

test('the picker stays open through phone rotation and ground download completion until Back', async () => {
  const model = '**/spaceport/tanegashima-m03.glb';
  const download = Promise.withResolvers();
  try {
    await open({ path: '/?site=ground&base=tanegashima&lang=en', phone: true, viewport: { width: 390, height: 844 },
      setup: p => p.route(model, async route => {
        await download.promise;
        await route.continue();
      }),
    });
    await page.locator('#scene[data-site-detail="loading"]').waitFor({ state: 'attached' });
    await page.locator('#picker-open').click();
    const select = page.locator('#destination-picker .picker-card[data-screen="select"]');
    await select.waitFor();
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForFunction(() => matchMedia('(orientation: landscape)').matches);
    download.resolve();
    await page.locator('#scene[data-site-detail="ready"]').waitFor({ state: 'attached' });
    assert.equal(await select.isVisible(), true, 'finishing the ground download must leave the open picker visible');
    assert.equal(await page.locator('#mission-overlay').isVisible(), false, 'rotation and download completion must not launch');
    await select.locator('.picker-back').tap();
    await page.locator('#spaceport-ground-canvas').waitFor();
    assert.equal(await select.isVisible(), false);
  } finally {
    download.resolve();
    await page?.unroute(model);
  }
});

test('Jezero return: a mobile passenger can rotate, auto-land at Tanegashima, and keep one trip', async () => {
  await open({ path: '/?base=jezero&lang=my', phone: true, viewport: { width: 393, height: 663 } });
  await page.locator('#base-panel').waitFor();
  const plan = page.locator('#plan-tanegashima-return');
  if (!await plan.isVisible()) await page.locator('.base-sheet-handle').tap();
  await plan.tap();
  await page.locator('.picker-card[data-screen="select"] .picker-confirm').tap();
  await page.locator('.picker-card[data-screen="confirm"] .picker-confirm').tap();
  await page.locator('.flight-card .skip').tap();
  await page.locator('[data-landing-stage="approach"]').waitFor({ timeout: 90000 });
  // Chrome on a Redmi leaves 227 px sideways. A finger on the middle of Auto-land: a locator tap would scroll to it first.
  await page.setViewportSize({ width: 856, height: 227 });
  const auto = await page.locator('.auto-land').boundingBox();
  await page.touchscreen.tap(auto.x + auto.width / 2, auto.y + auto.height / 2);
  await page.locator('.auto-land[aria-pressed="true"]').waitFor({ timeout: 5000 });
  await page.setViewportSize({ width: 944, height: 340 });
  await page.locator('[data-landing-stage="descent"]').waitFor();
  await page.locator('#journey-explore').waitFor({ timeout: 90000 });
  await page.locator('#journey-explore').tap();
  await page.locator('#spaceport-ground-canvas').waitFor();
  await page.locator('#journey-arrival').waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('gse.jezero.trip.')).length), 1);
});

for (const baseId of ['conamara', 'kraken']) {
  test(`Station save: Continue restores the ${baseId} surface and returning to orbit clears it`, async () => {
    const checkpoint = { version: 1, savedAt: Date.now(), time: Date.UTC(2026, 0, 1), lang: 'en', baseId,
      destinationId: null, stacked: true, fuel: 0, phase: 'base', outpostExplore: true, view: 'globe' };
    await open({ path: `/?base=${baseId}&lang=en`, phone: true, storage: { 'gse.mission.v1': JSON.stringify(checkpoint) } });
    await page.locator('#resume-mission-continue').tap();
    await page.locator('#return-orbit').tap();
    await page.waitForFunction(id => {
      const saved = JSON.parse(localStorage.getItem('gse.mission.v1'));
      return saved?.baseId === id && saved.outpostExplore === undefined;
    }, baseId);
    await page.locator('#return-orbit').waitFor({ state: 'hidden' });
  });
}

test('Passport reopens Jezero and Moon records from the previous production build', async () => {
  const jezero = { id: 'saved-jezero', outbound: true, landmarks: ['habitat'], arrivedAt: Date.UTC(2026, 10, 4) };
  const moon = { id: 'saved-moon', observed: true, observations: ['earth'], arrivedAt: Date.UTC(2026, 10, 5) };
  await open({ storage: {
    'gse.jezero.latestTrip': JSON.stringify(jezero),
    ['gse.jezero.trip.' + jezero.id]: JSON.stringify(jezero),
    ['gse.moon.trip.' + moon.id]: JSON.stringify(moon),
  } });
  await page.locator('#menu').click();
  await page.locator('#passport').click();
  assert.equal(await page.locator('#footer-menu').isVisible(), false);
  const jezeroEntry = page.locator('#passport-panel details[data-trip-id="saved-jezero"]');
  const moonEntry = page.locator('#passport-panel details[data-trip-id="saved-moon"]');
  await moonEntry.locator('summary').click();
  await moonEntry.getByRole('button', { name: 'Earth View', exact: true }).click();
  await page.locator('#moon-observation-earth[aria-pressed="true"]').waitFor();
  await page.waitForTimeout(2200);
  await page.locator('#moon-postcard-create').click();
  await page.locator('#moon-postcard-download[href^="blob:"]').waitFor();
  const earthPostcard = await page.evaluate(async () => {
    const res = await fetch(document.querySelector('#moon-postcard-download').getAttribute('href'));
    const bmp = await createImageBitmap(await res.blob());
    const c = document.createElement('canvas');
    c.width = bmp.width; c.height = bmp.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(bmp, 0, 0);
    bmp.close();
    const sceneH = Math.floor(c.height * 0.72);
    const { data } = ctx.getImageData(0, 0, c.width, sceneH);
    let lit = 0, colored = 0;
    const total = c.width * sceneH;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (luma > 25) lit++;
      if (Math.max(r, g, b) - Math.min(r, g, b) > 20 && luma > 25) colored++;
    }
    return { width: c.width, height: c.height, litPct: 100 * lit / total, coloredPct: 100 * colored / total };
  });
  assert.equal(earthPostcard.width, 1280);
  assert.ok(earthPostcard.litPct >= 1.5 && earthPostcard.coloredPct >= 0.5, `Moon Earth View postcard must not be blank: ${JSON.stringify(earthPostcard)}`);
  await page.locator('#moon-postcard .postcard-close').click();
  await page.locator('#moon-explore-back-to-passport').click();
  assert.equal(await moonEntry.getAttribute('open'), '');
  assert.equal(await jezeroEntry.count(), 1, 'the legacy latest trip and its archive entry share one Passport record');
  await jezeroEntry.locator('summary').click();
  await jezeroEntry.locator('.passport-trip-postcard').click();
  await page.locator('#jezero-postcard-download[href^="blob:"]').waitFor();
});

test('defaults a first visit to Japanese, while a language link still wins', async () => {
  await open({ savedLanguage: null });
  await statusKind('keyboard');
  assert.equal(await page.locator('html').getAttribute('lang'), 'ja');
  assert.match(await text('#status'), /キーボード操作/);

  await page.goto(baseURL + '/?lang=my');
  await statusKind('keyboard');
  assert.equal(await page.locator('html').getAttribute('lang'), 'my');
});

test('privacy: a model that fails after the camera is granted stops the camera', async () => {
  await open({
    camera: 'fake',
    setup: async (p) => {
      p.__expectedFailure = (url) => url.includes('/models/hand_landmarker');
      await p.route('**/models/hand_landmarker.v1.task', async (route) => {
        await p.waitForFunction(() => window.__cameraStreams.length && document.querySelector('#preview video').readyState >= 2, null, { timeout: 60000 });
        await route.fulfill({ status: 503, body: 'Smoke test: model unavailable' });
      });
    },
  });
  await statusKind('keyboard');
  assert.match(await text('#status'), /Hand tracking failed to load/);
  problems = problems.filter((p) => !/Failed to load resource/.test(p));
  assert.deepEqual(await page.evaluate(() => ({
    states: window.__cameraStreams.flatMap((s) => s.getTracks().map((t) => t.readyState)),
    detached: document.querySelector('#preview video').srcObject === null,
  })), { states: ['ended'], detached: true });
});

test('security: production responses enforce vercel.json CSP, privacy headers, and immutable WASM cache', async () => {
  const docHeaders = {};
  await open({
    path: '/?base=jezero&lang=en',
    setup: (p) => {
      p.on('response', (r) => {
        if (r.request().resourceType() === 'document' && new URL(r.url()).pathname === '/') {
          Object.assign(docHeaders, r.headers());
        }
      });
    },
  });
  await statusKind('keyboard');
  await atJezero();
  await frames(3);
  const wasm = await page.evaluate(async () => {
    const res = await fetch('/native/normal-map-v1.wasm');
    return { status: res.status, cacheControl: res.headers.get('cache-control') };
  });
  assert.equal(wasm.status, 200);
  if (process.env.SMOKE_PREVIEW === '1' || process.env.SMOKE_URL) {
    assert.match(docHeaders['permissions-policy'] ?? '', /camera=\(self\)/);
    assert.equal(docHeaders['x-content-type-options'], 'nosniff');
    assert.equal(docHeaders['referrer-policy'], 'no-referrer');
    assert.match(docHeaders['content-security-policy'] ?? '', /connect-src 'self' data: blob:/);
    assert.match(docHeaders['content-security-policy'] ?? '', /'wasm-unsafe-eval'/);
    assert.equal(wasm.cacheControl, 'public, max-age=31536000, immutable');
  }
});

test('Turn on hand control retries the camera without a reload', async () => {
  await open();
  await statusKind('keyboard');
  await page.locator('#hand-control').click();
  await page.waitForFunction(() => ['loading', 'keyboard'].includes(document.querySelector('#status').dataset.kind));
  await statusKind('keyboard'); // denied again, but asked again: no reload needed
  assert.match(await page.locator('#status').getAttribute('title'), /Camera permission denied/);
});

test('planet card scrolls by touch after rotation and opens Tanegashima', async () => {
  await open({ path: '/?body=earth&lang=my', phone: true, viewport: { width: 393, height: 710 } });
  await statusKind('keyboard');
  await sceneFocus();
  await page.keyboard.press('Enter');
  const visit = page.locator('#info .visit-base');
  await visit.waitFor();
  await page.setViewportSize({ width: 852, height: 292 });
  await frames(4);
  const card = page.locator('#info');
  const box = await card.boundingBox();
  const x = box.x + 48, y = box.y + box.height * 0.78;
  // A locator tap alone scrolls automatically, masking swipes lost to the scene.
  assert.ok(await card.evaluate((el, p) => el.contains(document.elementFromPoint(p.x, p.y)), { x, y }));
  const session = await page.context().newCDPSession(page);
  const swipe = (type, offset) => session.send('Input.dispatchTouchEvent', {
    type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: y - offset }],
  });
  await swipe('touchStart', 0);
  for (let dy = 12; dy < y - 8; dy += 12) await swipe('touchMove', dy);
  await swipe('touchEnd', 0);
  await page.waitForFunction(() => {
    const b = document.querySelector('#info .visit-base');
    const r = b.getBoundingClientRect();
    return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
  }, null, { timeout: 5000 });
  await visit.tap();
  await page.locator('#base-panel').waitFor({ state: 'visible', timeout: 15000 });
});

test('planet card closes by touch in landscape without activating Clean view', async () => {
  await open({ path: '/?body=mars', phone: true, viewport: { width: 844, height: 390 } });
  await statusKind('keyboard');
  await sceneFocus();
  await page.keyboard.press('Enter');
  await page.locator('#info .close').tap({ timeout: 10000 });
  await page.locator('#info').waitFor({ state: 'hidden' });
  assert.equal(await page.locator('body.clean-view').count(), 0);
});

test('planets: arrows switch the focused body, Enter opens its card, Escape closes it', async () => {
  await open({ path: '/?body=venus' });
  await statusKind('keyboard');
  await page.waitForFunction(() => document.querySelector('#focus').textContent === 'Venus');
  await sceneFocus();
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => document.querySelector('#focus').textContent === 'Earth');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !document.querySelector('#info').hidden && /Earth/.test(document.querySelector('#info').textContent));
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('#info').hidden);
});

test('languages: L cycles English → Burmese → Japanese → English', async () => {
  await open();
  await statusKind('keyboard');
  await sceneFocus();
  const langs = [];
  for (let n = 0; n < 3; n++) {
    await page.keyboard.press('l');
    await frames();
    langs.push(await page.evaluate(() => document.documentElement.lang));
  }
  assert.deepEqual(langs, ['my', 'ja', 'en']);
});

test('deep links: a shared link opens that base, view, language and moment (paused); the address follows', async () => {
  await open({ path: '/?base=jezero&view=horizon&lang=ja&date=2061-07-28T12:00Z' });
  await statusKind('keyboard');
  await page.waitForFunction(() => document.body.classList.contains('horizon')); // standing at Jezero
  assert.equal(await page.evaluate(() => document.documentElement.lang), 'ja');
  assert.match(await text('#timebar .date'), /2061/);
  assert.equal(await text('#timebar .pause'), '▶'); // paused at the shared moment
  // Leaving the horizon view and the base: the address follows (no reload, no new history entries).
  const history = await page.evaluate(() => history.length);
  await sceneFocus();
  await page.keyboard.press('o');
  await page.waitForFunction(() => new URLSearchParams(location.search).get('view') === null && !document.body.classList.contains('horizon'));
  assert.equal(new URL(page.url()).searchParams.get('base'), 'jezero');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => new URLSearchParams(location.search).get('body') === 'mars');
  assert.equal(new URL(page.url()).searchParams.get('date'), '2061-07-28T12:00Z'); // still that moment
  assert.equal(await page.evaluate(() => history.length), history);
  await page.keyboard.press('Space'); // time moves on: the date drops out of the address
  await page.waitForFunction(() => !new URLSearchParams(location.search).has('date'));
});

test('first visit for user tests: ?reset forgets what this app saved, before the app reads it', async () => {
  // Saved here: a fixed Low (the suite's default), passport stamps, a weight, and another site's key.
  await open({ path: '/?reset&body=saturn&lang=en', storage: { 'gse.weightKg': '70', 'other.key': 'kept' } });
  await statusKind('keyboard');
  assert.match(await text('#quality'), /Auto/); // not the saved fixed Low
  assert.equal(new URL(page.url()).search, '?body=saturn&lang=en'); // a reload keeps the tester's progress
  assert.deepEqual(await page.evaluate(() => ['gse.quality', 'gse.passport', 'gse.weightKg', 'other.key'].map((k) => localStorage.getItem(k))),
    [null, null, null, 'kept']);
});

test('Jezero: V enters the base, M (no moons) keeps it, Escape leaves', async () => {
  await open({ path: '/?body=mars' }); // V itself is under test here, so only the body comes from a link
  await statusKind('keyboard');
  await sceneFocus();
  await page.keyboard.press('v');
  await atJezero();
  await page.keyboard.press('m');
  await page.waitForFunction(() => /no moons/i.test(document.querySelector('#gesture-flash').textContent));
  assert.equal(await page.locator('#base-panel').isVisible(), true);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('#base-panel').hidden);
});

test('missions: choose a destination and launch from the base panel', async () => {
  await open({ path: '/?base=jezero' });
  await statusKind('keyboard');
  await atJezero();
  await page.locator('#base-tab-travel').click();
  await page.locator('#base-panel .destinations button').filter({ hasText: 'Tranquility Base' }).click();
  await page.locator('#base-panel .launch').click();
  // The countdown, then the trip: the mission overlay says where the rocket is going.
  await page.waitForFunction(() => /Tranquility/.test(document.querySelector('#mission-overlay')?.textContent ?? ''), null, { timeout: 60000 });
});

test('Tanegashima → Tranquility: Picker, flight resume, landing and Return to orbit', async () => {
  // Use a fixed astronomical date and the app's own skip controls. The real
  // clock, flight checkpoint and docking simulation run without test overrides.
  await open({ path: '/?site=ground&base=tanegashima&flags=picker3d&lang=en&date=2026-12-03' });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await statusKind('keyboard');
  await page.locator('#scene[data-site-view="ground"][data-site-detail="ready"]').waitFor({ state: 'attached' });
  await page.locator('#spaceport-ground-canvas').waitFor({ state: 'visible' });
  await page.getByRole('button', { name: /Choose a destination/ }).click();
  const picker = page.locator('#destination-picker');
  await picker.locator('.picker-target[data-base="tranquility"]').click();
  await picker.getByRole('button', { name: /Confirm destination/ }).click();
  const launch = picker.getByRole('button', { name: /Launch/ });
  await launch.waitFor({ state: 'visible' });
  assert.match(await picker.locator('.picker-route').textContent(), /From: Tanegashima[^\n]*\nTo: Tranquility Base/);
  const countdown = page.locator('#mission-overlay .count');
  assert.equal(await countdown.isVisible(), false, 'Confirm must not start the countdown');
  await launch.click();
  await countdown.waitFor({ state: 'visible' });
  await page.getByRole('button', { name: 'Skip launch' }).click();

  const flight = page.locator('#mission-overlay .flying');
  await flight.waitFor({ state: 'visible' });
  assert.match(await flight.textContent(), /Tranquility Base/);
  // Read the checkpoint written by the app, so reload is guaranteed to use a
  // saved mid-flight state and can be checked for progress without dev hooks.
  const beforeReload = await (await page.waitForFunction(() => {
    const saved = JSON.parse(localStorage.getItem('gse.mission.v1'));
    return saved?.phase === 'travel' && saved.trip.elapsed >= 2 ? saved : null;
  })).jsonValue();
  assert.equal(beforeReload.trip.fromId, 'cape');
  assert.equal(beforeReload.trip.toId, 'tranquility');
  await page.reload({ waitUntil: 'domcontentloaded' });
  const resume = page.getByRole('button', { name: 'Continue mission' });
  await resume.waitFor({ state: 'visible' });
  const resumeSummary = page.locator('#resume-mission-summary');
  assert.equal(await resumeSummary.textContent(), 'In flight to Tranquility Base.');
  for (const [lang, title, summary] of [
    ['my', 'သိမ်းထားသော ခရီး', 'Tranquility စခန်း သို့ ပျံသန်းနေဆဲပါ။'],
    ['ja', '保存したミッション', '静かの基地へ飛行中です。'],
    ['en', 'Saved mission', 'In flight to Tranquility Base.'],
  ]) {
    await page.keyboard.press('l');
    await page.locator(`html[lang="${lang}"]`).waitFor();
    assert.equal(await page.locator('#resume-mission').getAttribute('aria-label'), title);
    assert.equal(await resumeSummary.textContent(), summary);
  }
  await resume.click();
  await flight.waitFor({ state: 'visible' });
  assert.match(await flight.textContent(), /Tranquility Base/);
  assert.equal(await countdown.isVisible(), false, 'Continue must not restart the countdown');
  assert.equal(await page.getByRole('button', { name: 'Skip launch' }).isVisible(), false, 'Continue must not replay the launch animation');
  const resumed = await page.evaluate(() => JSON.parse(localStorage.getItem('gse.mission.v1')));
  assert.equal(resumed.phase, 'travel');
  assert.equal(resumed.time, beforeReload.time);
  assert.deepEqual([resumed.trip.fromId, resumed.trip.toId, resumed.trip.seconds],
    ['cape', 'tranquility', beforeReload.trip.seconds]);
  assert.ok(resumed.trip.elapsed >= beforeReload.trip.elapsed, 'Continue must preserve flight progress');

  await page.locator('#mission-overlay .skip').click();
  const autoLand = page.getByRole('button', { name: /Auto-land/ });
  await autoLand.waitFor({ state: 'visible' });
  if ((await autoLand.getAttribute('aria-pressed')) !== 'true') await autoLand.click();
  const arrival = page.locator('#journey-arrival');
  await arrival.getByRole('heading', { name: 'Tranquility Base', exact: true }).waitFor({ timeout: 60000 });
  await arrival.getByRole('button', { name: 'Explore Tranquility Base', exact: true }).click();
  const returnToOrbit = page.getByRole('button', { name: /Return to orbit/ });
  await returnToOrbit.waitFor({ state: 'visible' });
  assert.match(await page.locator('#explore-title').textContent(), /Lunar observation deck/);
  await page.getByRole('button', { name: 'Earth View', exact: true }).waitFor();
  await page.waitForURL(url => url.searchParams.get('view') === 'horizon');
  await returnToOrbit.click();
  const base = page.locator('#base-panel h2', { hasText: 'Tranquility Base' });
  await base.waitFor({ state: 'visible' });
  await page.waitForURL(url => url.searchParams.get('base') === 'tranquility' && !url.searchParams.has('view'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await resume.waitFor({ state: 'visible' });
  assert.equal(await resumeSummary.textContent(), 'At Tranquility Base.');
  await resume.click();
  await base.waitFor({ state: 'visible' });
  assert.equal(await returnToOrbit.isVisible(), false, 'Continue must stay in orbit after returning from the surface');
  assert.equal(new URL(page.url()).searchParams.has('view'), false);
});

test('saved mission names the landing, surface or planned destination', async () => {
  await open({ phone: true, viewport: { width: 844, height: 390 } });
  await page.addInitScript(() => {
    // The previous mission can save on pagehide. Seed the next case after
    // navigation, before the app reads its checkpoint.
    const fixture = sessionStorage.getItem('resume-test-fixture');
    if (fixture) {
      localStorage.setItem('gse.mission.v1', fixture);
      sessionStorage.removeItem('resume-test-fixture');
    }
    // Capture the initial card at insertion, before its per-frame render can fill it in.
    const observer = new MutationObserver(() => {
      const offer = document.getElementById('resume-mission');
      if (!offer) return;
      window.initialResumeOffer = {
        label: offer.getAttribute('aria-label'),
        summary: offer.querySelector('#resume-mission-summary').textContent,
        buttons: [...offer.querySelectorAll('button')].map(button => button.textContent),
      };
      observer.disconnect();
    });
    observer.observe(document, { childList: true, subtree: true });
  });
  const base = { version: 1, savedAt: Date.now(), time: Date.UTC(2026, 11, 3),
    lang: 'en', baseId: 'cape', destinationId: null, phase: 'base', stacked: true, fuel: 1 };
  const dock = { state: { x: 0, z: 0, alt: 1, vx: 0, vz: 0, t: 0, outcome: null },
    auto: false, misses: 0, settle: 0, legT: 0 };
  const cases = [
    { lang: 'ja', checkpoint: { ...base, baseId: 'tranquility', phase: 'docking', dock },
      summary: '静かの基地に着陸中です。' },
    { lang: 'my', checkpoint: { ...base, baseId: 'kraken', outpostExplore: true },
      summary: 'Kraken ကမ်းခြေ ရဲ့ မျက်နှာပြင်ကို လေ့လာနေပါတယ်။', surface: true },
    { lang: 'ja', checkpoint: { ...base, baseId: 'tranquility', lunarExplore: true },
      summary: '静かの基地の地表を探索中です。', surface: true },
    { lang: 'en', checkpoint: { ...base, baseId: 'jezero', lastLandmarkId: null },
      summary: 'Exploring the surface at Jezero Dome.', surface: true },
    { lang: 'en', checkpoint: { ...base, view: 'spaceport', destinationId: 'tranquility' },
      summary: 'On the ground at Tanegashima Spaceport. Selected destination: Tranquility Base.' },
  ];
  for (const { lang, checkpoint, summary, surface } of cases) {
    // Seed supported saved states so the copy can be tested without waiting for approach or landing.
    await page.evaluate(value => sessionStorage.setItem('resume-test-fixture', JSON.stringify(value)), checkpoint);
    await page.goto(`${baseURL}/?lang=${lang}`, { waitUntil: 'domcontentloaded' });
    const continueMission = page.locator('#resume-mission-continue');
    await continueMission.waitFor({ state: 'visible' });
    assert.equal(await page.locator('#resume-mission-summary').textContent(), summary);
    assert.equal(await page.locator('#resume-mission').getAttribute('aria-describedby'), 'resume-mission-summary');
    assert.deepEqual(await page.evaluate(() => window.initialResumeOffer), {
      label: await page.locator('#resume-mission').getAttribute('aria-label'),
      summary,
      buttons: await page.locator('#resume-mission button').allTextContents(),
    });
    const bounds = await continueMission.boundingBox();
    assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 390, 'Continue must fit in landscape');
    if (surface) {
      await continueMission.click();
      await page.waitForURL(url => url.searchParams.get('view') === 'horizon' && url.searchParams.get('base') === checkpoint.baseId);
      await page.locator('body.horizon').waitFor();
    }
  }
});

test('Launch Preview recovers after connectivity drops during the model download', async () => {
  await open({ path: '/?site=ground&base=tanegashima&lang=en', viewport: { width: 844, height: 390 }, phone: true });
  await statusKind('keyboard');
  await page.locator('#scene[data-site-view="ground"][data-site-detail="ready"]').waitFor({ state: 'attached' });
  const context = page.context();
  const modelUrl = '**/spaceport/tanegashima-m03.glb';
  let dropped = false;
  await page.route(modelUrl, async route => {
    if (dropped) return route.continue();
    dropped = true;
    await context.setOffline(true);
    await route.abort('internetdisconnected');
  });
  try {
    const preview = page.locator('#spaceport-view');
    const retry = preview.locator('[data-ui="spaceport-retry"]');
    const play = preview.locator('[data-ui="spaceport-play"]');
    await page.locator('[data-ui="spaceport-entry"]').tap();
    await retry.waitFor({ state: 'visible' });
    assert.ok(dropped, 'the model request must trigger the simulated disconnect');
    assert.equal(await page.evaluate(() => navigator.onLine), false);
    assert.equal(await play.isDisabled(), true);

    await context.setOffline(false);
    await retry.tap();
    await page.waitForFunction(() => !document.querySelector('[data-ui="spaceport-play"]')?.disabled);
    assert.equal(await retry.isVisible(), false);
    await play.tap();
    await page.waitForFunction(() => document.querySelector('[data-ui="spaceport-play"]')?.dataset.state === 'pause');
    await preview.locator('[data-ui="spaceport-close"]').tap();
    await preview.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#spaceport-ground-canvas').isVisible(), true);
  } finally {
    await context.setOffline(false);
    await page.unroute(modelUrl);
  }
});

test('opt-in Launch Preview loads and retries only the lite model from the globe', async () => {
  const models = [];
  const variant = '**/spaceport/tanegashima-m03-lite.glb';
  let abortFirst = true;
  await open({ path: '/?base=tanegashima&lang=en&previewModel=lite', setup: page => {
    page.on('request', request => {
      const path = new URL(request.url()).pathname;
      if (/\/spaceport\/tanegashima-m03(?:-lite)?\.glb$/.test(path)) models.push(path);
    });
    return page.route(variant, route => {
      if (!abortFirst) return route.continue();
      abortFirst = false;
      return route.abort('internetdisconnected');
    });
  } });
  await statusKind('keyboard');
  await page.locator('#scene[data-site-view="globe"]').waitFor();
  assert.deepEqual(models, []);
  const preview = page.locator('#spaceport-view');
  const retry = preview.locator('[data-ui="spaceport-retry"]');
  await page.locator('[data-ui="spaceport-entry"]').click();
  await retry.click();
  const pad = preview.locator('[data-ui="spaceport-view"][data-view="pad"]');
  await pad.click();
  await preview.locator('[data-view="pad"][aria-pressed="true"]').waitFor();
  await preview.locator('[data-ui="spaceport-play"]').click();
  await page.waitForFunction(() => Number(document.querySelector('#spaceport-timeline')?.value) > 0.5);
  await preview.locator('[data-ui="spaceport-close"]').click();
  await preview.waitFor({ state: 'hidden' });
  assert.deepEqual(models, ['/spaceport/tanegashima-m03-lite.glb', '/spaceport/tanegashima-m03-lite.glb']);
});

test('Builder (?flags=build): opens at Jezero and closes again', async () => {
  await open({ path: '/?flags=build&base=jezero' });
  await statusKind('keyboard');
  await atJezero();
  await page.locator('#base-panel .build').click();
  await page.waitForFunction(() => !document.querySelector('#build-panel').hidden);
  await sceneFocus();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('#build-panel').hidden && !document.querySelector('#base-panel').hidden);
});

test('controls keep their keys: Space on Quality changes quality, not the scene', async () => {
  await open();
  await statusKind('keyboard');
  await page.locator('#menu').click();
  const before = await text('#quality');
  await page.locator('#quality').focus();
  await page.keyboard.press('Space');
  await page.waitForFunction((before) => document.querySelector('#quality').textContent !== before, before);
  assert.equal(await page.evaluate(() => localStorage.getItem('gse.quality')), 'high');
  assert.equal(await page.locator('#info').isHidden(), true);
});

test('Astrodynamics Lab leaves room for the webcam and yields to planet info', async () => {
  await open({ path: '/?flags=astrodynamics&body=venus&lang=en', viewport: { width: 1536, height: 680 } });
  const lab = page.locator('#astro-lab-panel');
  await lab.locator('.astro-badge[data-state="worker"]').waitFor();
  // Exercise the real #preview layout without opening a camera.
  await page.locator('#preview').evaluate((el) => {
    el.hidden = false;
  });
  for (const [width, height] of [
    [1536, 680],
    [390, 844],
    [844, 390],
  ]) {
    await page.setViewportSize({ width, height });
    const toggle = lab.locator('[aria-controls="astro-lab-body"]');
    if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
    await lab.locator('.astro-body').waitFor();
    await page.waitForFunction(() => {
      const preview = document.querySelector('#preview').getBoundingClientRect();
      const panel = document.querySelector('#astro-lab-panel').getBoundingClientRect();
      return preview.height > 0 && panel.height > 0 && panel.bottom + 10 <= preview.top;
    });
  }
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.locator('#scene').evaluate((canvas) => {
    canvas.tabIndex = -1;
    canvas.focus();
  });
  await page.keyboard.press('Enter');
  const info = page.locator('#info');
  await info.waitFor();
  await lab.waitFor({ state: 'hidden' });
  for (const selector of ['.close', '.chip']) {
    await info.locator(selector).first().click({ trial: true });
  }
  await info.locator('.close').click();
  await lab.waitFor();
});

test('Astrodynamics Lab remains scrollable beside a live camera in short landscape', async () => {
  await open({ path: '/?flags=astrodynamics&lang=en', phone: true, camera: 'fake', viewport: { width: 856, height: 226 } });
  const panel = page.locator('#astro-lab-panel');
  const toggle = panel.locator('[aria-controls="astro-lab-body"]');
  const preview = page.locator('#preview');
  await preview.waitFor();
  await panel.locator('.astro-badge[data-state="worker"]').waitFor();
  for (const [width, height] of [[856, 226], [568, 232]]) {
    await page.setViewportSize({ width, height });
    await toggle.tap();
    await frames(3);
    const box = await panel.boundingBox();
    const camera = await preview.boundingBox();
    assert.ok(box.x + box.width + 10 <= camera.x, `lab clears the camera column at ${width}`);
    assert.ok(box.y >= 0 && box.y + box.height <= height && box.height >= 44);
    await panel.getByRole('button', { name: 'SSO J₂' }).tap();
    await panel.locator('.astro-badge[data-state="worker"]').waitFor();
    assert.match(await panel.locator('.astro-subtitle').textContent(), /J₂/);
    const footer = panel.locator('.astro-footer');
    await footer.scrollIntoViewIfNeeded();
    assert.ok(await footer.evaluate(el => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.bottom - 2));
    }), `last metric is reachable at ${width}`);
    // Wake the idle HUD after scrolling, then hit-test both controls in the same frame.
    await page.mouse.move(width / 2, height / 2);
    await page.waitForFunction(() => !document.body.classList.contains('immersive'));
    assert.ok(await page.evaluate(() => ['#preview .preview-toggle', '#camera-off'].every(selector => {
      const el = document.querySelector(selector);
      const r = el.getBoundingClientRect();
      return r.height > 0 && el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    })), `camera controls remain reachable at ${width}`);
    await toggle.tap();
    assert.ok(await panel.locator('.astro-body').isHidden());
  }
});

test('Astrodynamics Lab keeps keyboard focus across successive flight-time reports', async () => {
  await open({ path: '/?flags=astrodynamics&date=2026-11-15&lang=en' });
  const lab = page.locator('#astro-lab-panel');
  const slider = lab.getByRole('slider');
  const ready = lab.locator('.astro-badge[data-state="worker"]');
  await ready.waitFor();
  assert.equal(await slider.inputValue(), '200');
  await slider.focus();
  for (const days of [205, 210]) {
    // Press via the page so Playwright cannot refocus a replacement input between results.
    await page.keyboard.press('ArrowRight');
    await lab.locator('.astro-metric').filter({ hasText: `${days} d TOF` }).waitFor();
    await ready.waitFor();
    assert.equal(await slider.inputValue(), String(days));
    assert.ok(await slider.evaluate(el => document.activeElement === el), `slider lost focus at ${days} days`);
  }
});

test('Astrodynamics Lab clears a previous result on Worker timeout and restores only the retried report', async () => {
  await open({ path: '/?flags=astrodynamics&lang=en' });
  const lab = page.locator('#astro-lab-panel');
  const ready = lab.locator('.astro-badge[data-state="worker"]');
  await ready.waitFor();
  await lab.getByText('Focus Sun', { exact: true }).waitFor();
  // Drop only the next SSO request so the real timeout and replacement Worker stay exercised.
  await page.evaluate(() => {
    const send = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (...args) {
      if (args[0]?.id !== 'sso-j2') return send.apply(this, args);
      Worker.prototype.postMessage = send;
    };
  });
  await lab.getByRole('button', { name: 'SSO J₂' }).click();
  const assertCleared = async () => {
    assert.equal(await lab.locator('.astro-metric, .astro-legend-item, .astro-chart-svg').count(), 0);
    assert.equal(await lab.locator('.astro-subtitle').textContent(), '');
    assert.equal(await lab.locator('.astro-footer').textContent(), '');
    assert.equal(await lab.getByRole('button', { name: /^Focus / }).count(), 0);
  };
  await lab.locator('.astro-badge[data-state="running"]').waitFor();
  await assertCleared();
  await lab.locator('.astro-badge[data-state="error"]').waitFor();
  await assertCleared();
  await lab.getByRole('button', { name: 'Retry' }).click();
  await ready.waitFor();
  await lab.getByText('Focus Earth', { exact: true }).waitFor();
  assert.match(await lab.locator('.astro-subtitle').innerText(), /J₂/);
  assert.ok((await lab.locator('.astro-metric').count()) > 0);
});

test('Astrodynamics Lab loads its Worker and hides in clean, photo, and ground views', async () => {
  const requested = new Map();
  await open({
    path: '/?flags=astrodynamics&date=2026-11-15&lang=en',
    setup: (p) => {
      const origin = new URL(baseURL).origin;
      p.on('request', (request) => {
        const url = new URL(request.url());
        if (url.origin === origin && !requested.has(url.pathname)) requested.set(url.pathname, request);
      });
    },
  });
  const panel = page.locator('#astro-lab-panel');
  await panel.locator('.astro-badge[data-state="worker"]').waitFor();
  if (productionPreview) {
    for (const chunk of ['astrodynamicsLab', 'astro.worker']) {
      const prefix = `/assets/${chunk}-`;
      const matches = [...requested].filter(([path]) => path.startsWith(prefix) && path.endsWith('.js'));
      assert.ok(matches.length > 0, `astrodynamics startup must request ${chunk}`);
      for (const [path, request] of matches) {
        const response = await request.response();
        assert.ok(response?.ok(), `Startup chunk ${path} must load successfully`);
        assert.match(response.headers()['content-type'] ?? '', /javascript/i, path);
      }
    }
  }

  await page.locator('#clean-view').click();
  await panel.waitFor({ state: 'hidden' });
  await page.keyboard.press('Escape');
  await panel.waitFor({ state: 'visible' });

  await panel.evaluate((element) => {
    const observer = new MutationObserver(() => {
      if (element.hidden && document.body.classList.contains('photo-mode')) {
        element.dataset.hiddenDuringPhoto = 'true';
        observer.disconnect();
      }
    });
    observer.observe(element, { attributeFilter: ['hidden'] });
  });
  const photo = page.waitForEvent('download');
  await page.locator('#menu').click();
  await page.locator('#footer-menu #photo').click();
  await photo;
  await page.waitForFunction(() => document.querySelector('#astro-lab-panel')?.dataset.hiddenDuringPhoto === 'true');
  await panel.waitFor({ state: 'visible' });

  await page.goto(`${baseURL}/?flags=astrodynamics&site=ground&base=tanegashima&lang=en`);
  await page.locator('#scene[data-site-view="ground"][data-site-detail="ready"]').waitFor({ state: 'attached' });
  await panel.waitFor({ state: 'attached' });
  await panel.waitFor({ state: 'hidden' });
});

for (const [width, height] of [[390, 844], [844, 390]]) {
  test(`Astrodynamics Lab stays usable on a ${width}×${height} touch screen`, async () => {
    await open({ path: '/?flags=astrodynamics&lang=en', phone: true, viewport: { width, height } });
    const panel = page.locator('#astro-lab-panel');
    const toggle = panel.locator('.astro-header button[aria-expanded]');
    const body = panel.locator('.astro-body');
    await toggle.waitFor();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.ok(await body.isHidden());
    await toggle.tap();
    await panel.locator('.astro-badge[data-state="worker"]').waitFor();
    const rect = await panel.boundingBox();
    const hud = await page.locator('header.hud').boundingBox();
    assert.ok(rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= width && rect.y + rect.height <= height);
    assert.ok(!hud || rect.y >= hud.y + hud.height || rect.x >= hud.x + hud.width, 'clear the HUD');
    assert.ok(await body.evaluate((el) => el.scrollWidth <= el.clientWidth), 'no horizontal clipping');
    const footer = panel.locator('.astro-footer');
    await footer.scrollIntoViewIfNeeded();
    assert.ok(await footer.evaluate((el) => {
      const box = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(box.x + box.width / 2, box.bottom - 2));
    }), 'last result is reachable');
    await toggle.tap();
    assert.ok(await body.isHidden());
  });
}

test('photo: Settings groups Photo and Passport and closes before saving a PNG', async () => {
  await open();
  await statusKind('keyboard');
  assert.deepEqual(await page.locator('.footer-links > button').evaluateAll(nodes => nodes.map(n => n.id)), ['menu']);
  await page.locator('#menu').click();
  assert.equal(await page.locator('#footer-menu #passport').isVisible(), true);
  const received = page.waitForEvent('download');
  await page.locator('#footer-menu #photo').click();
  assert.equal(await page.locator('#footer-menu').isVisible(), false);
  const png = await readFile(await (await received).path());
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.ok(png.readUInt32BE(16) > 0 && png.readUInt32BE(20) > 0);
});

test('photo: touch still saves a PNG without AudioContext', async () => {
  await open({
    phone: true,
    viewport: { width: 390, height: 664 },
    setup: p => p.addInitScript(() => {
      Object.defineProperty(window, 'AudioContext', { value: undefined, configurable: true });
    }),
  });
  await statusKind('keyboard');
  await page.locator('#menu').tap();
  const received = page.waitForEvent('download');
  await page.locator('#footer-menu #photo').tap();
  const png = await readFile(await (await received).path());
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
});

test('photo: denied Share lets the user save the same PNG without taking another photo', async () => {
  await open({
    phone: true,
    viewport: { width: 390, height: 664 },
    setup: p => p.addInitScript(() => {
      Object.defineProperties(navigator, {
        canShare: { value: () => true },
        share: { value: async ({ files }) => {
          window.__deniedPhoto = files[0];
          throw new DOMException('Sharing denied', 'NotAllowedError');
        } },
      });
    }),
  });
  await statusKind('keyboard');
  const downloads = [];
  page.on('download', file => downloads.push(file));
  await page.locator('#menu').tap();
  await page.locator('#footer-menu #photo').tap();
  await page.locator('#photo-toast .share').tap();
  await page.waitForFunction(() => !!window.__deniedPhoto);
  const save = page.locator('#photo-toast .save');
  await save.waitFor({ state: 'visible', timeout: 4000 });
  assert.equal(downloads.length, 0);
  const received = page.waitForEvent('download');
  await save.tap();
  const file = await received;
  const png = await readFile(await file.path());
  assert.equal(file.suggestedFilename(), await page.evaluate(() => window.__deniedPhoto.name));
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(png.length, await page.evaluate(() => window.__deniedPhoto.size));
  assert.equal(downloads.length, 1);
});

test('phone: the base panel is readable and the footer menu reaches Quality', async () => {
  await open({ path: '/?base=jezero', phone: true, viewport: { width: 390, height: 844 } });
  await statusKind('keyboard');
  await atJezero();
  assert.equal(await page.locator('#base-panel').isVisible(), true);
  await page.locator('#menu').tap();
  await page.locator('#quality').waitFor({ state: 'visible' });
  assert.match(await text('#quality'), /Quality/);
});

test('Mars with every flag off: Jezero shows only the finished redesigns, draws, and its horizon view works', async () => {
  await open({ path: '/?base=jezero' }); // no ?flags: cinematic, operations and Build stay off
  await statusKind('keyboard');
  await atJezero();
  assert.equal(await page.locator('#base-panel .build').count(), 0, 'no Build without ?flags=build');
  assert.equal(await page.locator('#cinematic-panel').count(), 0, 'no cinematic camera without ?flags=cinematic'); // its code loads only with the flag
  await frames(10);
  // Something is drawn: the base view is not a flat colour.
  const shot = await sharp(await page.locator('#scene').screenshot()).greyscale().stats();
  assert.ok(shot.channels[0].stdev > 8, `the scene is drawn (stdev ${shot.channels[0].stdev.toFixed(1)})`);
  await sceneFocus();
  await page.keyboard.press('o');
  await page.waitForFunction(() => document.body.classList.contains('horizon'));
  await page.keyboard.press('o');
  await page.waitForFunction(() => !document.body.classList.contains('horizon') && !document.querySelector('#base-panel').hidden);
});

for (const debugPath of ['/?debug&base=jezero', '/?debug=&base=jezero']) {
test(`debug report: ${debugPath} shows its lines without a camera, and Copy report copies the link and lines`, async () => {
  await open({ path: debugPath, permissions: ['clipboard-read', 'clipboard-write'] });
  await statusKind('keyboard');
  await atJezero();
  await page.waitForFunction(() => /quality /.test(document.querySelector('#debug-stats').textContent));
  assert.equal(await page.locator('#debug-stats').isVisible(), true, 'the stats show even with the camera denied');
  await page.locator('#preview .debug-copy').click();
  await page.waitForFunction(() => document.querySelector('#preview .debug-copy').textContent.includes('Copied'));
  const report = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(report, /debug report/);
  const linkLine = report.match(/^link\s+(\S+)$/m);
  assert.ok(linkLine, 'the copied report contains a link');
  const reportURL = new URL(linkLine[1]);
  assert.equal(reportURL.href, page.url(), 'the copied link matches the current address');
  assert.equal(reportURL.origin, new URL(baseURL).origin);
  assert.equal(reportURL.pathname, '/');
  // URLSearchParams serializes the empty ?debug flag as ?debug= when views update the URL.
  assert.deepEqual([...reportURL.searchParams.entries()].sort(), [['base', 'jezero'], ['debug', ''], ['lang', 'en']]);
  assert.match(report, /^res\s+/m);
  assert.match(report, /^quality\s+/m);
});
}

test('guided prototype: Burmese passenger review, destination and automatic launch remain visible', async () => {
  await open({path:'/?flags=astrolife,guided&base=jezero&lang=my',viewport:{width:390,height:844}});
  await statusKind('keyboard');
  await page.waitForFunction(()=>!document.querySelector('#base-panel').hidden);
  const guided = page.locator('#guided-mission');
  const waitForStage = stage => page.locator(`#guided-mission[data-stage="${stage}"]`).waitFor();
  const action = guided.locator(':scope > button');
  await waitForStage('idle');
  await action.click();
  await waitForStage('review');
  await action.click();
  await waitForStage('destination');

  const destination = guided.locator(':scope > div button').first();
  await destination.click();
  await guided.locator('button[aria-pressed="true"]').waitFor();
  await action.click();
  await waitForStage('outbound');

  try {
    await page.locator('#mission-overlay.is-flight').waitFor({ state:'visible', timeout:60000 });
  } catch (error) {
    const state = await page.evaluate(() => ({
      stage: document.querySelector('#guided-mission')?.getAttribute('data-stage'),
      overlay: document.querySelector('#mission-overlay')?.className,
      overlayHidden: document.querySelector('#mission-overlay')?.hidden,
      countdown: document.querySelector('#mission-overlay .count')?.textContent,
      guidedInstruction: document.querySelector('#guided-mission .guided-instruction')?.textContent,
      bodyClasses: document.body.className,
    }));
    throw new Error(`Guided journey did not reach visible flight: ${JSON.stringify(state)}`, { cause: error });
  }
  assert.equal(await page.locator('#guided-mission').isVisible(),true);
  const gap=await page.evaluate(()=>document.querySelector('#mission-hud').getBoundingClientRect().top-document.querySelector('header.hud').getBoundingClientRect().bottom);
  assert.ok(gap>=0,`guided header overlaps mission HUD by ${-gap}px`);
});

test('AstroLife (?flags=astrolife): the hub opens first, and the camera waits for the explorer and stops for the hub', async () => {
  const checkpoint = JSON.stringify({
    version: 1, savedAt: Date.now(), time: Date.now(), lang: 'en',
    baseId: 'cape', destinationId: 'jezero', stacked: false, fuel: 1, phase: 'base',
  });
  await open({ path: '/?flags=astrolife', camera: 'fake', storage: { 'gse.mission.v1': checkpoint } });
  await page.locator('#shell h2').waitFor();
  assert.match(await text('#shell h2'), /Where to next/);
  assert.match(await text('#shell .shell-notice'), /fictional simulation/);
  // Behind the shell the scene takes no shortcuts: → would change the planet, V would fly to a base.
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('v');
  await frames(10);
  assert.equal(await page.evaluate(() => window.__cameraAsks), 0, 'no camera request before the explorer opens');
  await page.getByRole('button', { name: 'Open the explorer' }).click();
  await page.waitForFunction(() => document.querySelector('#shell').hidden && window.__cameraAsks === 1);
  assert.equal(await text('#focus'), 'Mars'); // the hub's world, and no base entered by the V behind the shell
  assert.equal(await page.locator('#base-panel').isVisible(), false);
  await sceneFocus();
  await page.keyboard.press('ArrowRight');
  await page.waitForFunction(() => document.querySelector('#focus').textContent === 'Jupiter');
  // Back to the hub: the camera stops, and the address names no view (a reload opens the hub).
  await page.locator('#to-hub').click();
  await page.locator('#shell h2').waitFor();
  await page.waitForFunction(() => window.__cameraStreams.length > 0 && window.__cameraStreams.every((s) => s.getTracks().every((t) => t.readyState === 'ended')));
  await page.waitForFunction(() => location.search === '?flags=astrolife&lang=en');
  assert.equal(await page.evaluate(() => localStorage.getItem('gse.mission.v1')), checkpoint);
});

test('AstroLife releases a late camera grant after retry and returning to the hub', async () => {
  await open({ path: '/?flags=astrolife', camera: 'fake', delayFirstCamera: true });
  const explorer = page.getByRole('button', { name: 'Open the explorer' });
  await explorer.click();
  await page.waitForFunction(() => typeof window.__allowFirstCamera === 'function');
  await statusKind('keyboard');
  assert.match(await page.locator('#status').getAttribute('title'), /Camera did not respond/);

  await page.locator('#hand-control').click();
  await page.waitForFunction(() => window.__cameraAsks === 2 && window.__cameraStreams.length === 1 &&
    document.querySelector('#preview video').srcObject === window.__cameraStreams[0] &&
    window.__cameraStreams[0].getVideoTracks()[0].readyState === 'live');
  await page.locator('#to-hub').click();
  await heading(/Where to next/);
  await page.evaluate(() => window.__allowFirstCamera());
  await page.waitForFunction(() => window.__cameraStreams.length === 2 &&
    window.__cameraStreams.every(stream => stream.getVideoTracks()[0].readyState === 'ended') &&
    document.querySelector('#preview video').srcObject === null);

  await explorer.click();
  await page.waitForFunction(() => window.__cameraAsks === 3 && window.__cameraStreams.length === 3 &&
    document.querySelector('#preview video').srcObject === window.__cameraStreams[2] &&
    window.__cameraStreams[2].getVideoTracks()[0].readyState === 'live');
});

test('AstroLife: the hub, a destination and the list on a phone, in every language, then on to a base', async () => {
  await open({ path: '/?flags=astrolife', viewport: { width: 390, height: 844 }, phone: true });
  await heading(/Where to next/);
  await page.getByRole('button', { name: 'See the journey' }).click();
  await heading(/^Jezero Dome$/);
  const facts = await text('#shell .al-facts');
  assert.match(facts, /fictional/); // the 2126 timetable is made up, and says so
  assert.match(facts, /real/); // the distance today is not
  await page.keyboard.press('Escape'); // back a screen
  await heading(/Where to next/);
  await page.getByRole('button', { name: 'Destinations', exact: true }).click();
  await heading(/^Destinations$/);
  assert.equal(await page.locator('#shell [data-destination]').count(), 4);
  for (const lang of ['my', 'ja', 'en']) {
    await page.locator('#shell .shell-bar button').click();
    await page.waitForFunction((lang) => document.documentElement.lang === lang, lang);
    assert.equal(await page.locator('#shell-panel').evaluate((p) => p.scrollWidth <= p.clientWidth), true, `no sideways scroll in ${lang}`);
  }
  await page.getByRole('button', { name: 'Explore in 3D: Tranquility Base' }).click();
  await page.waitForFunction(() => document.querySelector('#shell').hidden && /Tranquility/.test(document.querySelector('#base-panel:not([hidden]) h2')?.textContent ?? ''));
});

test('AstroLife: book Tanegashima → Jezero once, keep it across a reload, then cancel it', async () => {
  await open({ path: '/?flags=astrolife' });
  await heading(/Where to next/);
  await page.getByRole('button', { name: 'See the journey' }).click();
  await page.getByRole('button', { name: 'Book this journey' }).click();
  await heading(/Who.s travelling/);
  await page.getByRole('button', { name: 'Continue' }).click(); // no name yet
  await page.waitForFunction(() => /Enter a nickname/.test(document.querySelector('#al-name-error:not([hidden])')?.textContent ?? ''));
  assert.equal(await page.locator('#al-name').getAttribute('aria-invalid'), 'true');
  await page.locator('#al-name').fill('  Ada   Lovelace ');
  await page.getByRole('radio', { name: 'Avatar 3' }).check();
  await page.keyboard.press('Enter'); // the form submits from the keyboard too
  await heading(/Departure and cabin/);
  await page.getByRole('radio', { name: /AL216/ }).check();
  await page.getByRole('radio', { name: /Observation suite/ }).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await heading(/Check and confirm/);
  const review = await text('#shell .al-facts');
  for (const part of [/🌍 Ada Lovelace/, /AL216/, /Observation suite/, /21,000 credits/, /fictional/]) assert.match(review, part);
  await page.getByRole('button', { name: 'Confirm booking' }).click();
  await heading(/Your journey/);
  assert.match(await text('#shell [role="status"]'), /Booking confirmed/);
  const ref = await text('#shell .al-ref');
  assert.match(ref, /^AL-[0-9A-HJKMNP-TV-Z]{5}$/);
  await page.keyboard.press('Escape'); // back goes home, not to the confirm step
  await heading(/Where to next/);
  assert.equal(await page.locator(`#shell [data-booking="${ref}"]`).count(), 1);
  await page.reload({ waitUntil: 'domcontentloaded' }); // kept on the device
  await page.locator(`#shell [data-booking="${ref}"]`).waitFor();
  await page.getByRole('button', { name: 'View booking' }).click();
  await page.getByRole('button', { name: 'Cancel booking' }).click();
  await page.getByRole('button', { name: /Press again to confirm/ }).click();
  await page.waitForFunction(() => document.querySelector('#shell .al-status')?.textContent === 'Cancelled');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('gse.astrolife')));
  assert.deepEqual(saved.bookings.map((b) => [b.ref, b.status, b.traveller.name]), [[ref, 'cancelled', 'Ada Lovelace']]);
  await page.getByRole('button', { name: 'Destinations', exact: true }).click();
  await page.getByRole('button', { name: 'Details: Jezero Dome' }).click();
  await page.getByRole('button', { name: 'Book this journey' }).waitFor(); // nothing under way: Jezero can be booked again
});

test('AstroLife: check in, the pass’s souvenir link opens as a keepsake, and a hostile link is ignored', async () => {
  const booking = {
    ref: 'AL-9NH92', attempt: 'smoke-attempt-01', traveller: { name: 'Ada', avatar: 'a2' }, from: 'cape', to: 'jezero',
    departure: 'AL216', cabin: 'suite', status: 'confirmed', createdAt: Date.UTC(2026, 9, 30),
  };
  await open({
    path: '/?flags=astrolife', permissions: ['clipboard-read', 'clipboard-write'],
    storage: { 'gse.astrolife': JSON.stringify({ v: 1, traveller: booking.traveller, bookings: [booking] }) },
  });
  await page.getByRole('button', { name: 'View booking' }).click();
  await page.getByRole('button', { name: 'Check in' }).click();
  await page.waitForFunction(() => document.querySelector('#shell .al-status')?.textContent === 'Checked in');
  assert.equal(await page.getByRole('button', { name: 'Check in' }).count(), 0); // checked in once, and no button to do it again
  assert.equal(await page.locator('#shell .al-pass svg.al-qr title').textContent(), 'Souvenir QR code: opens this pass as a keepsake on any phone');
  await page.getByRole('button', { name: 'Copy souvenir link' }).click();
  await page.waitForFunction(() => /Copied/.test(document.querySelector('#shell .al-pass .al-actions')?.textContent ?? ''));
  const link = new URL(await page.evaluate(() => navigator.clipboard.readText()));
  assert.equal(link.search, '?flags=astrolife&lang=en'); // the pass is only after the #, which never reaches a server
  assert.deepEqual(Object.fromEntries(new URLSearchParams(link.hash.slice(1))), { souvenir: '1', ref: 'AL-9NH92', nick: 'Ada', av: 'a2', fl: 'AL216', cab: 'suite' });

  await page.goto(link.href); // only the # changes: the open shell picks it up
  await heading(/^Ada’s journey to Jezero Dome$/);
  assert.match(await text('#shell .al-pass'), /🛸 Ada/);
  await page.getByRole('button', { name: 'Plan your own journey' }).click();
  await heading(/Where to next/);
  assert.equal(await page.evaluate(() => location.hash), ''); // a reload won't bring the souvenir back

  // Markup in a link is never markup: the whole souvenir is refused, and nothing runs or appears.
  const hostile = `${baseURL}/?flags=astrolife#souvenir=1&ref=AL-9NH92&nick=${encodeURIComponent('<img src=x onerror="window.__pwned=1">')}&av=a3&fl=AL216&cab=suite`;
  await page.goto(hostile);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await heading(/Where to next/);
  assert.deepEqual(await page.evaluate(() => [window.__pwned, document.querySelectorAll('img').length, document.querySelector('#shell').textContent.includes('onerror')]), [undefined, 0, false]);
});

test('AstroLife: board, fly Tanegashima → Jezero on the 2127 departure, land, earn the stamp once; free roam gets its date back', async () => {
  const booking = {
    ref: 'AL-J0RNY', attempt: 'smoke-attempt-02', traveller: { name: 'Ada', avatar: 'a4' }, from: 'cape', to: 'jezero',
    departure: 'AL216', cabin: 'window', status: 'checkedIn', createdAt: Date.UTC(2026, 9, 30), checkedInAt: Date.UTC(2026, 9, 30, 1),
  };
  await open({
    // Free roam advances a week per second. Pin it before reading the date so
    // the clock cannot cross New Year between opening the hub and boarding.
    path: '/?flags=astrolife&date=2026-06-15T12:00Z',
    storage: { 'gse.astrolife': JSON.stringify({ v: 1, traveller: booking.traveller, bookings: [booking] }), 'gse.autoLand': '1' },
  });
  const year = () => page.evaluate(() => /\b(\d{4})\b/.exec(document.querySelector('#timebar .date').textContent)?.[1]);
  await heading(/Where to next/); // drawn: the time bar has its date
  const before = await text('#timebar .date');
  assert.equal(await year(), '2026');
  assert.equal(await text('#timebar .pause'), '▶');
  await page.getByRole('button', { name: 'View booking' }).click();
  await page.getByRole('button', { name: 'Begin journey' }).click();
  // The explorer, at the spaceport, with Jezero chosen and the clock on the departure: fiction, and labelled so.
  await page.waitForFunction(() => document.querySelector('#shell').hidden && /Tanegashima Spaceport/.test(document.querySelector('#base-panel:not([hidden]) h2')?.textContent ?? ''));
  assert.match(await text('#journey-banner'), /^Simulation AL-J0RNY · Tanegashima Spaceport → Jezero Dome · ready/);
  assert.equal(await year(), '2127');
  await page.locator('#base-panel .launch').click();
  await page.waitForFunction(() => /Jezero/.test(document.querySelector('#mission-overlay')?.textContent ?? ''), null, { timeout: 60000 });
  await page.waitForFunction(() => /on the way to Jezero Dome/.test(document.querySelector('#journey-banner').textContent));
  await sceneFocus();
  await page.keyboard.press('Enter'); // skip ahead to the approach; auto-land takes it down
  await page.waitForFunction(() => /arrived at Jezero Dome · journey stamp collected/.test(document.querySelector('#journey-banner').textContent), null, { timeout: 90000 });
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('gse.astrolife')).bookings[0]);
  const done = await saved();
  assert.equal(done.status, 'completed');
  assert.ok(done.departedAt <= done.completedAt);
  // Free roam: leaving the base ends the journey, and the visitor's own date comes back.
  await sceneFocus();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.querySelector('#journey-banner').hidden);
  assert.equal(await text('#timebar .date'), before);
  assert.equal(await text('#timebar .pause'), '▶');
  // AstroLife opens on the completed journey; the stamp was earned once.
  await page.locator('#to-hub').click();
  await page.waitForFunction(() => /Journey complete/.test(document.querySelector('#shell .al-stamp')?.textContent ?? ''));
  assert.equal((await saved()).completedAt, done.completedAt);
});

test('AstroLife: the passport holds the journey stamp, the postcard is a PNG of it, and Forget deletes everything', async () => {
  const done = {
    ref: 'AL-P0STC', attempt: 'smoke-attempt-03', traveller: { name: 'Ada', avatar: 'a4' }, from: 'cape', to: 'jezero',
    departure: 'AL216', cabin: 'suite', status: 'completed', createdAt: Date.UTC(2026, 9, 30),
    checkedInAt: Date.UTC(2026, 9, 30, 1), departedAt: Date.UTC(2026, 9, 30, 2), completedAt: Date.UTC(2026, 9, 30, 3),
  };
  await open({ path: '/?flags=astrolife', storage: { 'gse.astrolife': JSON.stringify({ v: 1, traveller: done.traveller, bookings: [done] }) } });
  await heading(/Where to next/);
  await page.getByRole('button', { name: 'Passport', exact: true }).click();
  await heading(/^🚀 Ada$/);
  assert.match(await text('#shell .al-lead'), /1 of 4 destinations stamped/);
  assert.equal(await page.locator('#shell [data-stamp="jezero"]').count(), 1);
  assert.match(await text('#shell [data-stamp="jezero"]'), /Arrived Mar 15, 2127/); // departure + the 9-day crossing (fiction)
  await page.locator('#shell [data-stamp="jezero"] button').click();
  await page.waitForFunction(() => /Journey complete/.test(document.querySelector('#shell .al-stamp')?.textContent ?? ''));
  await page.getByRole('button', { name: 'Make a postcard' }).click();
  await page.waitForFunction(() => document.querySelector('#shell .al-postcard img')?.naturalWidth === 1600);
  assert.equal(await page.locator('#shell .al-postcard img').getAttribute('alt'), 'Postcard from Jezero Dome');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save postcard' }).click()]);
  assert.equal(download.suggestedFilename(), 'astrolife-postcard-AL-P0STC.png');
  const png = await readFile(await download.path());
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const { width, height } = await sharp(png).metadata();
  assert.deepEqual([width, height], [1600, 1000]);
  // Forget: everything AstroLife kept on this device goes.
  await page.getByRole('button', { name: 'Passport', exact: true }).click();
  await page.getByRole('button', { name: 'Forget AstroLife on this device' }).click();
  await page.getByRole('button', { name: /Press again to confirm/ }).click();
  await heading(/Where to next/);
  assert.equal(await page.evaluate(() => localStorage.getItem('gse.astrolife')), null);
  await page.getByRole('button', { name: 'Passport', exact: true }).click();
  assert.match(await text('#shell .al-empty'), /No stamps yet/);
});

test('AstroLife accessibility basics: every screen, in every language, has a heading and only named controls', async () => {
  await open({ path: '/?flags=astrolife', viewport: { width: 390, height: 844 }, phone: true });
  await heading(/Where to next/);
  const audit = () => page.evaluate(() => {
    const shell = document.querySelector('#shell');
    const name = (el) => (el.getAttribute('aria-label') || el.labels?.[0]?.textContent || el.textContent || '').trim();
    const unnamed = [...shell.querySelectorAll('button, a[href], input, [role="img"]')]
      .filter((el) => !(name(el) || el.querySelector('title')?.textContent)).map((el) => el.outerHTML.slice(0, 80));
    const panel = document.querySelector('#shell-panel');
    return {
      unnamed,
      title: document.getElementById(shell.getAttribute('aria-labelledby'))?.textContent ?? null,
      lang: document.documentElement.lang,
      sideways: panel.scrollWidth > panel.clientWidth,
    };
  });
  // Every screen that needs no booking: hub, destinations, a destination, the three booking steps, the passport.
  const screens = [
    async () => {},
    async () => page.locator('#shell .shell-tabs button').nth(1).click(),
    async () => page.locator('#shell [data-destination="jezero"] button').first().click(),
    async () => page.locator('#shell .al-actions button.primary').first().click(), // book
    async () => { await page.locator('#al-name').fill('Ada'); await page.keyboard.press('Enter'); },
    async () => page.locator('#shell form button[type="submit"]').click(),
    async () => page.locator('#shell .shell-tabs button').nth(2).click(),
  ];
  for (const [i, lang] of ['en', 'my', 'ja'].entries()) {
    if (i) {
      await page.locator('#shell .shell-tabs button').first().click();
      await page.locator('#shell .shell-bar button').click();
      await page.waitForFunction((lang) => document.documentElement.lang === lang, lang);
    }
    for (const [n, go] of screens.entries()) {
      await go();
      await frames(2);
      const a = await audit();
      assert.deepEqual(a.unnamed, [], `${lang} screen ${n}: unnamed controls`);
      assert.ok(a.title?.trim(), `${lang} screen ${n}: the dialog has a title`);
      assert.equal(a.lang, lang);
      assert.equal(a.sideways, false, `${lang} screen ${n}: sideways scroll`);
    }
  }
});
