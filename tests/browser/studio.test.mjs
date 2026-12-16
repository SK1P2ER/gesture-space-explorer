// Experimental Planet Selection Studio (?flags=picker3d,studio): free mode's screens 2–3 drawn as a view of their own
// by the app's existing renderer and loop.
//   node --test --test-concurrency=1 tests/browser/studio.test.mjs
// Dev server. State is read and hand frames are INJECTED through the dev-only window.__app (synthetic observations,
// not a camera, not a hand). Desktop Chromium with the camera refused: nothing here is phone or real-hand evidence.
//   ENGINE=firefox|webkit picks another Playwright engine (default chromium; the nightly cross-engine workflow).
//   ENGINE_PATH=<executable> launches a browser build other than the one playwright-core pins.
import assert from 'node:assert/strict';
import { after, before, test as rawTest } from 'node:test';
import * as playwright from 'playwright-core';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { warmUp } from './helpers/warmup.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const ENGINE = process.env.ENGINE || 'chromium';
assert.ok(['chromium', 'firefox', 'webkit'].includes(ENGINE), `ENGINE must be chromium, firefox or webkit, not ${ENGINE}`);
// Firefox blocklists a GPU-less CI runner's software GL ("AllowWebgl2:false restricts context creation on this
// system"), so the app gets no WebGL context at all: force it on, as the GPU a phone has would allow.
const firefoxUserPrefs = ENGINE === 'firefox' ? { 'webgl.force-enabled': true } : undefined;
const engine = { launch: (options) => playwright[ENGINE].launch({ ...options, firefoxUserPrefs, executablePath: process.env.ENGINE_PATH || undefined }) };
const only = process.env.STUDIO_ONLY !== undefined ? new RegExp(process.env.STUDIO_ONLY || '(?!)') : null;
let selectedCases = 0;
// FAIL_SCREENSHOTS=<dir> (CI): every page is photographed as its context closes, which the tests do in finally, so
// after a failed assertion too. A passing test's photographs are deleted; a failing test keeps all of its pages
// (the passing cases of its loop as well, to compare with), and CI uploads the folder as an artifact.
const shotRoot = process.env.FAIL_SCREENSHOTS || null;
let shotDir = null, shotCount = 0;
function test(name, fn) {
  if (only && !only.test(name)) return;
  selectedCases++;
  if (!shotRoot) return rawTest(name, fn);
  return rawTest(name, async (t) => {
    shotDir = join(shotRoot, name.replace(/[^\w.-]+/g, '-').slice(0, 90));
    shotCount = 0;
    rmSync(shotDir, { recursive: true, force: true });
    await fn(t);
    rmSync(shotDir, { recursive: true, force: true });
  });
}
async function photograph(page) {
  if (!shotDir || page.isClosed()) return;
  try {
    const { width, height } = page.viewportSize() ?? { width: 0, height: 0 };
    const lang = await page.evaluate(() => document.documentElement.lang).catch(() => '');
    mkdirSync(shotDir, { recursive: true });
    await page.screenshot({ path: join(shotDir, `${String(++shotCount).padStart(2, '0')}-${width}x${height}-${lang || 'page'}.png`), timeout: 5000 });
  } catch {
    // A photograph is evidence only: never the reason a test fails.
  }
}
let server, browser, url;
before(async () => {
  server = await createServer({ root, logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
  await server.listen();
  url = server.resolvedUrls.local[0].replace(/\/$/, '');
  await warmUp(engine, url);
  browser = await engine.launch({ headless: true });
  // EXPECT_SYSTEM_UI=<family> (CI): the layouts are measured with that font for Latin text and spaces. If the runner's
  // fontconfig did not take it, stop here, not with a layout failure that would send someone after the wrong cause.
  if (process.env.EXPECT_SYSTEM_UI) {
    const page = await browser.newPage();
    const widths = await page.evaluate(async (family) => {
      await document.fonts.load(`16px "${family}"`);
      const ctx = document.createElement('canvas').getContext('2d');
      const width = (font) => { ctx.font = font; return ctx.measureText('Keyboard mode: Hand control paused 0123').width; };
      return { systemUi: width('16px system-ui'), expected: width(`16px "${family}"`), monospace: width('16px monospace') };
    }, process.env.EXPECT_SYSTEM_UI);
    await page.close();
    assert.ok(widths.expected !== widths.monospace && Math.abs(widths.systemUi - widths.expected) < 0.01,
      `system-ui must be ${process.env.EXPECT_SYSTEM_UI} on this runner: ${JSON.stringify(widths)}`);
  }
});
after(async () => { await browser?.close(); await server?.close(); });

const STUDIO = 'flags=picker3d,studio';
async function open(path, { width = 1280, height = 800, lang = 'en' } = {}) {
  const context = await browser.newContext({ reducedMotion: 'reduce', viewport: { width, height } });
  await context.addInitScript((lang) => {
    localStorage.setItem('gse.quality', 'low');
    localStorage.setItem('gse.lang', lang);
    // Playwright's Windows WebKit has neither (Linux WebKit and phones have both): stand-ins, so a local run on
    // Windows reaches the app instead of stopping here or on the first tap's audio unlock.
    if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: {}, configurable: true });
    window.AudioContext ??= class { resume() { return Promise.resolve(); } };
    window.__cameraRequests = 0;
    const getUserMedia = async () => {
      window.__cameraRequests++;
      throw new DOMException('test: no camera', 'NotAllowedError');
    };
    // On the prototype and the object itself: in Linux WebKit a plain assignment did not last (the real one was called).
    const stub = { value: getUserMedia, configurable: true, writable: true };
    if (window.MediaDevices) Object.defineProperty(MediaDevices.prototype, 'getUserMedia', stub);
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', stub);
    window.__getUserMedia = getUserMedia;
    window.__mediaDevices = navigator.mediaDevices;
    // Evidence for a click that seems to do nothing: every press and click the page received.
    window.__input = [];
    for (const type of ['pointerdown', 'click']) {
      addEventListener(type, (e) => {
        const t = e.target instanceof Element ? e.target : null;
        window.__input.push(`${type} ${t ? t.id || t.className || t.tagName : '?'} detail=${e.detail} trusted=${e.isTrusted}`);
      }, { capture: true });
    }
    // Raw counters: draw calls per WebGL context, the contexts created, listeners on window and document.
    const draws = new Map(), contexts = new Set(), listeners = { window: 0, document: 0 };
    for (const fn of ['drawElements', 'drawArrays', 'drawArraysInstanced', 'drawElementsInstanced']) {
      const original = WebGL2RenderingContext.prototype[fn];
      WebGL2RenderingContext.prototype[fn] = function (...a) { draws.set(this, (draws.get(this) ?? 0) + 1); return original.apply(this, a); };
    }
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (type, ...a) { const c = getContext.call(this, type, ...a); if (c && /webgl/.test(type)) contexts.add(c); return c; };
    const name = (c) => c.canvas.id || c.canvas.parentElement?.id || 'canvas';
    window.__draws = () => Object.fromEntries([...contexts].map((c) => [name(c), draws.get(c) ?? 0]));
    window.__drawsReset = () => draws.clear();
    window.__contexts = () => contexts.size;
    for (const [label, target] of [['window', window], ['document', document]]) {
      const add = target.addEventListener, remove = target.removeEventListener;
      target.addEventListener = function (...a) { listeners[label]++; return add.apply(this, a); };
      target.removeEventListener = function (...a) { listeners[label]--; return remove.apply(this, a); };
    }
    window.__listeners = () => ({ ...listeners });
  }, lang);
  const page = await context.newPage();
  // The front page is the visible one. A hand-control session that starts on a hidden page stops at once, without
  // asking for the camera (tracking.ts), and headless WebKit on Linux may not count a new page as shown.
  await page.bringToFront();
  page.setDefaultTimeout(60000);
  // LATIN_FONT=<family>: draw the Latin text and spaces in that font, as a platform whose system-ui it is would (Burmese
  // stays in the self-hosted Noto Sans Myanmar): LATIN_FONT=Roboto is CI's phone font; LATIN_FONT=Verdana is close to the
  // DejaVu Sans of a stock Linux desktop. Used to reproduce, on Windows, a layout that fails on another platform's fonts.
  if (process.env.LATIN_FONT) {
    await context.addInitScript((family) => {
      document.addEventListener('DOMContentLoaded', () => {
        const style = document.createElement('style');
        style.textContent = `*:not(code, pre, kbd) { font-family: 'Noto Sans Myanmar', ${family}, sans-serif !important; }`;
        document.head.append(style);
      });
    }, process.env.LATIN_FONT);
  }
  if (shotRoot) {
    const close = context.close.bind(context);
    context.close = async (...a) => { await photograph(page); return close(...a); };
  }
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url + path);
  await page.waitForFunction(() => window.__app?.mission && window.__app.trackingFrame && document.querySelector('#status')?.dataset.kind === 'keyboard');
  return { context, page, errors };
}
const frames = (page, n = 20) => page.evaluate((n) => new Promise((done) => { let i = 0; const f = () => (++i >= n ? done() : requestAnimationFrame(f)); requestAnimationFrame(f); }), n);
/** The app's textures have loaded: the header's loading row, which makes the header taller, is gone. */
const loaded = (page) => page.waitForFunction(() => document.querySelector('#loading')?.hidden !== false);
/**
 * Shows the camera preview's production geometry (no webcam), then waits for the picker's next layout and a frame to
 * paint it. The picker lays out again when a page element it keeps clear of changes size (a ResizeObserver; the
 * preview gets a box), and every layout reads the page as it is then: the first one after the change is its answer.
 */
const showPreview = async (page) => {
  const before = await page.evaluate(() => { document.querySelector('#preview').hidden = false; return window.__app.picker.view.layoutGeneration; });
  await page.waitForFunction((g) => window.__app.picker.view.layoutGeneration > g, before);
  await frames(page, 1);
};
/** Which WebGL contexts drew during n frames (true / false per canvas). */
const drew = async (page, n = 20) => { await frames(page, 3); await page.evaluate(() => window.__drawsReset()); await frames(page, n); return page.evaluate(() => Object.fromEntries(Object.entries(window.__draws()).map(([k, v]) => [k, v > 0]))); };
const entryShown = (page) => page.waitForFunction(() => window.__app.picker && !document.querySelector('#picker-entry').hidden);
/**
 * Waits until the element is visible and its box has stayed put for `n` frames, so a click lands on it. A page that
 * is still loading moves things: the header's loading row going away shifts the header's buttons and the dock.
 */
const steady = async (page, selector, n = 3) => {
  const still = await page.locator(selector).evaluate((e, n) => new Promise((done) => {
    const box = () => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(); };
    const visible = () => e.checkVisibility?.({ visibilityProperty: true }) ?? getComputedStyle(e).visibility === 'visible';
    let last = box(), same = 0, left = 600;
    const tick = () => {
      const now = box();
      same = now === last && visible() && e.getClientRects().length > 0 ? same + 1 : 0;
      last = now;
      if (same >= n) done(true); else if (--left <= 0) done(false); else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }), n);
  assert.ok(still, `${selector} never stayed visible and still for ${n} frames`);
};
const shown = (page) => page.waitForFunction(() => window.__app.picker && !document.querySelector('#destination-picker').hidden && window.__app.picker.view.currentTargets.length > 0);
const openStudio = async (page) => { await entryShown(page); await page.locator('#picker-open').click(); await shown(page); await frames(page, 6); };
const target = (id) => `#destination-picker .picker-target[data-base="${id}"]`;
/**
 * Taps a destination and waits for its preview. First the page loads and the orb stays put, since the loading row going
 * away moves the dock (a tap aimed before that lands where the orb was). If the preview never comes, the error says
 * which case it was, the presses and clicks the page received, the flow's screen and generation, and the loading row.
 */
const tapTarget = async (page, id, where) => {
  await loaded(page);
  await steady(page, target(id));
  await page.locator(target(id)).click();
  await page.waitForFunction((id) => window.__app.flow.preview === id, id).catch(async (error) => {
    const state = await page.evaluate(() => {
      const flow = window.__app.flow, loading = document.querySelector('#loading');
      return { input: window.__input.slice(-10), screen: flow.screen, preview: flow.preview, generation: flow.generation,
        loading: loading && { hidden: loading.hidden, text: loading.textContent.trim().slice(0, 60) } };
    });
    throw new Error(`${where}: ${id} never became the preview\n${error.message}\n${JSON.stringify(state)}`, { cause: error });
  });
};
const pose = (page, which) => page.evaluate((which) => { const a = window.__app, c = which === 'rig' ? a.rig.camera : a.localSpaceport.camera; return [...c.position.toArray(), ...c.quaternion.toArray(), c.fov, c.zoom, JSON.stringify(c.view)]; }, which);
/** Position, quaternion, fov and zoom within 1e-9, and the same view offset (when given). */
const samePose = (p, q) => p.slice(0, 9).every((v, i) => Math.abs(v - q[i]) < 1e-9) && p[9] === q[9];
const ui = (page) => page.evaluate(() => {
  const a = window.__app, vis = (s) => { const e = document.querySelector(s); return !!e && !e.hidden && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const group = a.picker.view.object3d;
  return { mode: a.modes.mode, base: a.mission.base?.base.id ?? null, destination: a.mission.destination?.base.id ?? null,
    flow: a.flow.screen, preview: a.flow.preview, confirmed: a.flow.confirmed,
    studio: a.studio?.active ?? null, studioClass: document.body.classList.contains('studio-view'), flowClass: document.body.classList.contains('destination-flow'),
    orbsIn: group.parent === a.studio?.scene ? 'studio' : group.parent === a.system.scene ? 'system' : 'other',
    ground: a.localSpaceport.active, groundHidden: a.localSpaceport.host.hidden, groundStatus: a.localSpaceport.status,
    targets: a.picker.view.currentTargets.map((t) => t.baseId), hover: a.picker.logic.hover, progress: a.picker.logic.confirmProgress, waitingRelease: a.picker.logic.waitingRelease,
    charge: Number(document.querySelector('#destination-picker .picker-card')?.style.getPropertyValue('--charge') || 0),
    state: document.querySelector('#destination-picker .picker-state')?.textContent ?? '', chip: vis('#destination-picker .picker-confirmed'),
    entry: vis('#picker-entry'), hudTitle: vis('header.hud.top h1'), missionHud: vis('#mission-hud'), timebar: vis('#timebar'), basePanel: vis('#base-panel'),
    labels: getComputedStyle(document.querySelector('#labels')).visibility, focus: document.activeElement?.id || document.activeElement?.className || '',
    details: a.picker.view.detailsOpen, paused: a.clock.paused, clock: a.clock.time };
});
/** INJECTED hand frames, 50 ms apart (the method of destination-picker.test.mjs). */
function feed(page, ms, { pose, pointer = null, thumbsUp = false }) {
  return page.evaluate(({ ms, pose, pointer, thumbsUp }) => {
    const a = window.__app;
    a.__t ??= 100000;
    for (let i = 0; i <= ms; i += 50) {
      a.__t += 50;
      a.gestures.ui = { pose, action: null, pointer, hoverId: null, progress: 0 };
      a.gestures.lastObs = pose === null ? null : { pose, thumbsUp, center: pointer ?? { x: 0.5, y: 0.5 }, fingers: { thumb: thumbsUp, index: pose === 'point', middle: false, ring: false, pinky: false } };
      a.trackingFrame(a.__t);
    }
  }, { ms, pose, pointer, thumbsUp });
}
const thumbFor = (page, ms) => feed(page, ms, { pose: 'fist', thumbsUp: true });
const showHand = (page) => feed(page, 100, { pose: 'fist', thumbsUp: false });
const noHand = (page, ms) => feed(page, ms, { pose: null });
const orb = (page, id) => page.evaluate((id) => { const t = window.__app.picker.view.currentTargets.find((x) => x.baseId === id); return { x: t.x / innerWidth, y: t.y / innerHeight }; }, id);
const resources = (page) => page.evaluate(() => {
  const a = window.__app, i = a.renderer.info;
  return { geometries: i.memory.geometries, textures: i.memory.textures, programs: i.programs.length, orbObjects: a.picker.view.object3d.children.length,
    studioScene: a.studio.scene.children.length, systemScene: a.system.scene.children.length, pickerDom: document.querySelectorAll('#destination-picker *').length,
    canvases: document.querySelectorAll('canvas').length, contexts: window.__contexts(), listeners: window.__listeners() };
});

test('studio from the globe view: only the studio is drawn; Back restores the view, camera pose, controls, focus and mission', async () => {
  const { context, page, errors } = await open(`/?base=cape&${STUDIO}`);
  await entryShown(page);
  await page.evaluate(() => window.__app.bus.emit({ type: 'togglePause' })); // the app's own Pause: a still camera to compare
  await frames(page, 20);
  const before = { ui: await ui(page), pose: await pose(page, 'rig'), res: await resources(page) };
  assert.equal(before.ui.studio, false);
  await openStudio(page);
  const inside = await ui(page);
  assert.deepEqual({ studio: inside.studio, cls: inside.studioClass, orbsIn: inside.orbsIn, flow: inside.flow, labels: inside.labels }, { studio: true, cls: true, orbsIn: 'studio', flow: 'select', labels: 'hidden' });
  assert.deepEqual(await drew(page), { scene: true });
  // The rig keeps its position, orientation and lens. (Its view offset follows the page's panels, which the flow hides,
  // with or without the studio; it is compared after Back, below.)
  assert.ok(samePose(before.pose.slice(0, 9), (await pose(page, 'rig')).slice(0, 9)), 'the studio moved the rig camera');
  assert.equal(await page.evaluate(() => window.__app.studio.scene.children.length), 1, 'the studio scene holds the orb group only');
  await page.locator('#destination-picker .picker-back').click();
  await entryShown(page);
  await frames(page, 20);
  const after = { ui: await ui(page), pose: await pose(page, 'rig'), res: await resources(page) };
  assert.deepEqual({ studio: after.ui.studio, cls: after.ui.studioClass, flowCls: after.ui.flowClass, orbsIn: after.ui.orbsIn, flow: after.ui.flow, entry: after.ui.entry },
    { studio: false, cls: false, flowCls: false, orbsIn: 'system', flow: 'closed', entry: true });
  assert.ok(samePose(before.pose, after.pose), 'the rig camera pose changed across the studio');
  for (const k of ['hudTitle', 'missionHud', 'timebar', 'basePanel', 'labels', 'mode', 'base', 'destination', 'paused']) assert.equal(after.ui[k], before.ui[k], k);
  assert.equal(after.ui.focus, 'picker-open');
  // The first opening makes the picker's orbs and labels (counted in the repeated-cycles test); the page's canvases,
  // WebGL contexts and scenes are as they were.
  for (const k of ['canvases', 'contexts', 'studioScene', 'systemScene']) assert.equal(after.res[k], before.res[k], k);
  assert.deepEqual(errors, []);
  await context.close();
});

test('studio from the ground view: the ground renderer is kept but not drawn; Back restores the ground view and its camera', async () => {
  const { context, page, errors } = await open(`/?${STUDIO}`);
  await page.waitForFunction(() => window.__app.localSpaceport.active);
  await entryShown(page);
  await frames(page, 20);
  const before = { ui: await ui(page), pose: await pose(page, 'ground'), res: await resources(page), drew: await drew(page) };
  const groundCanvas = Object.keys(before.drew).find((k) => k !== 'scene');
  assert.deepEqual(before.drew, { scene: false, [groundCanvas]: true });
  await openStudio(page);
  const inside = await ui(page);
  assert.deepEqual({ studio: inside.studio, ground: inside.ground, hidden: inside.groundHidden, status: inside.groundStatus, orbsIn: inside.orbsIn }, { studio: true, ground: false, hidden: true, status: 'ready', orbsIn: 'studio' });
  assert.deepEqual(await drew(page), { scene: true, [groundCanvas]: false });
  // The mission clock is not stopped for the studio.
  const c0 = inside.clock;
  await page.waitForFunction((c0) => window.__app.clock.time > c0, c0);
  await page.locator('#destination-picker .picker-back').click();
  await page.waitForFunction(() => window.__app.localSpaceport.active);
  await entryShown(page);
  await frames(page, 20);
  const after = { ui: await ui(page), pose: await pose(page, 'ground'), res: await resources(page), drew: await drew(page) };
  assert.deepEqual({ studio: after.ui.studio, ground: after.ui.ground, hidden: after.ui.groundHidden, flow: after.ui.flow, orbsIn: after.ui.orbsIn, base: after.ui.base, destination: after.ui.destination },
    { studio: false, ground: true, hidden: false, flow: 'closed', orbsIn: 'system', base: 'cape', destination: null });
  assert.deepEqual(after.drew, { scene: false, [groundCanvas]: true });
  assert.ok(samePose(before.pose, after.pose), 'the ground camera pose changed across the studio');
  assert.equal(after.ui.focus, 'picker-open');
  assert.equal(after.res.canvases, before.res.canvases);
  assert.equal(after.res.contexts, before.res.contexts);
  assert.deepEqual(errors, []);
  await context.close();
});

test('studio: the existing controller drives it (preview, Details, stale charge, destination change, refusal, Confirm, Mission Ready, Launch)', async () => {
  const { context, page, errors } = await open(`/?base=cape&${STUDIO}`);
  await openStudio(page);
  // 👆: under 450 ms nothing; then a preview only.
  await feed(page, 400, { pose: 'point', pointer: await orb(page, 'jezero') });
  let s = await ui(page);
  assert.deepEqual({ preview: s.preview, hover: s.hover }, { preview: null, hover: 'jezero' });
  await feed(page, 150, { pose: 'point', pointer: await orb(page, 'jezero') });
  await frames(page, 3);
  s = await ui(page);
  assert.deepEqual({ preview: s.preview, flow: s.flow, destination: s.destination, confirmed: s.confirmed }, { preview: 'jezero', flow: 'select', destination: null, confirmed: null });
  // Details: opening cancels the charge; a 👍 held through it confirms nothing and owes a release afterwards.
  await showHand(page); await thumbFor(page, 250); await frames(page, 3);
  assert.ok((await ui(page)).charge > 0.3);
  await page.locator('#destination-picker .picker-details').click();
  await frames(page, 3);
  s = await ui(page);
  assert.deepEqual({ details: s.details, progress: s.progress, charge: s.charge }, { details: true, progress: 0, charge: 0 });
  await thumbFor(page, 1500); await frames(page, 3);
  assert.equal((await ui(page)).flow, 'select');
  await page.keyboard.press('Escape');
  await frames(page, 3);
  s = await ui(page);
  assert.equal(s.details, false);
  assert.match(s.focus, /picker-details/);
  await thumbFor(page, 2000); await frames(page, 3);
  s = await ui(page);
  assert.deepEqual({ flow: s.flow, charge: s.charge, waitingRelease: s.waitingRelease }, { flow: 'select', charge: 0, waitingRelease: true });
  // Tracking loss and a camera stop leave no charge.
  await showHand(page); await thumbFor(page, 250); await frames(page, 3);
  assert.ok((await ui(page)).charge > 0.3);
  await noHand(page, 400); await frames(page, 3);
  s = await ui(page);
  assert.deepEqual({ progress: s.progress, charge: s.charge, flow: s.flow }, { progress: 0, charge: 0, flow: 'select' });
  await showHand(page); await thumbFor(page, 250); await frames(page, 3);
  await page.evaluate(() => window.__app.trackingDeps.stopped());
  await frames(page, 3);
  s = await ui(page);
  assert.deepEqual({ progress: s.progress, charge: s.charge, flow: s.flow }, { progress: 0, charge: 0, flow: 'select' });
  // A destination change mid-hold: nothing confirms, a release must be observed (no hand seen is not one).
  await showHand(page); await thumbFor(page, 250);
  await page.locator(target('kraken')).click();
  await thumbFor(page, 2000); await frames(page, 3);
  s = await ui(page);
  assert.deepEqual({ flow: s.flow, preview: s.preview, confirmed: s.confirmed, waitingRelease: s.waitingRelease }, { flow: 'select', preview: 'kraken', confirmed: null, waitingRelease: true });
  await noHand(page, 300); await thumbFor(page, 2000); await frames(page, 3);
  assert.equal((await ui(page)).flow, 'select');
  // The same destination chosen again keeps the hold.
  await showHand(page); await thumbFor(page, 200);
  await page.locator(target('kraken')).click();
  await thumbFor(page, 200); await frames(page, 3);
  assert.ok((await ui(page)).progress > 0.5);
  await showHand(page);
  // A refusal (INJECTED: the mission's own choose() made a no-op) stays on the selection; the held 👍 does not retry.
  await page.evaluate(() => { window.__app.mission.choose = () => {}; });
  await thumbFor(page, 700); await frames(page, 4);
  s = await ui(page);
  assert.deepEqual({ flow: s.flow, confirmed: s.confirmed, destination: s.destination, chip: s.chip, studio: s.studio }, { flow: 'select', confirmed: null, destination: null, chip: false, studio: true });
  assert.ok(s.state.length > 0, 'the refusal is not shown');
  await thumbFor(page, 2000); await frames(page, 3);
  assert.equal((await ui(page)).flow, 'select');
  await page.evaluate(() => { delete window.__app.mission.choose; });
  // A fresh hold: under 500 ms nothing; then Confirm, and Mission Ready once the mission has the destination.
  await showHand(page); await thumbFor(page, 400); await frames(page, 3);
  assert.equal((await ui(page)).flow, 'select');
  await thumbFor(page, 150); await frames(page, 4);
  s = await ui(page);
  assert.deepEqual({ flow: s.flow, confirmed: s.confirmed, destination: s.destination, studio: s.studio }, { flow: 'confirm', confirmed: 'kraken', destination: 'kraken', studio: true });
  // The 👍 that confirmed cannot launch.
  await thumbFor(page, 3000); await frames(page, 4);
  s = await ui(page);
  assert.deepEqual({ mode: s.mode, flow: s.flow }, { mode: 'baseView', flow: 'confirm' });
  assert.ok(s.state.length > 0, 'no release instruction on Mission Ready');
  // Mission Ready: no planet is a control: no hit targets, one disabled name, 👆 and ← → choose nothing.
  assert.deepEqual(s.targets, []);
  assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll('#destination-picker .picker-target')].filter((b) => !b.hidden).map((b) => [b.dataset.base, b.disabled])), [['kraken', true]]);
  const elsewhere = await page.evaluate(() => { const t = window.__app.picker.view.targets.find((x) => x.baseId === 'jezero'); return { x: t.x / innerWidth, y: t.y / innerHeight }; });
  await showHand(page); await feed(page, 1200, { pose: 'point', pointer: elsewhere });
  await page.keyboard.press('ArrowRight');
  await frames(page, 3);
  s = await ui(page);
  assert.deepEqual({ flow: s.flow, confirmed: s.confirmed, preview: s.preview, hover: s.hover }, { flow: 'confirm', confirmed: 'kraken', preview: 'kraken', hover: null });
  // Back to the selection keeps the confirmation; a held Enter confirms once and is never Launch.
  await page.locator('#destination-picker .picker-back').click();
  await frames(page, 4);
  s = await ui(page);
  assert.deepEqual({ flow: s.flow, confirmed: s.confirmed, studio: s.studio }, { flow: 'select', confirmed: 'kraken', studio: true });
  await page.locator('#destination-picker .picker-confirm').focus();
  for (let i = 0; i < 14; i++) { await page.keyboard.down('Enter'); await frames(page, 2); }
  s = await ui(page);
  await page.keyboard.up('Enter');
  assert.deepEqual({ flow: s.flow, mode: s.mode }, { flow: 'confirm', mode: 'baseView' });
  // A fresh hold launches: the studio ends, the accepted destination stays.
  await showHand(page); await thumbFor(page, 600);
  await page.waitForFunction(() => ['launch', 'travel'].includes(window.__app.modes.mode));
  await frames(page, 6);
  s = await ui(page);
  assert.deepEqual({ studio: s.studio, cls: s.studioClass, orbsIn: s.orbsIn, destination: s.destination }, { studio: false, cls: false, orbsIn: 'system', destination: 'kraken' });
  assert.deepEqual(errors, []);
  await context.close();
});

test('studio: repeated open and close do not add studio objects, DOM, canvases, contexts or listeners', async () => {
  const { context, page, errors } = await open(`/?base=cape&${STUDIO}`);
  const cycle = async (id) => {
    await page.locator('#picker-open').click(); await shown(page);
    await page.locator(target(id)).click(); await frames(page, 4);
    await page.locator('#destination-picker .picker-back').click(); await entryShown(page); await frames(page, 4);
  };
  await entryShown(page);
  // One round first: every orb, label and material the picker makes exists after it.
  for (const id of ['jezero', 'kraken', 'tranquility', 'conamara']) await cycle(id);
  const first = await resources(page);
  for (let i = 0; i < 12; i++) await cycle(['jezero', 'kraken', 'tranquility', 'conamara'][i % 4]);
  assert.deepEqual(await resources(page), first);
  assert.deepEqual(await page.evaluate(() => { const s = window.__app.studio; return { active: s.active, balanced: s.stats.entered === s.stats.exited, entered: s.stats.entered }; }), { active: false, balanced: true, entered: 16 });
  assert.deepEqual(errors, []);
  await context.close();
});

test('studio: without the studio flag, and in Guided, it never activates', async () => {
  { // picker3d alone: the picker as it was
    const { context, page, errors } = await open('/?base=cape&flags=picker3d');
    await entryShown(page); await page.locator('#picker-open').click(); await shown(page); await frames(page, 10);
    assert.deepEqual(await page.evaluate(() => ({ studio: typeof window.__app.studio, cls: document.body.classList.contains('studio-view'), inSystem: window.__app.picker.view.object3d.parent === window.__app.system.scene,
      title: document.querySelector('.picker-studio-title').hidden, layout: document.querySelector('#destination-picker').dataset.studio ?? null })), { studio: 'undefined', cls: false, inSystem: true, title: true, layout: null });
    await page.locator(target('jezero')).click();
    await page.locator('#destination-picker .picker-confirm').click();
    await page.waitForFunction(() => window.__app.flow.screen === 'confirm');
    await frames(page, 10);
    assert.deepEqual(await page.evaluate(() => window.__app.picker.view.currentTargets.map((t) => t.baseId)), ['jezero']);
    assert.deepEqual(errors, []);
    await context.close();
  }
  { // the studio flag without picker3d: nothing
    const { context, page, errors } = await open('/?base=cape&flags=studio');
    await page.waitForTimeout(1000);
    assert.deepEqual(await page.evaluate(() => ({ picker: document.querySelector('#destination-picker'), studio: typeof window.__app.studio })), { picker: null, studio: 'undefined' });
    assert.deepEqual(errors, []);
    await context.close();
  }
  { // Guided's destination step with both flags: Guided's own card, the solar-system scene
    const { context, page, errors } = await open(`/?base=cape&flags=astrolife,guided,picker3d,studio`);
    for (let i = 0; i < 2; i++) { await page.evaluate(() => window.__app.guided.requestConfirm()); await page.waitForTimeout(200); }
    await page.waitForFunction(() => window.__app.guided.session.stage === 'destination');
    await shown(page); await frames(page, 20);
    assert.deepEqual(await page.evaluate(() => { const a = window.__app; return { active: a.studio.active, entered: a.studio.stats.entered, drawn: a.studio.stats.frames, cls: document.body.classList.contains('studio-view'),
      inSystem: a.picker.view.object3d.parent === a.system.scene, title: document.querySelector('.picker-studio-title').hidden, flow: a.flow.screen }; }),
      { active: false, entered: 0, drawn: 0, cls: false, inSystem: true, title: true, flow: 'closed' });
    assert.deepEqual(errors, []);
    await context.close();
  }
});

/** The studio's geometry on the page, and what is wrong with it. */
const look = (page) => page.evaluate(() => {
  const a = window.__app, vw = innerWidth, vh = innerHeight, issues = [];
  const R = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
  const key = (o) => [o.l, o.t, o.r, o.b].map((x) => Math.round(x * 10) / 10).join(',');
  const hit = (p, q) => p.l < q.r - 0.5 && q.l < p.r - 0.5 && p.t < q.b - 0.5 && q.t < p.b - 0.5;
  const inView = (p) => p.l >= -0.5 && p.t >= -0.5 && p.r <= vw + 0.5 && p.b <= vh + 0.5;
  const vis = (e) => !!e && !e.hidden && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const card = document.querySelector('#destination-picker .picker-card'), cr = R(card), title = document.querySelector('.picker-studio-title');
  const hud = [...document.querySelectorAll('header.hud, footer.hud > *, #mission-hud, #base-panel, #timebar, #info')].filter(vis).map(R).filter((r) => r.r > r.l && r.b > r.t);
  const slots = a.picker.view.targets, labels = [...document.querySelectorAll('#destination-picker .picker-target')].filter(vis).map((e) => ({ id: e.dataset.base, ...R(e) }));
  // each planet as drawn at its largest: selected (× 1.12) with its ring (1.14 r)
  const balls = slots.map((t) => ({ id: t.baseId, x: t.x, y: t.y, rad: t.r, l: t.x - t.r * 1.28, t: t.y - t.r * 1.28, r: t.x + t.r * 1.28, b: t.y + t.r * 1.28 }));
  for (const b of balls) { if (!inView(b)) issues.push(`planet ${b.id} leaves the viewport`); if (hit(b, cr)) issues.push(`planet ${b.id} overlaps the console`); if (hud.some((h) => hit(b, h))) issues.push(`planet ${b.id} overlaps the HUD`); }
  for (let i = 0; i < balls.length; i++) for (let j = i + 1; j < balls.length; j++) if (Math.hypot(balls[i].x - balls[j].x, balls[i].y - balls[j].y) < 88) issues.push(`planets ${balls[i].id}/${balls[j].id} under 88 px apart`);
  for (const l of labels) {
    if (!inView(l)) issues.push(`label ${l.id} off-screen`);
    if (l.b - l.t < 43.5) issues.push(`label ${l.id} under 44 px`);
    if (hit(l, cr)) issues.push(`label ${l.id} overlaps the console`);
    if (hud.some((h) => hit(l, h))) issues.push(`label ${l.id} overlaps the HUD`);
    for (const b of balls) if (b.id !== l.id && hit(l, { l: b.x - b.rad, t: b.y - b.rad, r: b.x + b.rad, b: b.y + b.rad })) issues.push(`label ${l.id} overlaps planet ${b.id}`);
  }
  for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) if (hit(labels[i], labels[j])) issues.push(`labels ${labels[i].id}/${labels[j].id} overlap`);
  if (!inView(cr)) issues.push('console off-screen');
  if (hud.some((h) => hit(cr, h))) issues.push('console overlaps the HUD');
  if (card.scrollHeight > card.clientHeight + 1) issues.push(`console scrolls (${card.scrollHeight} > ${card.clientHeight})`);
  if (!vis(title)) issues.push('title not visible');
  else { const tr = R(title); if (!inView(tr)) issues.push('title off-screen'); if (hud.some((h) => hit(tr, h))) issues.push('title overlaps the HUD'); if (title.scrollWidth > title.clientWidth + 1) issues.push('title clipped'); }
  const back = card.querySelector('.picker-back'), action = card.querySelector('.picker-confirm');
  for (const [k, e] of [['Back', back], ['the action', action]]) {
    if (!vis(e)) { issues.push(`${k} not visible`); continue; }
    const r = R(e);
    if (!inView(r) || r.t < cr.t - 0.5 || r.b > cr.b + 0.5) issues.push(`${k} outside the console`);
    if (r.b - r.t < 43.5) issues.push(`${k} under 44 px`);
    const top = document.elementFromPoint((r.l + r.r) / 2, (r.t + r.b) / 2);
    if (!(top === e || e.contains(top))) issues.push(`${k} covered`);
  }
  if (document.documentElement.scrollWidth > vw) issues.push('horizontal page scroll');
  return { issues, arrangement: document.querySelector('#destination-picker').dataset.studio, title: title.textContent,
    slots: slots.map((t) => [t.baseId, Math.round(t.x * 10) / 10, Math.round(t.y * 10) / 10, Math.round(t.r * 10) / 10].join(':')).join(' '), card: key(cr), action: key(R(action)), back: key(R(back)) };
});
const TITLES = { en: ['Choose a destination', 'Ready for departure'], ja: ['行き先を選ぶ', '出発準備'], my: ['သွားမည့်နေရာ ရွေးရန်', 'ထွက်ခွာရန် အသင့်'] };
for (const [width, height, arrangement] of [[1280, 800, 'arc'], [780, 590, 'arc'], [390, 844, 'arc'], [844, 390, 'row']]) {
  test(`studio layout ${width}×${height} (EN / JA / MY): ${arrangement}; whole, clear of the HUD, and still within each screen`, async () => {
    for (const lang of ['en', 'ja', 'my']) {
      const { context, page, errors } = await open(`/?base=cape&${STUDIO}`, { width, height, lang });
      await openStudio(page);
      // The card's measured height settles once after opening (as outside the studio): wait for two equal looks.
      await page.waitForFunction(() => { const c = document.querySelector('#destination-picker .picker-card'), k = c.dataset.place; const same = window.__place === k; window.__place = k; return same; }, null, { polling: 400 });
      const problems = [];
      const note = (step, s, home, keys = []) => { for (const i of s.issues) problems.push(`${lang} ${step}: ${i}`); for (const k of keys) if (s[k] !== home[k]) problems.push(`${lang} ${step}: ${k} moved (${home[k]} → ${s[k]})`); };
      const within = ['slots', 'card', 'action', 'back'];
      const home = await look(page);
      note('unselected', home);
      assert.equal(home.arrangement, arrangement, lang);
      assert.equal(home.title, TITLES[lang][0]);
      await page.locator(target('jezero')).click(); await page.waitForTimeout(400);
      note('selected', await look(page), home, within);
      await showHand(page); await thumbFor(page, 250); await frames(page, 4);
      note('charging', await look(page), home, within);
      await page.locator(target('kraken')).click(); await thumbFor(page, 600); await frames(page, 4);
      note('release owed', await look(page), home, within);
      await page.evaluate(() => window.__app.trackingDeps.stopped()); await frames(page, 3);
      note('camera stopped', await look(page), home, within);
      await showHand(page); await thumbFor(page, 600);
      await page.waitForFunction(() => window.__app.flow.screen === 'confirm');
      await page.waitForTimeout(400);
      await page.waitForFunction(() => { const c = document.querySelector('#destination-picker .picker-card'), k = c.dataset.place; const same = window.__place3 === k; window.__place3 = k; return same; }, null, { polling: 400 });
      const ready = await look(page);
      note('Mission Ready', ready, home, ['slots']); // the planets keep their slots across the two screens
      assert.equal(ready.title, TITLES[lang][1]);
      await thumbFor(page, 800); await frames(page, 4);
      note('Mission Ready, release owed', await look(page), ready, within);
      await showHand(page); await thumbFor(page, 250); await frames(page, 4);
      note('Mission Ready, charging', await look(page), ready, within);
      assert.deepEqual(problems, []);
      assert.deepEqual(errors, []);
      await context.close();
    }
  });
}

test('planetarium previews Mars and inspects Jezero over the live scene without committing a trip', async () => {
  const { context, page, errors } = await open('/?flags=planetarium&lang=my', { width: 1280, height: 800 });
  try {
    await shown(page);
    await loaded(page);
    assert.equal(await page.locator('body').evaluate((b) => b.classList.contains('planetarium')), true);
    assert.equal((await ui(page)).orbsIn, 'system');
    assert.equal((await ui(page)).base, 'cape');
    assert.equal(await page.evaluate(() => window.__cameraRequests), 0, 'camera is opt-in');
    await steady(page, '#hand-control');
    // Each intent the click leads to, with the status it met (restartTracking is refused while loading or tracking).
    await page.evaluate(() => {
      window.__intents = [];
      window.__app.bus.on((i) => window.__intents.push(`${i.type} status=${document.querySelector('#status').dataset.kind}`));
    });
    await page.locator('#hand-control').click();
    await page.waitForFunction(() => window.__cameraRequests === 1 && document.querySelector('#status').dataset.kind === 'keyboard')
      .catch(async (error) => {
        // Which half did not happen, and whether the app could have asked for the camera at all. A new error: the test
        // runner prints a Playwright error's stack, which keeps the message it was made with.
        const state = await page.evaluate(() => {
          const button = document.querySelector('#hand-control'), r = button?.getBoundingClientRect();
          return { cameraRequests: window.__cameraRequests,
            status: document.querySelector('#status').dataset.kind, secure: isSecureContext,
            getUserMedia: typeof navigator.mediaDevices?.getUserMedia,
            overridden: navigator.mediaDevices?.getUserMedia === window.__getUserMedia,
            // Where the getUserMedia the app sees comes from, if not from the stand-in.
            stub: (() => {
              const describe = (o) => {
                const d = o && Object.getOwnPropertyDescriptor(o, 'getUserMedia');
                return d ? { stub: d.value === window.__getUserMedia, writable: d.writable, configurable: d.configurable,
                  accessor: Boolean(d.get) } : null;
              };
              return { sameObject: navigator.mediaDevices === window.__mediaDevices,
                own: describe(navigator.mediaDevices), proto: describe(window.MediaDevices?.prototype),
                source: String(navigator.mediaDevices?.getUserMedia).slice(0, 80) };
            })(),
            input: window.__input.slice(-10), intents: window.__intents,
            visibilityState: document.visibilityState, hasFocus: document.hasFocus(),
            handControl: button && { hidden: button.hidden, visibility: getComputedStyle(button).visibility,
              box: [r.x, r.y, r.width, r.height].map(Math.round),
              atCentre: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('#hand-control') === button } };
        });
        throw new Error(`${error.message}\n${JSON.stringify(state)}`, { cause: error });
      });
    const before = await pose(page, 'rig');
    const mars = await orb(page, 'jezero');
    await feed(page, 200, { pose: 'point', pointer: mars });
    assert.equal((await ui(page)).preview, null);
    assert.equal((await ui(page)).hover, 'jezero');
    await page.waitForFunction(() => Number(document.querySelector('.picker-target[data-base="jezero"]').style.getPropertyValue('--p')) > 0);
    await feed(page, 350, { pose: 'point', pointer: mars });
    await page.waitForFunction(() => window.__app.flow.preview === 'jezero');
    await page.locator('.picker-marker').waitFor();
    assert.equal(await page.locator(target('jezero')).getAttribute('aria-pressed'), 'true');
    assert.equal(samePose(before, await pose(page, 'rig')), false);
    assert.equal((await ui(page)).destination, null);
    await feed(page, 500, { pose: 'point', pointer: await orb(page, '@inspect') });
    await page.locator('.picker-marker').waitFor({ state: 'hidden' });
    assert.equal((await ui(page)).preview, 'jezero');
    assert.equal((await ui(page)).destination, null);
    await page.keyboard.press('Escape');
    await page.locator('.picker-marker').waitFor();

    const orbit = await pose(page, 'rig');
    const retained = await page.evaluate(() => {
      const a = window.__app;
      const rotate = { type: 'rotate', dx: .3, dy: .1 };
      if (a.trackingDeps.keep(rotate)) a.bus.emit(rotate);
      return a.trackingDeps.keep(rotate);
    });
    assert.equal(retained, true);
    await frames(page, 5);
    assert.equal(samePose(orbit, await pose(page, 'rig')), false);
    assert.equal((await ui(page)).preview, 'jezero');

    await feed(page, 250, { pose: 'point', pointer: await orb(page, 'kraken') });
    assert.equal((await ui(page)).hover, 'kraken');
    for (const viewport of [{ width: 320, height: 568 }, { width: 740, height: 370 }, { width: 360, height: 740 }]) {
      await page.setViewportSize(viewport);
      await frames(page, 8);
      const card = await page.locator('.picker-card').boundingBox();
      const dock = await page.locator('.picker-dock-surface').boundingBox();
      assert.ok(card && dock && card.height > 0 && dock.height > 0);
      for (const box of [card, dock]) {
        assert.ok(box.x >= 0 && box.x + box.width <= viewport.width && box.y >= 0 && box.y + box.height <= viewport.height);
      }
      assert.ok(card.y + card.height <= dock.y || dock.x + dock.width <= card.x);
      assert.equal((await ui(page)).targets.filter((id) => !id.startsWith('@')).length, 4);
      assert.equal((await ui(page)).hover, null, 'resizing clears a partial pointing dwell');
    }
    const mobileSheet = page.locator('.picker-sheet-toggle');
    assert.equal(await mobileSheet.getAttribute('aria-expanded'), 'false');
    assert.equal(await page.locator('.picker-facts').isVisible(), false);
    const handle = await page.locator('.picker-info-name').boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2 - 42);
    await page.mouse.up();
    await page.locator('.picker-sheet-toggle[aria-expanded="true"]').waitFor();
    assert.equal(await page.locator('.picker-facts').isVisible(), true);
    const box = await mobileSheet.boundingBox();
    const x = Math.round(box.x + box.width / 2), y = Math.round(box.y + box.height / 2);
    if (ENGINE === 'chromium') {
      const touch = await context.newCDPSession(page);
      await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + 55 }] });
      await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await touch.detach();
    } else {
      // Playwright drives touch drags through CDP, which only Chromium has. The same pointer handlers, with a mouse.
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y + 55);
      await page.mouse.up();
    }
    await page.locator('.picker-sheet-toggle[aria-expanded="false"]').waitFor();
    await mobileSheet.click();
    await page.locator('.picker-sheet-toggle[aria-expanded="true"]').waitFor();
    await mobileSheet.click();
    await page.locator('.picker-sheet-toggle[aria-expanded="false"]').waitFor();
    await page.locator('.picker-inspect').focus();
    await page.keyboard.press('Enter');
    await page.locator('.picker-inspect').filter({ hasText: 'ဂြိုဟ်မြင်ကွင်းသို့ ပြန်ရန်' }).waitFor();
    await page.keyboard.press('Escape');
    await page.locator('.picker-inspect').filter({ hasText: 'နေရာကို အနီးကပ်ကြည့်ရန်' }).waitFor();
    assert.equal(await page.locator('.picker-confirm').isVisible(), false);
    await showHand(page);
    await thumbFor(page, 650);
    assert.equal((await ui(page)).destination, null, 'a thumb cannot confirm from the browsing sheet');
    await feed(page, 500, { pose: 'point', pointer: await orb(page, '@journey') });
    await page.locator('.picker-confirm').waitFor();
    assert.equal(await page.locator('.picker-inspect').isVisible(), false);
    await showHand(page);
    await thumbFor(page, 600);
    await page.waitForFunction(() => window.__app.flow.screen === 'confirm');
    assert.equal((await ui(page)).mode, 'baseView');
    assert.equal((await ui(page)).destination, 'jezero');
    assert.equal(await page.locator(target('kraken')).isEnabled(), true);
    await tapTarget(page, 'kraken', 'Mars');
    assert.equal((await ui(page)).destination, 'jezero');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('planetarium requires a visible thumb release after confirmation, even if tracking is lost', async () => {
  const { context, page, errors } = await open('/?flags=planetarium');
  try {
    await shown(page);
    await tapTarget(page, 'jezero', 'thumb release');
    await page.locator('.picker-plan').click();
    await showHand(page);
    await thumbFor(page, 600);
    await page.waitForFunction(() => window.__app.flow.screen === 'confirm');
    await noHand(page, 500);
    await page.evaluate(() => window.__app.trackingDeps.stopped());
    await thumbFor(page, 700);
    assert.equal((await ui(page)).mode, 'baseView', 'reacquiring the same thumb must not start the launch');

    await page.locator('#menu').click();
    await showHand(page);
    await thumbFor(page, 650);
    assert.equal((await ui(page)).mode, 'baseView', 'settings owns the interaction while open');
    await page.keyboard.press('Escape');
    await thumbFor(page, 650);
    assert.equal((await ui(page)).mode, 'baseView', 'a hold started under settings does not transfer to Launch');

    // An observed release and a separate hold may launch.
    await showHand(page);
    await thumbFor(page, 600);
    assert.equal((await ui(page)).mode, 'launch');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('planetarium keeps confirmation and launch fully visible at 320 pixels', async () => {
  const { context, page, errors } = await open('/?flags=planetarium&lang=my', { width: 320, height: 568, lang: 'my' });
  try {
    await shown(page);
    await tapTarget(page, 'jezero', '320x568 my');
    await frames(page, 3);
    const checkFitsWithoutScroll = async (locator, label) => {
      const scrollTop = await page.locator('.picker-card').evaluate((el) => el.scrollTop);
      assert.equal(scrollTop, 0, `${label} should be visible without scrolling the card`);
      const button = await locator.boundingBox();
      const card = await page.locator('.picker-card').boundingBox();
      assert.ok(button && card && button.y >= card.y - 0.5 && button.y + button.height <= card.y + card.height + 0.5,
        `${label} should fit inside the visible card: ${JSON.stringify({ button, card })}`);
    };
    await checkFitsWithoutScroll(page.locator('.picker-inspect'), 'Inspect');
    await checkFitsWithoutScroll(page.locator('.picker-plan'), 'Plan');
    await page.locator('.picker-plan').click();
    const action = page.locator('.picker-confirm');
    await action.waitFor();
    await frames(page, 3);
    await checkFitsWithoutScroll(action, 'Confirm');
    await action.click();
    await page.waitForFunction(() => window.__app.flow.screen === 'confirm');
    await frames(page, 3);
    await checkFitsWithoutScroll(action, 'Launch');
    assert.equal((await ui(page)).mode, 'baseView');
    assert.equal((await ui(page)).destination, 'jezero');
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

// The confirm route may shrink and scroll in its slot; placeCard counts its hidden part, so the card grows upward and both
// base names are readable without scrolling the route. At 380 px and below Back moves beside Launch and the route drops
// the planet names, so even 320x568 (Burmese, hand control off: the least room) shows the whole route.
test('planetarium shows the whole From / To route above Launch on narrow phones (EN / JA / MY)', async () => {
  for (const [width, height] of [[320, 568], [360, 640]]) {
    for (const [lang, hand] of [['en', false], ['ja', false], ['my', false], ['my', true]]) {
      const { context, page, errors } = await open(`/?flags=planetarium&base=tanegashima&lang=${lang}`, { width, height, lang });
      try {
        await shown(page);
        if (hand) await page.evaluate(() => { window.__app.state.status = { kind: 'tracking', delegate: 'GPU' }; });
        await tapTarget(page, 'jezero', `${width}x${height} ${lang}${hand ? ' hand control' : ''}`);
        await page.locator('.picker-plan').click();
        const action = page.locator('.picker-confirm');
        await action.waitFor();
        await action.click();
        await page.waitForFunction(() => window.__app.flow.screen === 'confirm');
        await frames(page, 6);
        const m = await page.evaluate(() => {
          const route = document.querySelector('#destination-picker .picker-route');
          const card = document.querySelector('#destination-picker .picker-card');
          const box = (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
          const r = route.getBoundingClientRect();
          const inner = { top: r.top + route.clientTop, bottom: r.top + route.clientTop + route.clientHeight };
          // A base name is inline text. Each of its lines is checked by its inline box: the glyphs' content area with half
          // the leading above and below, so line-height tall and centred on it (CSS 2.1 §10.8.1). Engines size Noto Sans
          // Myanmar's content area differently (20 px in Chromium, 28 px in WebKit at 320x568) but agree on that box,
          // which is what the route's height is made of.
          const lines = (e) => {
            const lineHeight = parseFloat(getComputedStyle(e).lineHeight);
            return [...e.getClientRects()].map((r) => {
              const h = Number.isFinite(lineHeight) ? lineHeight : r.height, middle = (r.top + r.bottom) / 2;
              return { top: middle - h / 2, bottom: middle + h / 2 };
            });
          };
          const bases = [...route.querySelectorAll('.picker-route-leg:not([hidden]) .picker-route-base')].map((e) => ({ text: e.textContent, ...box(e), lines: lines(e) }));
          return { inner, bases, routeTop: route.scrollTop, cardTop: card.scrollTop, scroll: route.scrollHeight, client: route.clientHeight,
            route: box(route), confirm: box(document.querySelector('#destination-picker .picker-confirm')), card: box(card),
            back: box(document.querySelector('#destination-picker .picker-back')),
            planets: [...route.querySelectorAll('.picker-route-leg:not([hidden]) .picker-route-planet')]
              .map((e) => ({ text: e.textContent, display: getComputedStyle(e).display })) };
        });
        const where = `${width}x${height} ${lang}${hand ? ' hand control' : ''}`;
        assert.ok(m.scroll <= m.client + 1, `${where}: the route must not be clipped: ${JSON.stringify(m)}`);
        assert.ok(m.planets.length === 2 && m.planets.every((p) => p.text.trim() && p.display !== 'none'),
          `${where}: planet names stay in the accessibility tree: ${JSON.stringify(m.planets)}`);
        assert.ok(m.back.w > 0 && m.back.y >= m.card.y - 0.5 && m.back.y + m.back.h <= m.card.y + m.card.h + 0.5,
          `${where}: Back stays visible in the card: ${JSON.stringify(m)}`);
        assert.equal(m.bases.length, 2, `${where}: both From and To legs are shown`);
        assert.equal(m.routeTop, 0, `${where}: the route must stay unscrolled`);
        for (const b of m.bases) {
          assert.ok(b.lines.length > 0 && b.lines.every((l) => l.top >= m.inner.top - 0.5 && l.bottom <= m.inner.bottom + 0.5),
            `${where}: base name "${b.text}" must be fully visible in the route: ${JSON.stringify(m)}`);
        }
        assert.equal(m.cardTop, 0, `${where}: the card must stay unscrolled`);
        assert.ok(m.route.y + m.route.h <= m.confirm.y + 0.5, `${where}: the route must end above Launch: ${JSON.stringify(m)}`);
        assert.ok(m.confirm.y >= m.card.y - 0.5 && m.confirm.y + m.confirm.h <= Math.min(m.card.y + m.card.h, height) + 0.5,
          `${where}: Launch must stay inside the card and viewport: ${JSON.stringify(m)}`);
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    }
  }
});

// Short landscape hid every card hint, and the dock's state line stays empty until a hold starts: with hand control the
// confirm screen showed no gesture instruction at all. The 👍 hold-to-launch hint now stays, beside Back,
// and every line of the route (Burmese included) stays readable.
test('planetarium shows the 👍 hold-to-launch hint and the whole route in 844x390 landscape with hand control (EN / JA / MY)', async () => {
  for (const lang of ['en', 'ja', 'my']) {
    for (const preview of [false, true]) {
      const { context, page, errors } = await open(`/?flags=planetarium&base=tanegashima&lang=${lang}`, { width: 844, height: 390, lang });
      try {
        await shown(page);
        // Hand control as the tracker reports it once it runs (src/app/tracking.ts); no camera is used.
        await page.evaluate(() => { window.__app.state.status = { kind: 'tracking', delegate: 'GPU' }; });
        await frames(page, 4);
        await tapTarget(page, 'jezero', `844x390 ${lang}${preview ? ' with preview' : ''}`);
        await page.locator('.picker-plan').click();
        await page.locator('.picker-confirm').waitFor();
        await showHand(page);
        await thumbFor(page, 600);
        await page.waitForFunction(() => window.__app.flow.screen === 'confirm');
        await showHand(page); // released: the steady instruction shows
        if (preview) await showPreview(page);
        else await frames(page, 12);
        const m = await page.evaluate(() => {
          const q = (s) => document.querySelector(`#destination-picker ${s}`);
          const box = (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
          const hint = q('.picker-hint'), card = q('.picker-card'), route = q('.picker-route');
          const hb = box(hint);
          const top = document.elementFromPoint(hb.x + hb.w / 2, hb.y + hb.h / 2);
          const splitPhrases = [...hint.querySelectorAll('.picker-phrase')].filter((p) => p.getClientRects().length > 1).map((p) => p.textContent);
          return { text: hint.textContent, splitPhrases, display: getComputedStyle(hint).display, hint: hb, confirm: box(q('.picker-confirm')),
            card: box(card), cardScroll: card.scrollTop, onTop: !!top && hint.contains(top),
            route: { scroll: route.scrollHeight, client: route.clientHeight, ...box(route) } };
        });
        const where = `${lang}${preview ? ' with preview' : ''}`;
        assert.match(m.text, /👍/, `${where}: the hint holds the hold-to-launch instruction`);
        assert.deepEqual(m.splitPhrases, [], `${where}: the hint wraps between phrases only, never inside one`);
        assert.notEqual(m.display, 'none', `${where}: the hint must be shown: ${JSON.stringify(m)}`);
        const apart = (a, b) => a.x + a.w <= b.x + 0.5 || b.x + b.w <= a.x + 0.5 || a.y + a.h <= b.y + 0.5 || b.y + b.h <= a.y + 0.5;
        assert.ok(m.hint.h > 0 && apart(m.hint, m.confirm) && apart(m.hint, m.route), `${where}: the hint overlaps neither Launch nor the route: ${JSON.stringify(m)}`);
        assert.ok(m.hint.y >= m.card.y - 0.5 && m.hint.y + m.hint.h <= Math.min(m.card.y + m.card.h, 390) + 0.5,
          `${where}: the hint fits in the card and viewport: ${JSON.stringify(m)}`);
        assert.equal(m.cardScroll, 0, `${where}: the card stays unscrolled`);
        assert.ok(m.onTop, `${where}: nothing covers the hint: ${JSON.stringify(m)}`);
        assert.ok(m.route.scroll <= m.route.client + 1, `${where}: making room for the hint must not clip the route: ${JSON.stringify(m)}`);
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    }
  }
});

// In a294b77 every dock CTA was `position: sticky; bottom: 0`, so once the card scrolled, CTAs below the scrollport pinned
// on top of each other; 3063bd5 keeps sticky for the confirm screen's Launch only. 844x390 never overflows, so these short
// landscapes (with the webcam preview's geometry) force it, and the overflow itself is asserted so the check is never vacuous.
// Verified to fail on a294b77 and pass on 12e94ed (desktop Chromium, 2026-12-06).
test('planetarium keeps dock CTAs apart while the short-landscape card overflows', async () => {
  const measure = (page) => page.evaluate(() => {
    const card = document.querySelector('#destination-picker .picker-card');
    const box = (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
    const ctas = {};
    for (const name of ['inspect', 'plan', 'confirm']) {
      const e = card.querySelector(`.picker-${name}`);
      if (e && !e.hidden && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden') ctas[name] = box(e);
    }
    return { scrollHeight: card.scrollHeight, clientHeight: card.clientHeight, ctas };
  });
  const overlaps = (a, b) => a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5;
  const check = async (page, label, expected) => {
    const m = await measure(page);
    const problems = [];
    if (!(m.scrollHeight > m.clientHeight)) problems.push(`no overflow (${m.scrollHeight} <= ${m.clientHeight}): the check would be vacuous`);
    for (const name of expected) if (!m.ctas[name]) problems.push(`${name} not visible`);
    const names = Object.keys(m.ctas);
    for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
      if (overlaps(m.ctas[names[i]], m.ctas[names[j]])) problems.push(`${names[i]} overlaps ${names[j]}: ${JSON.stringify(m.ctas)}`);
    }
    return problems.map((p) => `${label}: ${p}`);
  };
  // Phone sizes hold their planning card now (the test below), so the overflow comes from a shorter view: Burmese at
  // 600x280 overflows on both screens by 20px or more with Windows and Ubuntu fonts alike (at 310 Ubuntu's shorter
  // Burmese header lets the planning card fit).
  for (const [width, height, lang] of [[600, 280, 'my']]) {
    const { context, page, errors } = await open(`/?flags=planetarium&base=tanegashima&lang=${lang}`, { width, height, lang });
    try {
      await shown(page);
      const where = `${width}x${height} ${lang}`;
      await tapTarget(page, 'jezero', where);
      await showPreview(page);
      const problems = await check(page, `${where} select`, ['inspect', 'plan']);
      // A DOM click: with the bug, another CTA may sit on top of Plan and a pointer click would wait for it.
      await page.locator('#destination-picker .picker-plan').evaluate((el) => el.click());
      await page.locator('#destination-picker .picker-confirm').waitFor();
      await frames(page, 12);
      problems.push(...await check(page, `${where} planning`, ['plan', 'confirm']));
      assert.deepEqual(problems, []);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  }
});

test('planetarium gives a short landscape phone the whole side card, with or without the camera preview', async () => {
  // Below 680px wide the dock used to stack as on a portrait phone, which left a short landscape view a sliver of a
  // card under the orbs with every CTA out of it. Here each screen's card shows its CTAs and route unscrolled, clear
  // of the orbs, the header and the camera preview.
  const measure = (page) => page.evaluate(() => {
    const box = (e) => { if (!e || e.hidden || !e.getClientRects().length || getComputedStyle(e).visibility === 'hidden') return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; };
    const q = (s) => document.querySelector(`#destination-picker ${s}`);
    const card = q('.picker-card'), route = q('.picker-route');
    return {
      card: box(card), slim: !!card.dataset.slim, scrollTop: card.scrollTop, hidden: card.scrollHeight - card.clientHeight,
      ctas: Object.fromEntries(['inspect', 'plan', 'confirm'].map((n) => [n, box(q(`.picker-${n}`))]).filter(([, b]) => b)),
      route: box(route) ? { scrollHeight: route.scrollHeight, clientHeight: route.clientHeight } : null,
      // For a failure message: what bounded the card (footer items, as the dock layout counts them).
      footer: [...document.querySelectorAll('footer.hud > * > *')].map(box).filter(Boolean).map((b) => [b.x, b.y, b.x + b.width, b.y + b.height].map(Math.round)),
      others: { dock: box(q('.picker-dock-surface')), header: box(document.querySelector('header.hud')), preview: box(document.querySelector('#preview')), timebar: box(document.querySelector('#timebar')) },
    };
  });
  const overlaps = (a, b) => a.x < b.x + b.width - 1 && b.x < a.x + a.width - 1 && a.y < b.y + b.height - 1 && b.y < a.y + a.height - 1;
  const check = (m, label, expected, rowScrolls = false) => {
    const problems = [];
    if (m.scrollTop !== 0) problems.push(`card scrolled to ${m.scrollTop}`);
    // Under its edge, at most the card's bottom padding and a few pixels of screen 2's last row (Details, All
    // destinations: Burmese's taller header leaves 667x320 about 15px short of four 44px rows).
    // rowScrolls: Burmese at 568x320, whose screen 2 keeps Details and All destinations below the fold.
    const round = (b) => b && [b.x, b.y, b.x + b.width, b.y + b.height].map(Math.round);
    if (m.hidden > 16 && !rowScrolls) problems.push(`card hides ${m.hidden}px`);
    for (const name of expected) {
      const b = m.ctas[name];
      if (!b) problems.push(`${name} not shown`);
      else if (b.y < m.card.y - 0.5 || b.y + b.height > m.card.y + m.card.height + 0.5) problems.push(`${name} outside the card: ${JSON.stringify({ cta: b, card: m.card })}`);
    }
    // The route's last few pixels are its padding: a Burmese route may give those up, never a line.
    if (m.route && m.route.scrollHeight - m.route.clientHeight > 10) problems.push(`route clipped: ${JSON.stringify(m.route)}`);
    for (const [name, b] of Object.entries(m.others)) if (b && overlaps(m.card, b)) problems.push(`card overlaps ${name}: ${JSON.stringify({ card: m.card, [name]: b })}`);
    if (m.others.timebar && m.others.dock && overlaps(m.others.timebar, m.others.dock)) problems.push('time pill overlaps the dock');
    // What bounded the card, for a failure on another platform's fonts (CI): one line per failing screen.
    if (problems.length) problems.push(`layout ${JSON.stringify({ card: round(m.card), header: round(m.others.header), preview: round(m.others.preview), dock: round(m.others.dock), footer: m.footer, slim: m.slim })}`);
    return problems.map((p) => `${label}: ${p}`);
  };
  const cases = [[667, 320, 'en', false], [667, 320, 'en', true], [667, 320, 'ja', true], [667, 320, 'my', false], [667, 320, 'my', true], [640, 360, 'my', true],
    [568, 320, 'en', true], [568, 320, 'ja', false], [568, 320, 'my', true, true],
    // Short Burmese cards with and without a preview, including browser chrome on a 640px phone.
    [560, 320, 'my', true, true], [600, 320, 'my', false, true], [640, 304, 'my', true, true],
    // Wider than 700px the preview used to stay at the bottom, under the card, and cut a Burmese route short.
    [720, 360, 'my', true], [740, 340, 'my', true], [812, 375, 'my', true]];
  for (const [width, height, lang, preview, rowScrolls] of cases) {
    const { context, page, errors } = await open(`/?flags=planetarium&base=tanegashima&lang=${lang}`, { width, height, lang });
    try {
      await shown(page);
      const where = `${width}x${height} ${lang}${preview ? ' with preview' : ''}`;
      // tapTarget waits out the header's loading row first: it takes the card's height while it lasts (a Burmese card
      // at 740x340 then hides 30px).
      await tapTarget(page, 'jezero', where);
      if (preview) await showPreview(page);
      else await frames(page, 12);
      const problems = check(await measure(page), `${where} select`, ['inspect', 'plan'], rowScrolls);
      await page.locator('#destination-picker .picker-plan').evaluate((el) => el.click());
      await page.locator('#destination-picker .picker-confirm').waitFor();
      await frames(page, 12);
      problems.push(...check(await measure(page), `${where} planning`, ['plan', 'confirm'], rowScrolls));
      await page.locator('#destination-picker .picker-confirm').evaluate((el) => el.click());
      await page.waitForFunction(() => window.__app.flow.screen === 'confirm');
      await frames(page, 12);
      problems.push(...check(await measure(page), `${where} confirm`, ['confirm']));
      assert.deepEqual(problems, []);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  }
});

test('planetarium keeps Plan and Launch visible without scrolling in 844x390 landscape (EN / JA / MY)', async () => {
  for (const lang of ['en', 'ja', 'my']) {
    const { context, page, errors } = await open(`/?flags=planetarium&base=tanegashima&lang=${lang}`, { width: 844, height: 390, lang });
    try {
      await shown(page);
      await tapTarget(page, 'jezero', `844x390 ${lang}`);
      await frames(page, 4);

      const checkVisibleInCard = async (locator, label) => {
        const scrollTop = await page.locator('.picker-card').evaluate((el) => el.scrollTop);
        assert.equal(scrollTop, 0, `${lang} ${label}: card must stay unscrolled`);
        const button = await locator.boundingBox();
        const card = await page.locator('.picker-card').boundingBox();
        const dock = await page.locator('#destination-picker .picker-dock-surface').boundingBox();
        assert.ok(button && card && button.y >= card.y - 0.5 && button.y + button.height <= card.y + card.height + 0.5
          && button.y + button.height <= 390.5,
          `${lang} ${label} must fit inside the visible card and viewport: ${JSON.stringify({ button, card })}`);
        if (dock) {
          const overlapsDock = card.x < dock.x + dock.width - 1 && dock.x < card.x + card.width - 1
            && card.y < dock.y + dock.height - 1 && dock.y < card.y + card.height - 1;
          assert.equal(overlapsDock, false, `${lang} ${label}: card must not overlap dock: ${JSON.stringify({ card, dock })}`);
        }
      };

      const inspect = page.locator('.picker-inspect');
      const plan = page.locator('.picker-plan');
      await checkVisibleInCard(inspect, 'Inspect');
      await checkVisibleInCard(plan, 'Plan');
      const inspectBox = await inspect.boundingBox();
      const planBox = await plan.boundingBox();
      assert.ok(inspectBox && planBox && inspectBox.y + inspectBox.height <= planBox.y + 0.5,
        `${lang} Inspect and Plan must not overlap: ${JSON.stringify({ inspectBox, planBox })}`);
      await plan.click();
      const action = page.locator('.picker-confirm');
      await action.waitFor();
      await frames(page, 4);
      await checkVisibleInCard(action, 'Confirm');
      await action.click();
      await page.waitForFunction(() => window.__app.flow.screen === 'confirm');
      await frames(page, 4);
      await checkVisibleInCard(action, 'Launch');

      // Show webcam preview geometry: card must clear #preview and keep Launch visible without scrolling.
      const preview = page.locator('#preview');
      await showPreview(page);
      const cardBox = await page.locator('.picker-card').boundingBox();
      const previewBox = await preview.boundingBox();
      // The preview takes the top-right corner while the dock is open (destinationPicker.css): clear of it, by 8px.
      const clear = cardBox && previewBox && (cardBox.y + cardBox.height <= previewBox.y - 8 || previewBox.y + previewBox.height <= cardBox.y - 8
        || cardBox.x + cardBox.width <= previewBox.x - 8 || previewBox.x + previewBox.width <= cardBox.x - 8);
      assert.ok(clear, `${lang} Launch with preview: card must clear #preview: ${JSON.stringify({ cardBox, previewBox })}`);
      await checkVisibleInCard(action, 'Launch (with preview)');

      await action.click();
      await page.waitForFunction(() => window.__app.modes.mode === 'launch');
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  }
});

test('Jezero Planetarium offers a base return and clears the webcam preview', async () => {
  const { context, page, errors } = await open('/?flags=planetarium&base=jezero&lang=en', { height: 720 });
  try {
    await shown(page);
    assert.equal(await page.locator('#tanegashima-views').isVisible(), false);
    assert.equal(await page.locator(target('cape')).isVisible(), true);
    assert.equal(await page.locator(target('jezero')).count(), 0);
    assert.match(await page.locator('#destination-picker .picker-back').textContent(), /Back to base/);

    const preview = page.locator('#preview');
    // Show the production preview geometry without opening a webcam.
    await showPreview(page);
    const cardBox = await page.locator('#destination-picker .picker-card').boundingBox();
    const previewBox = await preview.boundingBox();
    assert.ok(cardBox && previewBox && cardBox.y + cardBox.height <= previewBox.y - 8,
      `The Planetarium card must clear the webcam preview: ${JSON.stringify({ cardBox, previewBox })}`);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

test('Tanegashima switcher restores base controls and opens the existing 3D launch preview', async () => {
  const { context, page, errors } = await open('/?flags=planetarium&base=tanegashima&lang=ja', { lang: 'ja' });
  try {
    await shown(page);
    const nav = page.locator('#tanegashima-views');
    const worlds = nav.getByRole('button', { name: '惑星・衛星' });
    const port = nav.getByRole('button', { name: '種子島宇宙港' });
    assert.equal(await worlds.getAttribute('aria-pressed'), 'true');
    await tapTarget(page, 'jezero', 'Tanegashima switcher');
    await port.click();
    await page.locator('#base-panel').waitFor();
    assert.equal(await port.getAttribute('aria-pressed'), 'true');
    assert.equal((await ui(page)).base, 'cape');
    assert.equal((await ui(page)).destination, null);
    await page.setViewportSize({ width: 360, height: 740 });
    const entry = page.getByRole('button', { name: '打ち上げプレビュー · 3D' });
    await entry.click();
    const dialog = page.locator('#spaceport-view[open]');
    await dialog.waitFor();
    assert.equal(await dialog.getByRole('slider').isVisible(), true);
    await dialog.getByRole('button', { name: /打ち上げを再生/ }).waitFor();
    await page.locator('#spaceport-play:enabled').waitFor();
    await dialog.getByRole('button', { name: 'ミッションに戻る' }).click();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await port.getAttribute('aria-pressed'), 'true');
    await worlds.click();
    await shown(page);
    assert.equal(await worlds.getAttribute('aria-pressed'), 'true');
    assert.equal((await ui(page)).preview, 'jezero');
    assert.equal((await ui(page)).destination, null);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
});

if (only && selectedCases === 0) {
  throw new Error(`STUDIO_ONLY matched no tests (${only})`);
}
