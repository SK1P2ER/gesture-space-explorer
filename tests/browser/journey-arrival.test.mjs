// SPCE-LINE Orbital Journey (Sprint 2): journey status and the Jezero arrival, Tanegashima → Jezero only.
//   node --test --test-concurrency=1 tests/browser/journey-arrival.test.mjs
// Dev server; the mission is driven through the dev-only window.__app (intents on the bus, the flight shortened by
// moving trip.elapsed, auto-land). Synthetic: no camera, no real hand. Chromium, a fresh profile per test.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { mkdirSync } from 'node:fs';
import { warmUp } from './helpers/warmup.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const SHOTS = process.env.JOURNEY_SHOTS ?? null; // optional folder for review screenshots
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
let server, browser, url;
before(async () => {
  server = await createServer({ root, logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  url = server.resolvedUrls.local[0].replace(/\/$/, '');
  await warmUp(chromium, url);
  browser = await chromium.launch({ headless: true, ...(process.platform === 'win32' ? { args: ['--use-gl=angle', '--use-angle=d3d11'] } : {}) });
});
after(async () => { await browser?.close(); await server?.close(); });

// How long the app may take to answer. Without a graphics card (Linux CI) a frame takes half a second or more, and the
// clock of a flight moves by a limited step each frame: the end of a skipped flight alone took up to 6 s there.
const SOON = process.platform === 'win32' ? 5000 : 30000;
// A whole landing at Tanegashima is about 130 such steps: 73 s with software drawing here, up to 90 s and more there.
const LONG = process.platform === 'win32' ? 90000 : 240000;
const DESK = { width: 1280, height: 800 }, PHONE = { width: 390, height: 844 }, LAND = { width: 844, height: 390 };

async function open(query, { viewport = DESK, reducedMotion = 'reduce', hasTouch = false } = {}) {
  const context = await browser.newContext({ reducedMotion, viewport, hasTouch, isMobile: hasTouch && viewport.width < 900 });
  await context.addInitScript(() => {
    localStorage.setItem('gse.quality', 'low');
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('test: no camera', 'NotAllowedError'); };
  });
  const page = await context.newPage();
  page.setDefaultTimeout(LONG);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${url}/?${query}`);
  await page.waitForFunction(() => window.__app?.mission && window.__app.journey && document.querySelector('#status')?.dataset.kind === 'keyboard');
  // Every phase and announcement, as rendered (one entry per change).
  await page.evaluate(() => {
    const log = window.__journeyLog = [];
    const tick = () => {
      const a = window.__app, j = a.journey;
      const live = document.querySelector('#journey-live')?.textContent ?? '';
      const last = log[log.length - 1];
      if (!last || last.phase !== j.phase || last.live !== live) log.push({ phase: j.phase, live, mode: a.modes.mode, base: a.mission.base?.base.id ?? null, prep: j.prep.state, showcase: !!a.showcases.get('jezero') });
      requestAnimationFrame(tick);
    };
    tick();
  });
  return { context, page, errors };
}

/** At Tanegashima (base view), Jezero chosen, countdown started. */
async function launch(page) {
  await page.evaluate(() => window.__app.bus.emit({ type: 'enterBase', baseId: 'cape' }));
  await page.waitForFunction(() => window.__app.modes.mode === 'baseView' && window.__app.mission.base?.base.id === 'cape');
  await page.evaluate(() => { window.__app.bus.emit({ type: 'chooseDestination', baseId: 'jezero' }); window.__app.bus.emit({ type: 'launch' }); });
  await page.waitForFunction(() => window.__app.modes.mode === 'launch');
}
/** From the flight to the base view at Jezero (flight shortened, auto-land). */
async function flyAndLand(page) {
  await page.waitForFunction(() => window.__app.modes.mode === 'travel' && window.__app.mission.trip);
  await page.waitForFunction(() => window.__app.journey.phase === 'transit');
  await page.evaluate(() => { const t = window.__app.mission.trip; t.elapsed = t.seconds - 0.01; });
  await page.waitForFunction(() => window.__app.modes.mode === 'docking');
  await page.evaluate(() => window.__app.bus.emit({ type: 'select' }));
  await page.waitForFunction(() => window.__app.modes.mode === 'baseView' && window.__app.mission.base?.base.id === 'jezero');
}
const rect = (page, sel) => page.evaluate((s) => { const e = document.querySelector(s); if (!e || e.hidden || !e.getClientRects().length) return null; const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }; }, sel);
const overlaps = (a, b) => !!a && !!b && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const phases = (log) => log.map((e) => e.phase).filter((p, i, a) => p !== a[i - 1]);

test('flight board opens a selection, requires confirmation, and credits the destination stamp', async () => {
  const { page, context, errors } = await open('lang=my');
  try {
    await page.goto(url + '/dashboard.html?lang=my');
    const capture = async name => {
      if (!SHOTS) return;
      for (const [size, viewport] of [['desktop', DESK], ['mobile', PHONE]]) {
        await page.setViewportSize(viewport);
        await page.waitForTimeout(name === 'debrief' ? 2600 : 650);
        await page.screenshot({ path: SHOTS + '/' + name + '-' + size + '.png' });
      }
      await page.setViewportSize(DESK);
    };
    await page.locator('a[href*="SL-226"]').waitFor();
    await capture('departures');
    await page.locator('a[href*="SL-226"]').click();
    const confirm = page.locator('#destination-picker .sl-book');
    await confirm.waitFor({ timeout: 25000 });
    assert.equal(await page.locator('.sl-world[data-world="mars"]').getAttribute('aria-pressed'), 'true');
    await confirm.click();
    await page.locator('.picker-flight').waitFor();
    assert.equal(await page.locator('.picker-flight').textContent(), 'SL-226');
    await capture('ticket');
    await page.locator('.picker-card[data-screen="confirm"] .picker-confirm').click();
    await flyAndLand(page);
    await page.locator('#journey-arrival').waitFor();
    assert.match(await page.locator('.journey-debrief').textContent(), /SL-226.*✓/);
    await capture('debrief');
    await page.locator('#journey-view-passport').click();
    await page.locator('#passport-panel').waitFor();
    assert.match(await page.locator('#passport-panel .stamp.latest').innerText(), /Jezero/);
    await capture('reward');
    await page.locator('#passport-panel .close').click();
    await page.waitForFunction(() => document.activeElement?.id === 'journey-view-passport', null, { timeout: 3500 });
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('normal journey: departing → transit → preparing → arrived, each announced once; Arrived only when Jezero is interactive', async () => {
  const { page, context, errors } = await open('lang=en');
  try {
    await launch(page);
    await page.waitForFunction(() => window.__app.journey.phase === 'departing');
    assert.equal(await page.locator('#journey-status .journey-text').textContent(), 'Launching from Tanegashima');
    assert.equal(await page.locator('#journey-status .journey-route').isVisible(), false, 'departure already names Tanegashima');
    // The flight carries the compact route.
    await page.waitForFunction(() => window.__app.journey.phase === 'transit');
    assert.equal(await page.locator('#journey-status .journey-route').textContent(), 'Tanegashima → Jezero Dome');
    assert.equal(await page.locator('#journey-status .journey-route').isVisible(), true);
    await flyAndLand(page);
    await page.waitForFunction(() => window.__app.journey.phase === 'arrived');
    const log = await page.evaluate(() => window.__journeyLog);
    assert.deepEqual(phases(log).filter(Boolean), ['departing', 'transit', 'preparing', 'arrived']);
    const lives = log.map((e) => e.live).filter((l, i, a) => l && l !== a[i - 1]);
    assert.deepEqual(lives, ['Launching from Tanegashima', 'En route to Mars', 'Preparing Jezero Dome…', 'Arrived at Jezero Dome']);
    const firstArrived = log.find((e) => e.phase === 'arrived');
    assert.equal(firstArrived.mode, 'baseView'); assert.equal(firstArrived.base, 'jezero'); assert.equal(firstArrived.showcase, true); assert.equal(firstArrived.prep, 'ready');
    // The card: heading, one primary action, focused.
    // Leads with the place, then its world; the card's name is both.
    assert.equal(await page.locator('#journey-arrival h2').textContent(), 'Jezero Dome');
    assert.equal(await page.locator('#journey-arrival .journey-planet').textContent(), 'Mars');
    assert.equal(await page.evaluate(() => document.querySelector('#journey-arrival').getAttribute('aria-labelledby')), 'journey-arrival-title journey-arrival-planet');
    const sizes = await page.evaluate(() => ['#journey-arrival h2', '#journey-arrival .journey-planet', '#journey-arrival .journey-arrived'].map((q) => parseFloat(getComputedStyle(document.querySelector(q)).fontSize)));
    assert.ok(sizes[0] > sizes[1] && sizes[0] > sizes[2], `heading leads ${sizes}`);
    assert.equal(await page.locator('#journey-arrival .journey-arrived').textContent(), '✓ Arrived');
    assert.equal(await page.locator('#journey-arrival button:visible').count(), 3);
    assert.equal(await page.locator('#journey-view-passport').isVisible(), true);
    assert.equal(await page.locator('#journey-explore').textContent(), 'Explore Jezero Dome');
    assert.equal(await page.locator('#base-panel .horizon').isVisible(), false, 'Explore already opens the horizon');
    assert.equal(await page.locator('#base-panel').isVisible(), false);
    assert.equal(await page.locator('#journey-open-base').textContent(), 'Open base controls');
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'journey-explore');
    assert.equal(await page.locator('#journey-status').isVisible(), false);
    // Enter on the focused action opens the existing horizon view; the card and status go.
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__app.mission.horizon !== null);
    await page.waitForFunction(() => document.querySelector('#journey-arrival').hidden && !document.body.classList.contains('journey-on'));
    assert.equal(await page.evaluate(() => window.__app.journey.phase), null);
    // Back up: the journey is over; no card comes back.
    await page.evaluate(() => window.__app.bus.emit({ type: 'toggleHorizon' }));
    await page.waitForFunction(() => window.__app.mission.horizon === null);
    await page.locator('#base-panel .horizon').waitFor({ state: 'visible' });
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#journey-arrival').isVisible(), false);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('arrival replaces the base panel until explicitly dismissed at tablet width', async () => {
  const { page, context, errors } = await open('lang=en', { viewport: { width: 718, height: 772 } });
  try {
    await launch(page);
    await flyAndLand(page);
    await page.locator('#journey-open-base').waitFor();
    assert.ok(await page.locator('#journey-arrival').evaluate(el => el.scrollWidth <= el.clientWidth),
      'full-width actions fit without horizontal scrolling');
    assert.equal(await page.locator('#base-panel').isVisible(), false);
    await page.locator('#journey-open-base').click();
    await page.locator('#base-panel').waitFor();
    assert.equal(await page.locator('#journey-arrival').isVisible(), false);
    await page.waitForFunction(() => document.activeElement?.id === 'base-tab-overview', null, { timeout: 3000 });
    assert.equal(await page.locator('#base-panel .golden').isVisible(), true, 'the sunset view is a separate action');
    // …that says it moves the clock (a visible second line, and its description).
    assert.equal(await page.locator('#base-panel .golden .chip-note').textContent(), 'Changes local time to near sunset');
    assert.equal(await page.locator('#base-panel .golden .chip-note').isVisible(), true);
    assert.equal(await page.evaluate(() => document.querySelector('#base-panel .golden').getAttribute('aria-describedby')), 'golden-note');
    // The base overview stays in the Overview tab (gravity, local time, sunrise/sunset), after opening the controls.
    assert.equal(await page.locator('#base-tab-overview').getAttribute('aria-selected'), 'true');
    const facts = await page.evaluate(() => { const dl = document.querySelector('#base-panel dl'); return { text: dl.textContent, shown: !!dl.getClientRects().length && !dl.closest('[hidden]'), ariaHidden: !!dl.closest('[aria-hidden="true"],[inert]'), opacity: parseFloat(getComputedStyle(document.querySelector('#base-panel')).opacity) }; });
    assert.ok(/3\.7 m\/s²/.test(facts.text) && /Local solar time/.test(facts.text) && /Sunrise/.test(facts.text), facts.text);
    assert.ok(facts.shown && !facts.ariaHidden, 'facts visible and in the accessibility tree');
    assert.equal(facts.opacity, 1);
    await page.locator('#base-tab-travel').click();
    assert.equal(await page.locator('#base-tab-travel').getAttribute('aria-selected'), 'true');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('countdown cancelled: the message goes; no status for another route', async () => {
  const { page, context, errors } = await open('lang=en');
  try {
    await launch(page);
    await page.waitForFunction(() => window.__app.journey.phase === 'departing');
    await page.evaluate(() => window.__app.bus.emit({ type: 'dismiss' }));
    await page.waitForFunction(() => window.__app.modes.mode === 'baseView');
    await page.waitForFunction(() => window.__app.journey.phase === null && document.querySelector('#journey-status').hidden);
    // Another route: no journey message.
    await page.evaluate(() => { window.__app.bus.emit({ type: 'chooseDestination', baseId: 'conamara' }); window.__app.bus.emit({ type: 'launch' }); });
    await page.waitForFunction(() => window.__app.modes.mode === 'launch');
    await page.waitForTimeout(400);
    assert.equal(await page.evaluate(() => window.__app.journey.phase), null);
    assert.equal(await page.locator('#journey-status').isVisible(), false);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('slow destination (?journeysim=slow): Mars and a readable "Preparing" status stay; exploring waits; then Arrived', async () => {
  const { page, context, errors } = await open('lang=en&journeysim=slow');
  try {
    await launch(page);
    // Looked at from inside the page, at every frame while it loads: on a slow machine the simulated 4 s are only a few frames.
    const watched = page.evaluate(async () => {
      const a = window.__app, frame = () => new Promise(requestAnimationFrame);
      while (a.journey.prep.state !== 'loading') await frame();
      const t0 = performance.now(), samples = [];
      await frame(); await frame(); // drawn
      while (a.journey.prep.state === 'loading') {
        const r = document.querySelector('#journey-status').getBoundingClientRect();
        samples.push({ phase: a.journey.phase, mode: a.modes.mode, base: a.mission.base?.base.id, text: document.querySelector('#journey-status .journey-text').textContent,
          route: document.querySelector('#journey-status .journey-route').textContent, horizon: a.mission.horizon, card: document.querySelector('#journey-arrival').getClientRects().length,
          disabled: [...document.querySelectorAll('#base-panel :is(.horizon, .golden)')].map((b) => b.disabled), top: r.top, bottom: r.bottom, height: r.height });
        // The horizon view (exploring) is held until ready: asked for once, every later frame shows it was refused.
        if (samples.length === 1) a.bus.emit({ type: 'toggleHorizon' });
        await frame();
      }
      while (a.journey.phase !== 'arrived') await frame();
      return { samples, took: performance.now() - t0 };
    });
    const [{ samples, took }] = await Promise.all([watched, flyAndLand(page)]);
    assert.ok(samples.length >= 3, `${samples.length} frames seen while loading`);
    for (const { top, bottom, height, ...s } of samples) {
      assert.deepEqual(s, { phase: 'preparing', mode: 'baseView', base: 'jezero', text: 'Preparing Jezero Dome…', route: 'Tanegashima → Jezero Dome', horizon: null, card: 0, disabled: [true, true] });
      assert.ok(top >= 0 && bottom <= 800 && height >= 20, `status on screen ${JSON.stringify({ top, bottom, height })}`);
    }
    assert.ok(took >= 3500, `arrived after ${took} ms (simulated 4 s)`);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('failed destination (?journeysim=fail): a recoverable failure with Try again (touch); then Arrived with focus on Explore', async () => {
  const { page, context, errors } = await open('lang=en&journeysim=fail', { viewport: PHONE, hasTouch: true });
  try {
    await launch(page); await flyAndLand(page);
    await page.waitForFunction(() => window.__app.journey.phase === 'failed');
    assert.equal(await page.locator('#journey-status .journey-text').textContent(), 'Couldn’t prepare Jezero Dome');
    assert.equal(await page.locator('#journey-retry').textContent(), 'Try again');
    assert.equal(await page.evaluate(() => window.__app.mission.base?.base.id), 'jezero');
    const r = await rect(page, '#journey-retry');
    assert.ok(r.height >= 44 && r.width >= 44, `retry target ${r.width}×${r.height}`);
    const pill = await rect(page, '#journey-status');
    for (const sel of ['header.hud.top', '#mission-hud', '#clean-view']) assert.ok(!overlaps(pill, await rect(page, sel)), `${sel} overlaps the status`);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/failed-en-phone.png` });
    await page.locator('#journey-retry').tap();
    await page.waitForFunction(() => window.__app.journey.phase === 'preparing');
    await page.waitForFunction(() => window.__app.journey.phase === 'arrived');
    assert.equal(await page.evaluate(() => window.__app.journey.prep.attempts), 2);
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'journey-explore');
    const b = await rect(page, '#journey-explore');
    assert.ok(b.height >= 44, `explore target height ${b.height}`);
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#base-panel :is(.horizon, .golden)')].map((b) => b.disabled)), [false, false]);
    await page.locator('#journey-explore').tap();
    await page.waitForFunction(() => window.__app.mission.horizon !== null);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('launch presentation (motion on): the status sits in the launch dialog, clear of Skip, Close and the dock', async () => {
  const { page, context, errors } = await open('lang=en', { reducedMotion: 'no-preference' });
  try {
    await launch(page);
    await page.waitForFunction(() => window.__app.mission.presentingLaunch && document.querySelector('#spaceport-view[open]'), null, { timeout: 120000 });
    await page.waitForFunction(() => document.querySelector('#spaceport-view #journey-status') && !document.querySelector('#journey-status').hidden);
    assert.equal(await page.locator('#journey-status .journey-text').textContent(), 'Launching from Tanegashima');
    const status = await rect(page, '#journey-status');
    for (const sel of ['#spaceport-skip-launch', '#spaceport-view .spaceport-heading', '#spaceport-view .spaceport-controls']) {
      const other = await rect(page, sel);
      assert.ok(!overlaps(status, other), `${sel} overlaps the status: ${JSON.stringify({ status, other })}`);
    }
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/departing-en-desk.png` });
    await page.locator('#spaceport-skip-launch').click();
    await page.waitForFunction(() => window.__app.journey.phase === 'transit');
    await page.waitForFunction(() => document.querySelector('#journey-status')?.parentElement === document.body);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('direct Jezero visit (?base=jezero): no journey card; Horizon view and the near-sunset action (with its time note) are there', async () => {
  for (const [vpName, viewport] of [['desk', DESK], ['phone', PHONE], ['land', LAND]]) {
    const { page, context, errors } = await open('base=jezero&lang=en', { viewport, hasTouch: vpName !== 'desk' });
    try {
      await page.waitForFunction(() => window.__app.mission.base?.base.id === 'jezero' && window.__app.modes.mode === 'baseView' && window.__app.showcases.get('jezero'));
      await page.waitForTimeout(600);
      assert.equal(await page.evaluate(() => window.__app.journey.phase), null, vpName);
      assert.equal(await page.locator('#journey-arrival').isVisible(), false, vpName);
      assert.equal(await page.locator('#base-panel .horizon').isVisible(), true, `${vpName}: Horizon view`);
      assert.equal(await page.locator('#base-panel .golden .chip-note').textContent(), 'Changes local time to near sunset');
      assert.equal(await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#base-panel')).opacity)), 1, 'not de-emphasized without the card');
      await page.locator('#base-panel .horizon').click();
      await page.waitForFunction(() => window.__app.mission.horizon !== null);
      assert.equal(await page.locator('#journey-arrival').isVisible(), false);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});

for (const [vpName, viewport] of [['desk', DESK], ['phone', PHONE], ['land', LAND]]) {
  for (const lang of ['my', 'ja', 'en']) {
    test(`arrival card ${lang} ${vpName}: text and Explore in view, wrapped not clipped; the stamp toast stays clear of it`, async () => {
      const { page, context, errors } = await open(`lang=${lang}`, { viewport });
      try {
        await launch(page); await flyAndLand(page);
        await page.waitForFunction(() => window.__app.journey.phase === 'arrived');
        // The passport stamp toast comes 1.6 s after touchdown (a fresh profile has no Jezero stamp).
        await page.waitForFunction(() => /🛂/.test(document.querySelector('#gesture-flash').textContent) && !document.querySelector('#gesture-flash').hidden, null, { timeout: 2 * SOON });
        await page.waitForTimeout(250); // the toast's entry animation
        const card = await rect(page, '#journey-arrival'), button = await rect(page, '#journey-explore'), toast = await rect(page, '#gesture-flash');
        assert.ok(card.left >= 0 && card.top >= 0 && card.right <= viewport.width && card.bottom <= viewport.height, `card in view ${JSON.stringify(card)}`);
        assert.ok(button.bottom <= card.bottom && button.top >= card.top && button.height >= 44, `button ${JSON.stringify(button)}`);
        assert.ok(button.top >= 0 && button.bottom <= viewport.height, 'Explore in view without scrolling');
        assert.equal(await page.evaluate(() => document.scrollingElement.scrollTop), 0);
        assert.equal(await page.evaluate(() => document.body.dataset.journeyLayout), vpName);
        // Where the card sits, so the world stays in view: phones low, right above the folded panel; landscape on the right.
        if (vpName === 'phone') {
          const panel = await rect(page, '#base-panel');
          assert.ok(panel && Math.abs(panel.top - card.bottom - 10) <= 1, `phone card 10 px above the panel ${JSON.stringify({ card, panel })}`);
          assert.ok(card.top >= viewport.height * 0.39, `phone card low ${JSON.stringify(card)}`); // Burmese, the tallest: 39.8 %
        }
        if (vpName === 'land') assert.ok(card.left >= viewport.width / 2, `landscape card on the right ${JSON.stringify(card)}`);
        if (vpName === 'desk') assert.ok(card.top < viewport.height / 2, `desk card high ${JSON.stringify(card)}`);
        assert.deepEqual(await page.evaluate(() => { const r = window.__app.journey.view.cardRect(); return r && [r.left, r.top]; }), [card.left, card.top]);
        assert.ok(!overlaps(card, toast), `toast overlaps the card ${JSON.stringify({ card, toast })}`);
        if (vpName === 'land') {
          assert.ok(!overlaps(toast, await rect(page, '#menu')), 'toast overlaps Settings');
        }
        const clip = await page.evaluate(() => [...document.querySelectorAll('#journey-arrival, #journey-arrival *')].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1).map((e) => e.tagName + (e.id ? '#' + e.id : '')));
        assert.deepEqual(clip, [], 'no clipped text in the card');
        for (const sel of ['header.hud.top', '#base-panel', '#picker-entry', '#clean-view', '#mission-hud', '#timebar', '#info', 'footer.hud', '#preview']) {
          const other = await rect(page, sel);
          assert.ok(!overlaps(card, other), `${sel} overlaps the card ${JSON.stringify({ card, other })}`);
        }
        if (SHOTS) await page.screenshot({ path: `${SHOTS}/arrival-${lang}-${vpName}.png` });
        if (lang === 'en') {
          // The camera preview (hidden in this no-camera run): shown, the card re-places clear of it.
          await page.evaluate(() => { document.querySelector('#preview').hidden = false; });
          await page.waitForTimeout(450); // the card re-places every 200 ms
          const preview = await rect(page, '#preview'), explore = await rect(page, '#journey-explore');
          assert.ok(!overlaps(preview, explore), `camera preview overlaps Explore ${JSON.stringify({ preview, explore })}`);
          await page.evaluate(() => { document.querySelector('#preview').hidden = true; });
        }
        if (vpName === 'land' && lang === 'my') {
          // Exercise the camera layout without granting webcam access.
          for (const tucked of [false, true]) {
            const region = await page.evaluate((tucked) => {
              const preview = document.querySelector('#preview');
              const toast = document.querySelector('#gesture-flash');
              preview.hidden = false;
              toast.hidden = false; // its own few seconds may be over by now on a slow machine; its place is what is measured
              preview.classList.toggle('tucked', tucked);
              return { camera: preview.getBoundingClientRect().toJSON(), toast: toast.getBoundingClientRect().toJSON() };
            }, tucked);
            assert.ok(region.camera.width > 0 && region.toast.width > 0);
            assert.ok(!overlaps(region.camera, region.toast), `toast overlaps ${tucked ? 'tucked' : 'expanded'} camera preview`);
          }
        }
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    });
  }
}

/**
 * The card inside the screen, and every button of it under a finger: five points of each, after scrolling the card to it.
 * Returns what is wrong, as text.
 */
const outOfReach = (page) => page.evaluate(() => {
  const card = document.querySelector('#journey-arrival'), c = card.getBoundingClientRect(), wrong = [];
  if (c.top < 0 || c.bottom > innerHeight || c.left < 0 || c.right > innerWidth) wrong.push(`card ${Math.round(c.top)}–${Math.round(c.bottom)} of ${innerHeight}`);
  for (const b of card.querySelectorAll('button')) {
    if (!b.getClientRects().length) continue;
    b.scrollIntoView({ block: 'nearest' });
    const r = b.getBoundingClientRect();
    if (r.height < 44) wrong.push(`${b.id} is ${Math.round(r.height)} px high`);
    for (const [x, y] of [[.5, .5], [.1, .5], [.9, .5], [.5, .15], [.5, .85]]) {
      const top = document.elementFromPoint(r.left + r.width * x, r.top + r.height * y);
      if (!top || !b.contains(top)) { wrong.push(`${b.id} under ${top ? top.closest('[id]')?.id : 'the edge of the screen'}`); break; }
    }
  }
  card.scrollTop = 0;
  return wrong;
});
/** A browser leaves far less than the screen: Safari on an iPhone 14, a 13 mini and an iPhone 17, Chrome on a Galaxy S8. */
const UPRIGHT = [[375, 629], [402, 681], [360, 740], [390, 664]];
/** The same held sideways: Safari on a 13 mini, an iPhone 14 and an SE, Chrome on a Redmi. */
const SIDEWAYS = [[712, 325], [667, 375], [856, 283], [750, 340], [640, 304]];

for (const lang of ['my', 'ja', 'en']) {
  test(`arrival card ${lang} in a phone's browser, upright: nothing over Explore, and a tap opens Jezero`, async () => {
    const { page, context, errors } = await open(`lang=${lang}`, { viewport: { width: 390, height: 664 }, hasTouch: true });
    try {
      await launch(page); await flyAndLand(page);
      await page.waitForFunction(() => window.__app.journey.phase === 'arrived' && !document.querySelector('#journey-arrival').hidden);
      for (const [width, height] of UPRIGHT) {
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(450); // the card finds its place again every 200 ms
        assert.deepEqual(await outOfReach(page), [], `${width}x${height}`);
        const card = await rect(page, '#journey-arrival'), panel = await rect(page, '#base-panel');
        assert.ok(panel && !overlaps(card, panel), `${width}x${height}: the folded panel stays in view, clear of the card ${JSON.stringify({ card, panel })}`);
      }
      // Folded from the Travel tab the panel has no buttons left, but its × must still fit into it.
      const handle = page.locator('#base-panel .base-sheet-handle');
      await handle.tap();
      await page.locator('#base-tab-travel').tap();
      await handle.tap();
      await page.locator('#journey-arrival').waitFor({ state: 'visible', timeout: SOON });
      const panel = await rect(page, '#base-panel'), close = await rect(page, '#base-panel > .close');
      assert.ok(close.top >= panel.top && close.bottom <= panel.bottom, `the × inside the folded panel ${JSON.stringify({ panel, close })}`);
      await page.locator('#journey-explore').tap();
      await page.waitForFunction(() => window.__app.mission.horizon !== null && document.querySelector('#journey-arrival').hidden);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });
}

/** The card's buttons that are not whole, or lie over each other, as the card stands there before anyone scrolls it. */
const cutOff = (page) => page.evaluate(() => {
  const card = document.querySelector('#journey-arrival'); card.scrollTo(0, 0);
  const c = card.getBoundingClientRect();
  const all = [...card.querySelectorAll('button')].filter((b) => b.getClientRects().length).map((b) => ({ id: b.id, r: b.getBoundingClientRect() }));
  return all.flatMap(({ id, r }, i) => {
    const seen = Math.min((Math.min(r.bottom, c.bottom) - Math.max(r.top, c.top)) / r.height, (Math.min(r.right, c.right) - Math.max(r.left, c.left)) / r.width);
    const over = all.slice(i + 1).filter(({ r: o }) => r.left < o.right && o.left < r.right && r.top < o.bottom && o.top < r.bottom);
    return [...(seen > .99 ? [] : [`${id} ${Math.round(Math.max(0, seen) * 100)} %`]), ...over.map((o) => `${id} over ${o.id}`)];
  });
});

async function returnToTanegashima(page) {
  await page.waitForFunction(() => window.__app.modes.mode === 'baseView' && window.__app.mission.base?.base.id === 'jezero');
  await page.evaluate(() => { window.__app.bus.emit({ type: 'chooseDestination', baseId: 'cape' }); window.__app.bus.emit({ type: 'launch' }); });
  await page.waitForFunction(() => window.__app.modes.mode === 'travel' && window.__app.mission.trip);
  await page.evaluate(() => { const t = window.__app.mission.trip; t.elapsed = t.seconds - 0.01; });
  await page.waitForFunction(() => window.__app.modes.mode === 'docking');
  await page.evaluate(() => window.__app.bus.emit({ type: 'select' }));
  await page.waitForFunction(() => window.__app.journey.phase === 'arrived' && !document.querySelector('#journey-arrival').hidden);
}

test('phone flight keeps the spacecraft clear on both legs and puts Skip at the bottom', async () => {
  const viewport = { width: 393, height: 710 };
  for (const leg of ['return', 'outbound']) {
    const { page, context, errors } = await open('lang=my' + (leg === 'return' ? '&base=jezero' : ''), { viewport, hasTouch: true });
    try {
      if (leg === 'outbound') await launch(page);
      else {
        await page.waitForFunction(() => window.__app.mission.base?.base.id === 'jezero' && window.__app.modes.mode === 'baseView');
        await page.evaluate(() => {
          window.__app.bus.emit({ type: 'chooseDestination', baseId: 'cape' });
          window.__app.bus.emit({ type: 'launch' });
        });
      }
      const skip = page.locator('#mission-overlay.is-flight .skip');
      await skip.waitFor({ state: 'visible', timeout: 60000 });
      await page.waitForFunction(() => window.__app.journey.phase === 'transit');
      const inset = leg === 'outbound' ? 24 : 0;
      if (inset) await page.addStyleTag({ content: ':root { --sat: 24px; --sal: 24px; }' });
      await page.waitForTimeout(500);
      if (SHOTS) await page.screenshot({ path: SHOTS + '/flight-' + leg + '.png' });
      assert.equal(await page.locator('#journey-status').isVisible(), false, leg);
      assert.ok(await page.locator('#journey-live').textContent(), 'keep the phase announcement');
      const bar = await rect(page, '.flight-card');
      const hud = await rect(page, '#mission-hud');
      assert.equal(hud.left, inset + 8);
      assert.equal(hud.top, inset + 8);
      assert.ok(!overlaps(hud, bar));
      const flash = await rect(page, '#gesture-flash');
      assert.ok(!overlaps(hud, flash), JSON.stringify({ hud, flash }));
      if (flash) assert.ok(flash.bottom < viewport.height * .25, JSON.stringify(flash));
      assert.ok(bar.top > viewport.height * .75 && bar.bottom <= viewport.height, JSON.stringify(bar));
      const before = await page.evaluate(() => { const t = window.__app.mission.trip; return t.elapsed / t.seconds; });
      assert.ok(before < .7, `the tap must do the skipping, not the flight's own end: ${before}`);
      await skip.tap({ timeout: SOON });
      // Skip goes to the last 12 % of the flight, then the button leaves with it.
      await page.waitForFunction(() => { const t = window.__app.mission.trip; return !t || t.elapsed / t.seconds >= .88; }, null, { timeout: 5000 });
      await skip.waitFor({ state: 'hidden', timeout: SOON });
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  }
});

/**
 * The landing's controls where they stand: each one whole on the screen and free under a finger at five points. Returns
 * what is wrong, as text. (A locator tap would first scroll a hidden control into view.)
 */
const landingOutOfReach = (page) => page.evaluate(() => {
  const selectors = ['.auto-land', '.steering', '.landing-help > summary'];
  const mapButton = document.querySelector('.spaceport-navigation:not([hidden]) button');
  if (mapButton?.getClientRects().length) selectors.push('.spaceport-navigation button');
  return selectors.flatMap((selector) => {
    const control = selector.startsWith('.spaceport') ? document.querySelector(selector) : document.querySelector(`#mission-overlay.is-landing ${selector}`);
    const r = control?.getBoundingClientRect();
    if (!r?.height) return [`${selector} is not there`];
    const wrong = [];
    if (r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) wrong.push(`${selector} at ${Math.round(r.top)}–${Math.round(r.bottom)} of ${innerHeight}`);
    for (const [x, y] of [[.5, .5], [.1, .5], [.9, .5], [.5, .15], [.5, .85], [.15, .15], [.85, .15], [.15, .85], [.85, .85]]) {
      const top = document.elementFromPoint(r.left + r.width * x, r.top + r.height * y);
      if (!top || !control.contains(top)) { wrong.push(`${selector} under ${top ? top.closest('[id]')?.id : 'the edge of the screen'}`); break; }
    }
    return wrong;
  });
});

// Chrome on a Redmi leaves 227 px sideways. Without steering or Auto-land the descent to Tanegashima misses its pad.
for (const [lang, leg] of [['my', 'return'], ['ja', 'return'], ['en', 'return'], ['my', 'outbound']]) {
  test(`landing ${lang}, ${leg}, sideways in a phone's browser: the controls stay in reach all the way down, and a tap on Auto-land lands`, async () => {
    const { page, context, errors } = await open(`lang=${lang}` + (leg === 'return' ? '&base=jezero' : ''), { viewport: { width: 856, height: 227 }, hasTouch: true });
    const to = leg === 'return' ? 'cape' : 'jezero';
    try {
      if (leg === 'outbound') await launch(page);
      else {
        await page.waitForFunction(() => window.__app.modes.mode === 'baseView' && window.__app.mission.base?.base.id === 'jezero');
        await page.evaluate(() => { window.__app.bus.emit({ type: 'chooseDestination', baseId: 'cape' }); window.__app.bus.emit({ type: 'launch' }); });
      }
      await page.waitForFunction(() => window.__app.modes.mode === 'travel' && window.__app.mission.trip);
      await page.evaluate(() => { const t = window.__app.mission.trip; t.elapsed = t.seconds - 0.01; });
      await page.waitForFunction(() => window.__app.modes.mode === 'docking' && window.__app.mission.dock);
      // Hold the rocket at two heights: near the start of the approach, and just above the pad.
      const fall = await page.evaluate(() => { const d = window.__app.mission.dock, fall = d.params; d.params = { descent: 0, gust: 0 }; return fall; });
      for (const height of [.9, .1]) {
        await page.evaluate((height) => { const d = window.__app.mission.dock; d.state = { ...d.state, alt: d.startAlt * height }; }, height);
        for (const viewport of [[640, 304], [641, 501], [667, 375], [712, 325], [750, 340], [856, 283], [856, 227], [856, 226]]) {
          await page.setViewportSize({ width: viewport[0], height: viewport[1] });
          await page.waitForTimeout(450); // the journey status finds its place again every 200 ms
          const at = `${viewport.join('x')} at ${height}`;
          if (SHOTS && height === .9) await page.screenshot({ path: `${SHOTS}/landing-${leg}-${lang}-${viewport.join('x')}.png` });
          assert.deepEqual(await landingOutOfReach(page), [], at);
          const boxes = {};
          for (const selector of ['#mission-overlay .mission-actions', '#mission-hud', '.spaceport-navigation', '#journey-status']) boxes[selector] = await rect(page, selector);
          const shown = Object.entries(boxes).filter(([, box]) => box);
          for (const [i, [a, boxA]] of shown.entries()) for (const [b, boxB] of shown.slice(i + 1)) assert.ok(!overlaps(boxA, boxB), `${at}: ${a} over ${b} ${JSON.stringify({ boxA, boxB })}`);
        }
      }
      // Expanding Help on a 227 px screen must scroll inside the card instead of clipping off-screen.
      const helpCard = await page.evaluate(() => {
        const d = document.querySelector('#mission-overlay.is-landing .landing-help');
        const c = document.querySelector('#mission-overlay.is-landing .mission-actions');
        if (!d || !c) return null;
        d.open = true;
        const cs = getComputedStyle(c);
        const res = { overflowY: cs.overflowY, pointerEvents: cs.pointerEvents, scrollable: c.scrollHeight > c.clientHeight, clientBottom: Math.round(c.getBoundingClientRect().bottom) };
        d.open = false;
        return res;
      });
      assert.equal(helpCard?.overflowY, 'auto');
      assert.equal(helpCard?.pointerEvents, 'auto');
      assert.ok(helpCard.clientBottom <= 226);
      assert.ok(await page.evaluate(() => (document.querySelector('#journey-live')?.textContent ?? '').length > 0), 'screen-reader live announcement stays populated');
      const auto = await rect(page, '#mission-overlay .auto-land');
      await page.touchscreen.tap(auto.left + auto.width / 2, auto.top + auto.height / 2);
      await page.locator('#mission-overlay .auto-land[aria-pressed="true"]').waitFor({ timeout: SOON });
      await page.evaluate((fall) => { window.__app.mission.dock.params = fall; }, fall);
      await page.waitForFunction((to) => window.__app.modes.mode === 'baseView' && window.__app.mission.base?.base.id === to, to);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });
}

test('Europa → Tanegashima (no journey banner): Earth map clears Landing Help across desktop and phone viewports', async () => {
  const { page, context, errors } = await open('lang=my&base=conamara', { viewport: { width: 1280, height: 800 }, hasTouch: true });
  try {
    await page.waitForFunction(() => window.__app.modes.mode === 'baseView' && window.__app.mission.base?.base.id === 'conamara');
    await page.evaluate(() => { window.__app.bus.emit({ type: 'chooseDestination', baseId: 'cape' }); window.__app.bus.emit({ type: 'launch' }); });
    await page.waitForFunction(() => window.__app.modes.mode === 'travel' && window.__app.mission.trip);
    await page.evaluate(() => { const t = window.__app.mission.trip; t.elapsed = t.seconds - 0.01; });
    await page.waitForFunction(() => window.__app.modes.mode === 'docking' && window.__app.mission.dock);
    const fall = await page.evaluate(() => { const d = window.__app.mission.dock, fall = d.params; d.params = { descent: 0, gust: 0 }; return fall; });
    for (const viewport of [[1280, 800], [641, 501], [856, 227], [640, 304], [568, 232], [390, 664], [375, 629]]) {
      await page.setViewportSize({ width: viewport[0], height: viewport[1] });
      await page.waitForTimeout(350);
      const at = `conamara->cape ${viewport.join('x')}`;
      assert.deepEqual(await landingOutOfReach(page), [], at);
      const boxes = {};
      for (const selector of ['#mission-overlay .mission-actions', '#mission-hud', '.spaceport-navigation', '#journey-status']) boxes[selector] = await rect(page, selector);
      const shown = Object.entries(boxes).filter(([, box]) => box);
      for (const [i, [a, boxA]] of shown.entries()) for (const [b, boxB] of shown.slice(i + 1)) assert.ok(!overlaps(boxA, boxB), `${at}: ${a} over ${b} ${JSON.stringify({ boxA, boxB })}`);
    }
    await page.setViewportSize({ width: 856, height: 227 });
    await page.waitForTimeout(300);
    const auto = await rect(page, '#mission-overlay .auto-land');
    await page.touchscreen.tap(auto.left + auto.width / 2, auto.top + auto.height / 2);
    await page.locator('#mission-overlay .auto-land[aria-pressed="true"]').waitFor({ timeout: SOON });
    await page.evaluate((fall) => { window.__app.mission.dock.params = fall; }, fall);
    await page.waitForFunction(() => window.__app.modes.mode === 'baseView' && window.__app.mission.base?.base.id === 'cape');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('landing at Tanegashima while the ground view still loads: the site label is not over the globe, where it could cover Auto-land', async () => {
  const { page, context, errors } = await open('lang=my&base=conamara', { viewport: { width: 641, height: 501 }, hasTouch: true });
  try {
    await page.route(/\/spaceport(2127)?\/.*\.glb/, () => {}); // never answered: the ground view stays loading
    await page.waitForFunction(() => window.__app.modes.mode === 'baseView' && window.__app.mission.base?.base.id === 'conamara');
    await page.evaluate(() => { window.__app.bus.emit({ type: 'chooseDestination', baseId: 'cape' }); window.__app.bus.emit({ type: 'launch' }); });
    await page.waitForFunction(() => window.__app.modes.mode === 'travel' && window.__app.mission.trip);
    await page.evaluate(() => { const t = window.__app.mission.trip; t.elapsed = t.seconds - 0.01; });
    await page.waitForFunction(() => window.__app.modes.mode === 'docking' && window.__app.localSpaceport.status === 'loading');
    await page.waitForTimeout(500);
    assert.equal(await page.evaluate(() => window.__app.localSpaceport.active), false);
    assert.equal(await page.locator('#japan-site-marker').isVisible(), false);
    assert.deepEqual(await landingOutOfReach(page), []);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

/** The landing's Earth map button beside the card's Hand steering button: look, size, text contrast, what it covers. */
const mapButtonLook = (page) => page.evaluate(() => {
  const map = document.querySelector('.spaceport-navigation:not([hidden]) button'), steering = document.querySelector('#mission-overlay.is-landing .steering');
  const look = (e) => { const c = getComputedStyle(e); return Object.fromEntries(['color', 'backgroundColor', 'borderTopWidth', 'borderTopStyle', 'borderTopColor', 'borderRadius', 'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'padding', 'cursor'].map((p) => [p, c[p]])); };
  const light = (color) => { const [r, g, b] = color.match(/[\d.]+/g).slice(0, 3).map((v) => v / 255).map((v) => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
  const { color, backgroundColor } = getComputedStyle(map), [dark, bright] = [light(color), light(backgroundColor)].sort((a, b) => a - b);
  const box = map.getBoundingClientRect();
  const covers = ['#mission-overlay .mission-actions', '#mission-overlay .landing-help > summary', '#mission-overlay .auto-land', '#mission-overlay .steering', '#mission-hud', '#journey-status', '#hand-control', '#mission-camera', '#menu'].filter((selector) => {
    const r = document.querySelector(selector)?.getBoundingClientRect();
    return r?.width && r.height && r.left < box.right && box.left < r.right && r.top < box.bottom && box.top < r.bottom;
  });
  return { text: map.textContent, map: look(map), steering: look(steering), contrast: (bright + .05) / (dark + .05), width: box.width, height: box.height, covers };
});

for (const [lang, from] of [['en', 'jezero'], ['ja', 'jezero'], ['my', 'conamara']]) {
  test(`landing ${lang}, ${from} → Tanegashima: Earth map looks like the landing card's Hand steering button, shows keyboard focus, covers nothing`, async () => {
    const { page, context, errors } = await open(`lang=${lang}&base=${from}`);
    try {
      await page.waitForFunction((from) => window.__app.modes.mode === 'baseView' && window.__app.mission.base?.base.id === from, from);
      await page.evaluate(() => { window.__app.bus.emit({ type: 'chooseDestination', baseId: 'cape' }); window.__app.bus.emit({ type: 'launch' }); });
      await page.waitForFunction(() => window.__app.modes.mode === 'travel' && window.__app.mission.trip);
      await page.evaluate(() => { const t = window.__app.mission.trip; t.elapsed = t.seconds - 0.01; });
      await page.waitForFunction(() => window.__app.modes.mode === 'docking' && window.__app.mission.dock && window.__app.localSpaceport.active);
      await page.evaluate(() => { window.__app.mission.dock.params = { descent: 0, gust: 0 }; });
      // A notch or status bar (insets simulated): the button stays clear of it, and nothing moves under it.
      for (const [width, height, inset] of [[390, 844, { sat: 59, sab: 34 }], [1024, 600, { sar: 59 }]]) {
        await page.setViewportSize({ width, height });
        await page.evaluate((inset) => { for (const side in inset) document.documentElement.style.setProperty(`--${side}`, `${inset[side]}px`); }, inset);
        await page.waitForTimeout(350);
        const at = await page.evaluate(() => { const r = document.querySelector('.spaceport-navigation button').getBoundingClientRect(); return { top: r.top, right: innerWidth - r.right }; });
        assert.ok(at.top >= (inset.sat ?? 0) && at.right >= (inset.sar ?? 0), `${width}x${height} ${JSON.stringify(inset)}: ${JSON.stringify(at)}`);
        assert.deepEqual((await mapButtonLook(page)).covers, [], `${width}x${height} with insets`);
        await page.evaluate((inset) => { for (const side in inset) document.documentElement.style.removeProperty(`--${side}`); }, inset);
      }
      const texts = new Set();
      // Both of its texts: Earth map, then Enter spaceport once the map is open.
      for (const view of ['ground', 'map']) {
        for (const [width, height] of [[1024, 600], [641, 501], [667, 375], [856, 227], [390, 664]]) {
          await page.setViewportSize({ width, height });
          await page.waitForTimeout(350);
          const at = `${view} ${width}x${height}`, seen = await mapButtonLook(page);
          texts.add(seen.text);
          assert.deepEqual(seen.map, seen.steering, at);
          assert.ok(seen.contrast >= 4.5, `${at}: text contrast ${seen.contrast}`);
          assert.ok(seen.width >= 44 && seen.height >= 44, `${at}: ${seen.width}x${seen.height}`);
          assert.deepEqual(seen.covers, [], at);
        }
        // Tab goes on from Hand steering; the two share one focus ring.
        const ring = () => page.evaluate(() => { const c = getComputedStyle(document.activeElement); return [document.activeElement.matches(':focus-visible'), c.outlineStyle, c.outlineWidth, c.outlineColor, c.outlineOffset]; });
        await page.locator('#mission-overlay .auto-land').focus();
        await page.keyboard.press('Tab');
        assert.equal(await page.evaluate(() => document.activeElement.classList.contains('steering')), true);
        const steeringRing = await ring();
        for (let i = 0; i < 4 && await page.evaluate(() => document.activeElement.id !== 'spaceport-view-toggle'); i++) await page.keyboard.press('Tab');
        assert.equal(await page.evaluate(() => document.activeElement.id), 'spaceport-view-toggle', 'Tab reaches it');
        assert.deepEqual(steeringRing, [true, 'solid', '2px', 'rgb(136, 221, 215)', '3px']);
        assert.deepEqual(await ring(), steeringRing, view);
        await page.keyboard.press('Enter');
        await page.waitForFunction((open) => window.__app.localSpaceport.active === open, view === 'map');
      }
      assert.equal(texts.size, 2, [...texts].join(' / '));
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });
}

test('Tanegashima return: opening the phone sheet hides the arrival card until folded', async () => {
  const { page, context, errors } = await open('lang=en&base=jezero&date=2026-12-21T12:30Z', { viewport: { width: 390, height: 664 }, hasTouch: true });
  try {
    await returnToTanegashima(page);
    const card = page.locator('#journey-arrival'), handle = page.locator('#base-panel .base-sheet-handle');
    const checkFolded = async () => {
      // The two take their places over a few frames (about 0.15 s) after either appears; then they must stay clear.
      await page.waitForFunction(() => { const [p, c] = ['#base-panel', '#journey-arrival'].map((s) => document.querySelector(s).getBoundingClientRect()); return c.bottom <= p.top; }, null, { timeout: 3000 });
      const panel = await rect(page, '#base-panel'), close = await rect(page, '#base-panel > .close');
      assert.ok(!overlaps(panel, await rect(page, '#journey-arrival')), 'card clears the folded panel');
      assert.ok(close.top >= panel.top && close.bottom <= panel.bottom, 'close button fits inside the panel');
      assert.equal(await handle.getAttribute('aria-expanded'), 'false');
    };
    await card.waitFor({ state: 'visible' });
    await checkFolded();
    await handle.tap();
    await card.waitFor({ state: 'hidden', timeout: SOON });
    assert.equal(await handle.getAttribute('aria-expanded'), 'true');
    // A locator tap may scroll the sheet past an obstruction. Check the actual touch targets first.
    const tabs = await page.locator('#base-panel .base-tab').evaluateAll((buttons) => buttons.map((button) => {
      const r = button.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      return { id: button.id, x, y, hit: button.contains(document.elementFromPoint(x, y)) };
    }));
    assert.deepEqual(tabs.filter((tab) => tab.hit).map((tab) => tab.id), ['base-tab-overview', 'base-tab-travel']);
    const travel = tabs.find((tab) => tab.id === 'base-tab-travel');
    await page.touchscreen.tap(travel.x, travel.y);
    await page.locator('#base-tab-travel[aria-selected="true"]').waitFor({ timeout: SOON });
    assert.equal(await card.isVisible(), false);
    await handle.tap();
    await card.waitFor({ state: 'visible', timeout: SOON });
    await checkFolded();
    assert.deepEqual(await outOfReach(page), []);
    // A keyboard user can toggle the sheet twice without focus jumping to Explore.
    await handle.focus();
    await page.keyboard.press('Enter');
    await card.waitFor({ state: 'hidden', timeout: SOON });
    await page.keyboard.press('Enter');
    await card.waitFor({ state: 'visible', timeout: SOON });
    assert.ok(await handle.evaluate((button) => button === document.activeElement));
    // A desktop panel can coexist with the card. Returning to a phone should fold it again.
    await page.setViewportSize(DESK);
    await page.locator('.base-sheet-handle[aria-expanded="true"]').waitFor({ state: 'attached', timeout: SOON });
    assert.ok(await card.isVisible());
    await page.locator('#journey-explore').focus();
    await page.setViewportSize({ width: 390, height: 664 });
    await page.locator('.base-sheet-handle[aria-expanded="false"]').waitFor({ timeout: SOON });
    await card.waitFor({ state: 'visible', timeout: SOON });
    await page.locator('#journey-view-passport').tap();
    await page.locator('#passport-panel').waitFor({ state: 'visible', timeout: SOON });
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('Tanegashima return after the picker was used: its button does not stick out from behind the arrival card on a phone', async () => {
  const { page, context, errors } = await open('lang=en&base=jezero', { viewport: { width: 390, height: 664 }, hasTouch: true });
  try {
    await page.waitForFunction(() => window.__app.modes.mode === 'baseView' && window.__app.mission.base?.base.id === 'jezero');
    // Every visitor plans a trip with the picker, which then stays loaded. (The other tests fly without it.)
    await page.locator('#plan-tanegashima-return').evaluate((button) => button.click());
    await page.locator('.sl-selector').waitFor({ state: 'visible' });
    await page.locator('#destination-picker .sl-exit').click();
    await page.locator('.sl-selector').waitFor({ state: 'hidden' });
    await returnToTanegashima(page);
    const choose = page.locator('#picker-open'), card = page.locator('#journey-arrival'), handle = page.locator('#base-panel .base-sheet-handle');
    for (const size of [{ width: 390, height: 664 }, { width: 750, height: 340 }]) {
      await page.setViewportSize(size);
      await choose.waitFor({ state: 'hidden', timeout: SOON });
      assert.ok(await card.isVisible());
      await handle.click();
      await card.waitFor({ state: 'hidden', timeout: SOON });
      await choose.waitFor({ state: 'visible', timeout: SOON });
      await handle.click();
      await card.waitFor({ state: 'visible', timeout: SOON });
    }
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('arrival card after a return trip, sideways in a phone\'s browser: Explore, Passport and postcard in reach', async () => {
  const { page, context, errors } = await open('lang=my&base=jezero', { viewport: { width: 750, height: 340 }, hasTouch: true });
  try {
    await returnToTanegashima(page);
    assert.deepEqual(await page.locator('#journey-arrival button:visible').evaluateAll((all) => all.map((b) => b.id)), ['journey-explore', 'journey-view-passport', 'journey-open-postcard']);
    for (const [width, height] of SIDEWAYS) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(450);
      assert.deepEqual(await outOfReach(page), [], `${width}x${height}`);
      assert.deepEqual(await cutOff(page), [], `${width}x${height}: whole without scrolling`);
      const recap = await rect(page, '#journey-arrival');
      for (const selector of ['#base-panel', '#menu', '#hand-control']) {
        assert.ok(!overlaps(recap, await rect(page, selector)), `${width}x${height}: card covers ${selector}`);
      }
    }
    // With the camera housing at the side: Safari on an iPhone 14, whose page is as wide as the screen.
    const cdp = await context.newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, left: 47, right: 47, bottom: 21 } });
    await page.setViewportSize({ width: 844, height: 340 });
    await page.waitForTimeout(450);
    assert.deepEqual(await outOfReach(page), [], '844x340 with the notch');
    assert.deepEqual(await cutOff(page), [], '844x340 with the notch: whole without scrolling');
    const card = await rect(page, '#journey-arrival');
    assert.ok(card.left >= 47 && card.right <= 844 - 47 && card.bottom <= 340 - 21, `the card beside the notch ${JSON.stringify(card)}`);
    // The other languages break their labels elsewhere.
    for (const lang of ['ja', 'en']) {
      await page.evaluate(() => window.__app.bus.emit({ type: 'toggleLanguage' }));
      await page.waitForFunction((lang) => window.__app.state.lang === lang, lang);
      for (const [width, height, side, bottom] of [[844, 340, 47, 21], [640, 304, 0, 0]]) {
        await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, left: side, right: side, bottom } });
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(450);
        assert.deepEqual(await cutOff(page), [], `${lang} ${width}x${height}: whole without scrolling`);
      }
    }
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('Tanegashima on the ground, upright in a phone\'s browser: the mission HUD does not hide the panel\'s title', async () => {
  const { page, context, errors } = await open('lang=my&site=ground&base=tanegashima&flags=spaceport2125', { viewport: { width: 390, height: 664 }, hasTouch: true });
  try {
    await page.waitForFunction(() => document.body.classList.contains('local-spaceport-view') && document.querySelector('#base-title')?.getClientRects().length);
    await page.waitForTimeout(800); // the panel settles
    assert.equal(await page.evaluate(() => {
      document.querySelector('#mission-hud').style.pointerEvents = 'auto'; // the HUD lets taps through: ask what is seen, not what is tapped
      const r = document.querySelector('#base-title').getBoundingClientRect();
      return document.elementFromPoint(r.left + 6, r.top + r.height / 2)?.closest('#base-panel, #mission-hud')?.id;
    }), 'base-panel');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('Redmi return: Burmese arrival survives rotation and Travel stays tappable with browser bars', async () => {
  const portrait = { width: 392, height: 728 };
  const { page, context, errors } = await open('lang=my&base=jezero&date=2026-12-21T12:30Z', { viewport: portrait, hasTouch: true });
  try {
    await page.locator('#plan-tanegashima-return').evaluate((button) => button.click());
    await page.locator('.sl-selector').waitFor();
    await page.locator('#destination-picker .sl-exit').tap();
    await page.locator('.sl-selector').waitFor({ state: 'hidden' });
    await returnToTanegashima(page);
    const handle = page.locator('#base-panel .base-sheet-handle');
    const card = page.locator('#journey-arrival');
    const shot = async (name) => { if (SHOTS) await page.screenshot({ path: SHOTS + '/redmi-' + name + '.png' }); };
    const checkCard = async () => {
      await card.waitFor({ timeout: SOON });
      assert.equal(await card.locator('button:visible').count(), 3);
      assert.equal(await card.evaluate(el => el.scrollTop), 0, 'actions visible before scrolling');
      assert.deepEqual(await cutOff(page), []);
      assert.deepEqual(await outOfReach(page), []);
    };
    await page.waitForTimeout(500);
    await checkCard();
    await handle.tap();
    await page.locator('#base-tab-travel').tap();
    await handle.tap();
    await checkCard();
    await page.setViewportSize({ width: 856, height: 283 });
    await page.waitForTimeout(500);
    await checkCard();
    await card.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await page.setViewportSize({ width: 856, height: 226 });
    await page.waitForTimeout(700);
    await shot('arrival');
    await checkCard();
    const bounds = await rect(page, '#journey-arrival');
    const labels = ['.journey-arrived', '#journey-arrival-title', '#journey-arrival-planet'];
    for (const selector of labels) {
      const label = await rect(page, selector);
      assert.ok(label.top >= bounds.top && label.bottom <= bounds.bottom && label.left >= bounds.left && label.right <= bounds.right,
        `${selector} fully visible without scrolling ${JSON.stringify({ label, bounds })}`);
    }
    // The longer trip recap may scroll, but its final line must remain reachable.
    await card.evaluate(el => { el.scrollTop = el.scrollHeight; });
    const recap = await rect(page, '#journey-recap');
    assert.ok(recap.bottom > bounds.top && recap.bottom <= bounds.bottom, 'can read the end of the recap');
    await card.evaluate(el => { el.scrollTop = 0; });
    assert.ok(!overlaps(await rect(page, '#journey-arrival'), await rect(page, '#base-panel')));
    await handle.tap();
    await page.waitForTimeout(500);
    await shot('sheet');
    const tabs = await page.locator('#base-panel .base-tab').evaluateAll((buttons) => buttons.map((b) => {
      const r = b.getBoundingClientRect();
      return b.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }));
    assert.deepEqual(tabs, [true, true]);
    assert.ok(await page.locator('#picker-open').isVisible());
    assert.equal(await card.isVisible(), false);
    assert.ok(!overlaps(await rect(page, '#menu'), await rect(page, '#picker-open')));
    await page.locator('#base-tab-overview').tap(); // a covered button still fails: the tap waits, it does not go through
    await page.locator('#base-tab-overview[aria-selected="true"]').waitFor({ timeout: SOON });
    await page.locator('#base-tab-travel').tap();
    await page.locator('#base-tab-travel[aria-selected="true"]').waitFor({ timeout: SOON });
    await handle.tap();
    await checkCard();
    await page.setViewportSize(portrait);
    await page.waitForTimeout(600);
    await checkCard();
    await shot('portrait');
    await page.locator('#journey-view-passport').tap();
    await page.locator('#passport-panel').waitFor({ timeout: SOON });
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});
