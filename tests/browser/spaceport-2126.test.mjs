// Tanegashima 2126 (?flags=spaceport2126) in the real app: isolation, fallback, viewpoints, clean-up, launch and budgets.
//   node --test --test-concurrency=1 tests/browser/spaceport-2126.test.mjs
//   T2126_ONLY=<regex>: only the matching cases.
// Headless software GL (Playwright's default): triangles, calls and object counts are exact; no timing is measured here.
// The camera is always refused; hands are not exercised here (spaceport-gestures, planet-atlas and camera-lifecycle do that).
import assert from 'node:assert/strict';
import { after, before, test as nodeTest } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { warmUp } from './helpers/warmup.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const only = process.env.T2126_ONLY ? new RegExp(process.env.T2126_ONLY) : null;
const test = (name, fn) => { if (!only || only.test(name)) nodeTest(name, { timeout: 180_000 }, fn); };
/** The redesign's own modules, as the dev server names them. */
const DESIGN = /\/src\/(scene|ui)\/spaceport\//;
const VIEWS = ['coast', 'terminal', 'deck', 'vehicle', 'bridge'];
const DESK = { width: 1280, height: 720 }, PHONE = { width: 390, height: 664 };
let server, browser, url;

before(async () => {
  server = await createServer({ root, logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } }); // a file saved mid-run must not reload a page
  await server.listen();
  url = server.resolvedUrls.local[0].replace(/\/$/, '');
  await warmUp(chromium, url);
  browser = await chromium.launch({ headless: true });
});
after(async () => { await browser?.close(); await server?.close(); });

const link = (flags = 'spaceport2126', extra = '') => `${url}/?base=tanegashima&site=ground&lang=en${flags ? `&flags=${flags}` : ''}${extra}`;

/** A page on the ground view, and what it asked for. `block`: a URL pattern that never loads. */
async function open({ flags, extra, viewport = DESK, phone = false, quality = 'low', scale = 1, motion = 'reduce', block = null, ready = true } = {}) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: scale, isMobile: phone, hasTouch: phone, reducedMotion: motion });
  await context.addInitScript((q) => {
    localStorage.setItem('gse.quality', q);
    window.__cameraRequests = 0;
    navigator.mediaDevices.getUserMedia = async () => { window.__cameraRequests++; throw new DOMException('test: no camera', 'NotAllowedError'); };
    // Every WebGL context ever made, to see that left views give theirs back.
    window.__contexts = [];
    const get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
      const gl = get.call(this, type, ...rest);
      if (gl && /webgl/.test(type) && !window.__contexts.includes(gl)) window.__contexts.push(gl);
      return gl;
    };
  }, quality);
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  const errors = [], warnings = [], requests = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'warning') warnings.push(m.text()); });
  page.on('request', (r) => requests.push(new URL(r.url()).pathname));
  if (block) await page.route(block, (route) => route.abort());
  await page.goto(link(flags, extra));
  if (ready) await grounded(page);
  return { context, page, errors, warnings, requests };
}
const grounded = async (page) => {
  await page.waitForFunction(() => window.__app?.localSpaceport?.active && document.querySelector('#status')?.dataset.kind === 'keyboard');
  await frames(page, 3);
};
const frames = (page, n = 2) => page.evaluate((k) => new Promise((done) => { const step = () => (k-- > 0 ? requestAnimationFrame(step) : done()); step(); }), n);
const design = (page) => page.evaluate(() => {
  const scene = window.__app.localSpaceport.scene;
  return { installed: !!scene.design, inScene: !!scene.scene.getObjectByName('Tanegashima 2126'), view: window.__app.localSpaceport.activeView };
});
const pose = (page) => page.evaluate(() => { const p = window.__app.localSpaceport.viewPose(); return [...p.eye, ...p.target]; });
const apart = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
const liveContexts = (page) => page.evaluate(() => window.__contexts.filter((gl) => !gl.isContextLost()).length);

test('flag off: the authored port, and no module of the redesign is requested', async () => {
  const { context, page, errors, requests } = await open({ flags: '' });
  try {
    assert.deepEqual(await design(page), { installed: false, inScene: false, view: null });
    await page.keyboard.press('Shift');
    await page.locator('[data-ui="spaceport-entry"]').focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('#spaceport-view .spaceport-status')?.hidden);
    assert.equal(await page.evaluate(() => window.__app.spaceport.viewer.design), null);
    assert.ok(requests.some((r) => r.endsWith('/src/scene/localSpaceportScene.ts')), 'the request log sees modules');
    assert.deepEqual(requests.filter((r) => DESIGN.test(r)), []);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('flag on: the redesigned port opens, and the address keeps the flag through the Earth map and back', async () => {
  const { context, page, errors, requests } = await open();
  try {
    assert.deepEqual(await design(page), { installed: true, inScene: true, view: 'coast' });
    assert.ok(requests.some((r) => DESIGN.test(r)));
    const flag = () => page.evaluate(() => { const q = new URLSearchParams(location.search); return [q.get('flags'), q.get('site')]; });
    assert.deepEqual(await flag(), ['spaceport2126', 'ground']);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !window.__app.localSpaceport.active && !new URLSearchParams(location.search).has('site'));
    assert.deepEqual(await flag(), ['spaceport2126', null]);
    await page.evaluate(() => window.__app.localSpaceport.enter());
    await grounded(page);
    await page.waitForFunction(() => new URLSearchParams(location.search).get('site') === 'ground');
    assert.deepEqual(await flag(), ['spaceport2126', 'ground']);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('a redesign that cannot be fetched falls back to the authored port, on the ground and in the Launch Preview', async () => {
  const { context, page, errors, warnings } = await open({ block: /\/src\/scene\/spaceport\/index\.ts/ });
  try {
    assert.deepEqual(await design(page), { installed: false, inScene: false, view: null });
    assert.ok(warnings.some((w) => /2126 unavailable/.test(w)), 'and says so in the console');
    await openPreview(page);
    assert.equal(await page.evaluate(() => window.__app.spaceport.viewer.design), null);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('entering and leaving four times keeps geometries and textures level and gives every WebGL context back', async () => {
  const { context, page, errors } = await open();
  try {
    const memory = () => page.evaluate(() => { const m = window.__app.localSpaceport.renderer.info.memory; return [m.geometries, m.textures]; });
    await frames(page, 6);
    const first = await memory(), contexts = await liveContexts(page);
    // Over to the Earth map and back: the same scene waits.
    for (let i = 0; i < 4; i++) {
      await page.evaluate(() => window.__app.localSpaceport.map()); await frames(page, 2);
      await page.evaluate(() => window.__app.localSpaceport.enter()); await frames(page, 2);
    }
    assert.deepEqual(await memory(), first, 'the Earth map and back');
    // Out of the base (the scene is released) and in again (built anew). Each scene has a renderer of its own, and one or two
    // textures and geometries are uploaded only once something first comes into view (the authored port varies the same way).
    const near = (m) => m.every((n, i) => Math.abs(n - first[i]) <= 2);
    for (let i = 0; i < 4; i++) {
      await page.evaluate(() => window.__app.localSpaceport.map());
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => window.__app.localSpaceport.status === 'idle');
      assert.equal(await liveContexts(page), contexts - 1, `round ${i + 1}: leaving gives the context back`);
      await page.evaluate(() => { window.__app.mission.enter('cape'); window.__app.localSpaceport.enter(); });
      await grounded(page); await frames(page, 6);
      const now = await memory();
      assert.ok(near(now), `round ${i + 1}: the new scene holds what the first did: ${now} for ${first}`);
      assert.equal(await liveContexts(page), contexts);
    }
    assert.equal(await page.locator('#local-spaceport canvas').count(), 1);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('left while it is still loading: nothing arrives late, and it opens again', async () => {
  const { context, page, errors } = await open({ ready: false });
  try {
    await page.waitForFunction(() => window.__app?.localSpaceport?.status === 'loading');
    await page.evaluate(() => { window.__app.localSpaceport.map(); window.__app.localSpaceport.release(); });
    await page.waitForTimeout(1500);
    const canvases = await page.locator('#local-spaceport canvas').count();
    assert.ok(canvases <= 1, `${canvases} canvases`);
    await page.evaluate(() => window.__app.localSpaceport.enter());
    await grounded(page);
    assert.equal((await design(page)).installed, true);
    assert.equal(await page.locator('#local-spaceport canvas').count(), 1);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('switching between the old and the new port by link opens each one clean', async () => {
  const { context, page, errors, requests } = await open({ flags: '' });
  try {
    for (const flags of ['spaceport2126', '', 'spaceport2126']) {
      requests.length = 0;
      await page.goto(link(flags));
      await grounded(page);
      assert.equal((await design(page)).installed, !!flags);
      assert.equal(requests.some((r) => DESIGN.test(r)), !!flags);
    }
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('viewpoints: reduced motion jumps to five different places, and each one stays put', async () => {
  const { context, page, errors } = await open();
  try {
    const seen = [];
    for (const id of VIEWS) {
      const at = await page.evaluate((v) => { const l = window.__app.localSpaceport; l.goTo(v, true); const p = l.viewPose(); return [...p.eye, ...p.target]; }, id);
      await frames(page, 5);
      assert.equal((await design(page)).view, id);
      assert.ok(apart(at, await pose(page)) < .5, `${id}: the view does not drift or jump after arriving`);
      for (const other of seen) assert.ok(apart(at, other.at) > 5, `${id} and ${other.id} are different views`);
      seen.push({ id, at });
    }
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('viewpoints: a move eases, and a drag, a wheel turn or a hand rotation takes the camera at once', async () => {
  const { context, page, errors } = await open({ motion: 'no-preference' });
  try {
    const moving = () => page.evaluate(() => window.__app.localSpaceport.scene.director.moving);
    const takes = {
      drag: async () => { await page.mouse.move(700, 250); await page.mouse.down(); await page.mouse.move(720, 252); await page.mouse.up(); },
      wheel: async () => { await page.mouse.move(700, 250); await page.mouse.wheel(0, 120); },
      rotate: () => page.evaluate(() => window.__app.localSpaceport.rotate(.05, 0)),
      zoom: () => page.evaluate(() => window.__app.localSpaceport.zoom(.9)),
    };
    // Software GL is slow enough for a move to end between two calls, so each move is held open: only the visitor can end it.
    for (const [name, take] of Object.entries(takes)) {
      await page.evaluate(() => {
        const l = window.__app.localSpaceport, d = l.scene.director;
        l.goTo('coast', true); l.goTo('bridge', false);
        d.duration = Infinity;
      });
      assert.equal(await moving(), true, `${name}: the move has started`);
      await take(); await frames(page, 2);
      assert.equal(await moving(), false, `${name} stops it`);
      assert.equal((await design(page)).view, null, `${name}: no viewpoint is claimed any more`);
    }
    // Left alone, it arrives.
    await page.evaluate(() => window.__app.localSpaceport.goTo('terminal', false));
    await page.waitForFunction(() => !window.__app.localSpaceport.scene.director.moving);
    assert.equal((await design(page)).view, 'terminal');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

/** Opens with Enter on Launch Preview, as spaceport-camera.test.mjs does. */
async function openPreview(page) {
  await page.keyboard.press('Shift');
  const entry = page.locator('[data-ui="spaceport-entry"]');
  // With the terminal HUD the older base panel, which holds this button, waits behind Details.
  if (!await entry.isVisible() && await page.locator('#terminal-details').count()) await page.locator('#terminal-details').click();
  await entry.focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__app.spaceport.viewer && document.querySelector('#spaceport-view .spaceport-status')?.hidden);
}

test('Launch Preview shows the same redesigned port and hands the ground camera and its viewpoint back', async () => {
  const { context, page, errors } = await open();
  try {
    await page.evaluate(() => window.__app.localSpaceport.goTo('deck', true));
    await frames(page, 4);
    const before = await pose(page), contexts = await liveContexts(page);
    await openPreview(page);
    assert.equal(await page.evaluate(() => !!window.__app.spaceport.viewer.scene.getObjectByName('Tanegashima 2126')), true);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !window.__app.spaceport.active);
    await frames(page, 4);
    assert.ok(apart(before, await pose(page)) < 1e-3, 'the ground camera is back where it was');
    assert.equal(await liveContexts(page), contexts, 'the preview gave its context back');
    assert.equal((await design(page)).view, 'deck', 'and the viewpoint is still the one on screen');
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('changing quality while standing in the port rebuilds it for that quality, and back again without a trace', async () => {
  const { context, page, errors } = await open({ scale: .5 });
  try {
    await page.evaluate(() => window.__app.localSpaceport.goTo('terminal', true)); await frames(page, 6);
    const look = () => page.evaluate(() => {
      const { scene, model, renderer } = window.__app.localSpaceport.scene;
      let authored = 0, roots = 0;
      model.traverse((o) => { let shown = true; for (let n = o; n; n = n.parent) shown &&= n.visible; if (shown && o.isMesh) authored += o.geometry.index?.count ?? 0; });
      for (const o of scene.children) if (o.name === 'Tanegashima 2126') roots++;
      return { authored, roots, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures };
    });
    const eye = await pose(page), low = await look();
    const change = async (quality) => {
      await page.evaluate(() => {
        const s = window.__app.localSpaceport.scene, install = s.installDesign;
        s.installDesign = function (...a) { const t = performance.now(); install.apply(this, a); window.__rebuildMs = Math.round(performance.now() - t); };
      });
      await page.evaluate((q) => { window.__app.state.quality = q; }, quality);
      await page.waitForFunction((l) => window.__app.localSpaceport.scene.low === l && !window.__app.localSpaceport.scene.pendingVehicle, quality === 'low');
      await frames(page, 4);
      console.log('rebuild for', quality, await page.evaluate(() => window.__rebuildMs), 'ms of main thread');
      assert.deepEqual(await design(page), { installed: true, inScene: true, view: 'terminal' });
      assert.ok(apart(eye, await pose(page)) < .5, 'the camera stays where it was');
      return look();
    };
    const high = await change('high');
    assert.equal(high.roots, 1);
    assert.ok(high.authored > low.authored, `High keeps more of the authored campus: ${JSON.stringify({ low, high })}`);
    const again = await change('low');
    assert.deepEqual([again.authored, again.roots], [low.authored, 1], 'the authored meshes are trimmed from their originals again');
    for (const kind of ['geometries', 'textures']) assert.ok(Math.abs(again[kind] - low[kind]) <= 2, `${kind}: ${again[kind]} for ${low[kind]}`);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test('an upright phone opens on the upright framing, the one its Coast viewpoint shows', async () => {
  const { context, page, errors } = await open({ viewport: PHONE, phone: true });
  try {
    const opened = await pose(page);
    await page.evaluate(() => window.__app.localSpaceport.goTo('coast', true));
    await frames(page, 3);
    assert.ok(apart(opened, await pose(page)) < .5, `opened at ${opened.map(Math.round)}, Coast is ${(await pose(page)).map(Math.round)}`);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

/** The terminal HUD (src/ui/spaceport/terminalHud.ts) once main.ts builds it; until then these cases are skipped, not passed. */
const hud = async (page, t) => {
  await frames(page, 4);
  if (await page.locator('#terminal-dock').count()) { await page.locator('#terminal-dock').waitFor(); return true; }
  t.skip('waits for main.ts to build the terminal HUD');
  return false;
};

test('HUD: flag off builds none of it', async () => {
  const { context, page } = await open({ flags: '' });
  try {
    assert.equal(await page.locator('#terminal-dock, .th-place').count(), 0);
    assert.equal(await page.evaluate(() => /terminal-/.test(document.body.className)), false);
  } finally { await context.close(); }
});

for (const [way, setup] of [['click', { viewport: DESK, scale: .5 }], ['keyboard', { viewport: DESK, scale: .5 }], ['tap', { viewport: PHONE, phone: true }]]) {
  test(`HUD: the primary button (${way}) opens the planet chart on Mars, booking reaches the SL-226 boarding card, and Back returns to the port`, async (t) => {
    const { context, page, errors } = await open(setup);
    try {
      if (!await hud(page, t)) return;
      const start = page.locator('#terminal-start');
      assert.match(await page.locator('.th-next').textContent(), /SL-226/);
      const act = async (l) => { if (way === 'tap') await l.tap(); else if (way === 'click') await l.click(); else { await l.focus(); await page.keyboard.press('Enter'); } };
      await act(start);
      // The app's own journey flow, as from the dashboard: the chart with Mars chosen, then Book.
      await page.locator('.sl-world[data-world="mars"][aria-pressed="true"]').waitFor();
      await act(page.locator('.sl-book'));
      const card = page.locator('.picker-card[data-screen="confirm"]');
      await card.waitFor();
      assert.equal((await page.locator('.picker-flight').textContent()).trim(), 'SL-226');
      assert.equal(await page.evaluate(() => window.__app.flow.confirmed), 'jezero');
      assert.equal(await page.evaluate(() => window.__app.mission.trip), null, 'nothing has launched');
      assert.equal(await page.locator('#terminal-dock').isVisible(), false, 'the terminal steps aside');
      // Back, once to the chart and once more to the port (Escape does not leave this card, with or without the flag).
      await act(page.locator('.picker-back'));
      await card.waitFor({ state: 'hidden' });
      await act(page.locator('.sl-exit'));
      await grounded(page);
      await page.locator('#terminal-dock').waitFor();
      assert.equal((await design(page)).installed, true);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });
}

for (const [way, setup] of [['keyboard', { viewport: DESK }], ['tap', { viewport: PHONE, phone: true }]]) {
  test(`HUD: every viewpoint can be reached by ${way}, and the pressed chip is the view on screen`, async (t) => {
    const { context, page, errors } = await open(setup);
    try {
      if (!await hud(page, t)) return;
      const act = async (l) => { if (way === 'tap') await l.tap(); else { await l.focus(); await page.keyboard.press('Enter'); } };
      const explore = page.locator('#terminal-explore-toggle');
      await act(explore);
      assert.equal(await explore.getAttribute('aria-expanded'), 'true');
      for (const id of VIEWS) {
        const chip = page.locator(`#terminal-views [data-view="${id}"]`);
        await act(chip); await frames(page, 3);
        assert.equal((await design(page)).view, id);
        assert.deepEqual(await page.locator('#terminal-views [aria-pressed="true"]').evaluateAll((l) => l.map((e) => e.dataset.view)), [id]);
        const box = await chip.boundingBox();
        if (way === 'tap') assert.ok(box.height >= 44 && box.width >= 44, `${id}: ${JSON.stringify(box)}`);
      }
      await page.evaluate(() => window.__app.localSpaceport.rotate(.05, 0)); await frames(page, 3);
      assert.equal(await page.locator('#terminal-views [aria-pressed="true"]').count(), 0, 'after a drag no chip claims the view');
      if (way === 'keyboard') {
        await page.locator('#terminal-views [data-view="coast"]').focus();
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('#terminal-views').isVisible(), false);
        assert.equal(await page.evaluate(() => document.activeElement.id), 'terminal-explore-toggle');
        assert.equal((await design(page)).installed, true, 'that Escape did not also leave the port');
      }
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });
}

test('HUD: using it asks for no camera, and it goes away with the ground view', async (t) => {
  const { context, page, errors } = await open();
  try {
    if (!await hud(page, t)) return;
    const asked = await page.evaluate(() => window.__cameraRequests);
    for (const id of ['#terminal-explore-toggle', '#terminal-departures-toggle', '#terminal-details']) { await page.locator(id).click(); await frames(page, 2); }
    assert.equal(await page.evaluate(() => window.__cameraRequests), asked);
    await page.evaluate(() => window.__app.localSpaceport.map());
    await page.waitForFunction(() => document.querySelector('#terminal-dock').hidden && !document.body.classList.contains('terminal-hud'));
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

// The budget cases draw a quarter of the pixels (scale .5): software GL is slow, and layout, triangles and calls stay the same.
/** Draws `views` one after another and returns the most triangles and calls of any frame, shadow pass included. */
const measure = (page, views) => page.evaluate(async (ids) => {
  const l = window.__app.localSpaceport, info = l.renderer.info, out = {};
  const frame = () => new Promise((r) => requestAnimationFrame(r));
  info.autoReset = false;
  for (const id of ids) {
    l.goTo(id, true);
    let calls = 0, triangles = 0;
    for (let i = 0; i < 5; i++) {
      if (i === 2) l.scene.shadowKey = ''; // one frame that also redraws the shadow map
      info.reset(); await frame(); // our callback runs after the app's own in the same frame
      calls = Math.max(calls, info.render.calls); triangles = Math.max(triangles, info.render.triangles);
    }
    out[id] = { calls, triangles };
  }
  info.autoReset = true;
  return out;
}, views);
for (const [name, setup, budget] of [
  ['desktop High', { viewport: DESK, quality: 'high' }, { triangles: 400_000, calls: 150 }],
  ['phone Low', { viewport: PHONE, phone: true, quality: 'low' }, { triangles: 120_000, calls: 70 }],
]) {
  test(`render budget, ${name}: every viewpoint, day and night, within ${budget.triangles} triangles and ${budget.calls} calls`, async () => {
    const over = [];
    for (const [sky, date] of [['day', '2126-04-10T03:00Z'], ['night', '2126-04-10T15:00Z']]) {
      const { context, page, errors } = await open({ ...setup, scale: .5, extra: `&date=${date}` });
      try {
        await frames(page, 4);
        const measured = await measure(page, VIEWS);
        console.log(name, sky, JSON.stringify(measured));
        for (const [id, m] of Object.entries(measured)) {
          assert.ok(m.calls > 0, `${sky} ${id} was drawn`);
          if (m.triangles > budget.triangles || m.calls > budget.calls) over.push(`${sky} ${id}: ${m.triangles} triangles, ${m.calls} calls`);
        }
        assert.deepEqual(errors, []);
      } finally { await context.close(); }
    }
    assert.deepEqual(over, []);
  });
}

test('render budget: a port built on High and then switched to Low keeps to the Low budget', async () => {
  const { context, page } = await open({ quality: 'high', viewport: PHONE, scale: .5 });
  try {
    await page.evaluate(() => { window.__app.state.quality = 'low'; });
    await page.waitForFunction(() => window.__app.localSpaceport.scene.low);
    await frames(page, 6);
    const measured = await measure(page, ['coast', 'terminal']);
    console.log('High to Low', JSON.stringify(measured));
    for (const m of Object.values(measured)) assert.ok(m.triangles <= 120_000 && m.calls <= 70, JSON.stringify(measured));
  } finally { await context.close(); }
});

for (const [name, setup, triangles] of [['High', { quality: 'high', viewport: DESK }, 400_000], ['phone Low', { quality: 'low', viewport: PHONE, phone: true }, 400_000]]) {
  test(`render budget: Launch Preview with the redesign, ${name}: opening, presets and launch within ${triangles} triangles a frame`, async () => {
    const { context, page, errors } = await open({ ...setup, scale: .5 });
    try {
      // The same measurement as spaceport-render-budget.test.mjs: every frame, shadow maps included.
      await page.evaluate(async () => {
        const { SpaceportPreview } = await import('/src/scene/spaceportPreview.ts');
        const original = SpaceportPreview.prototype.update; window.__frames = [];
        SpaceportPreview.prototype.update = function (dt, reduced) {
          this.renderer.info.autoReset = false; this.renderer.info.reset();
          original.call(this, dt, reduced);
          const r = this.renderer.info.render; if (r.calls) window.__frames.push([r.triangles, r.calls, this.view, +this.time.toFixed(1)]);
        };
      });
      await openPreview(page);
      for (const view of ['overview', 'terminal', 'deck', 'pad', 'launch']) {
        await page.evaluate((v) => { const p = window.__app.spaceport.viewer; p.setView(v, { animate: false }); }, view);
        for (const time of [0, 5, 9.5, 14]) { await page.evaluate((s) => window.__app.spaceport.viewer.seek(s), time); await frames(page, 1); }
      }
      const all = await page.evaluate(() => window.__frames);
      const worst = all.reduce((a, b) => (b[0] > a[0] ? b : a));
      console.log('Launch Preview', name, all.length, 'frames, worst', JSON.stringify(worst), 'most calls', Math.max(...all.map((f) => f[1])));
      assert.ok(all.length > 20);
      assert.ok(worst[0] <= triangles, `${worst}`);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });
}
