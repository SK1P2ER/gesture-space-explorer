// The camera and a really hidden tab. Raw DevTools protocol, without Playwright: Playwright's focus emulation keeps every page
// "visible", so a backgrounded page there proves nothing. Each hide asserts a trusted visibilitychange and document.hidden, and
// fails the case if the tab never really went hidden.
//   npm run build; npm run test:camera-lifecycle          # the built app (vite preview)
//   CAMERA_LIFECYCLE_DEV=1 npm run test:camera-lifecycle  # the dev server; adds the Guided case, which needs the dev-only window.__app
//   CAMERA_LIFECYCLE_GPU=1 adds the cold GPU worker case on hosts with WebGL support. CPU fallback fails this case.
//   CAMERA_LIFECYCLE_ONLY=<regex>: only the matching cases. CAMERA_LIFECYCLE_ARTIFACTS=<folder>: screenshots of the changed controls,
//   and how the documents loaded for a case that failed or hit a failed load.
// EVIDENCE LABELS: every camera here is Chromium's FAKE camera (--use-fake-device-for-media-stream), and the Guided case's 👍 is an
// INJECTED observation, not a hand. A hidden tab in desktop Chromium is not an iPhone in the background: phones need checking by hand.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { warmUp } from './helpers/warmup.mjs';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright-core');
const root = fileURLToPath(new URL('../../', import.meta.url));
const only = process.env.CAMERA_LIFECYCLE_ONLY ? new RegExp(process.env.CAMERA_LIFECYCLE_ONLY) : null;
let selectedCases = 0;
const artifacts = process.env.CAMERA_LIFECYCLE_ARTIFACTS;
const dev = process.env.CAMERA_LIFECYCLE_DEV === '1';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const PORTRAIT_430 = { width: 430, height: 739, css: 'html { --sab: 34px !important; --sat: 47px !important; }' };
const PORTRAIT_320 = { width: 320, height: 568, css: 'html { --sab: 34px !important; --sat: 20px !important; }' };
let server, baseURL;

/** Runs in the page, before the app: every stream it gets, every stop, and which visibility events were real. */
function installWatch({ hold, css, quality }) {
  localStorage.setItem('gse.quality', quality);
  if (css) addEventListener('DOMContentLoaded', () => document.head.append(Object.assign(document.createElement('style'), { textContent: css })));
  const w = window.__camera = { calls: 0, streams: [], stops: 0, realHidden: 0, realVisible: 0, mocked: 0, hold, releases: [] };
  if (quality === 'auto') {
    w.detectors = 0;
    w.probes = 0;
    w.startedProbes = 0;
    w.detectorStarts = [];
    w.peakWorkers = 0;
    window.Worker = class extends Worker {
      constructor(url, options) {
        super(url, options);
        this.detector = options?.name === 'mobile-hand';
        this.probe = options?.name === 'hand-benchmark';
        if (this.detector) w.detectors++;
        if (this.probe) { w.probes++; w.startedProbes++; }
        w.peakWorkers = Math.max(w.peakWorkers, w.probes + w.detectors);
      }
      postMessage(data, ...rest) {
        if (this.detector && data?.cfg) {
          // Verify what the worker actually receives. Retain no images or landmarks.
          const session = { model: data.modelKind, delegate: data.delegate, hands: data.cfg.numHands, replies: 0 };
          w.detectorStarts.push(session);
          if (data.modelKind === 'lite') {
            w.failLite = () => this.dispatchEvent(new ErrorEvent('error', { message: 'injected Lite fault' }));
          }
          this.addEventListener('message', event => { if (event.data?.result) session.replies++; });
        }
        super.postMessage(data, ...rest);
      }
      terminate() {
        if (this.detector) w.detectors--;
        if (this.probe) w.probes--;
        super.terminate();
      }
    };
  }
  const acquire = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async (constraints) => {
    w.calls++;
    if (w.hold) await new Promise((resolve) => w.releases.push(resolve)); // the camera hasn't answered yet
    const stream = await acquire(constraints);
    w.streams.push(stream);
    return stream;
  };
  const stop = MediaStreamTrack.prototype.stop;
  MediaStreamTrack.prototype.stop = function () { w.stops++; return stop.call(this); };
  document.addEventListener('visibilitychange', (e) => {
    if (!e.isTrusted) w.mocked++;
    else if (document.hidden) w.realHidden++;
    else w.realVisible++;
  });
  addEventListener('pageshow', (e) => sessionStorage.setItem('__pageshow', String(e.persisted)));
  w.tracks = () => w.streams.flatMap((s) => s.getTracks());
  w.state = () => {
    const status = document.querySelector('#status');
    const control = document.querySelector('#hand-control');
    const preview = document.querySelector('#preview');
    const video = preview?.querySelector('video');
    return {
      visibility: document.visibilityState,
      calls: w.calls,
      streams: w.streams.length,
      live: w.tracks().filter((t) => t.readyState === 'live').length,
      ended: w.tracks().filter((t) => t.readyState === 'ended').length,
      stops: w.stops,
      realHidden: w.realHidden,
      status: status?.dataset.kind,
      statusText: status?.textContent,
      statusTitle: status?.title,
      control: control ? !control.hidden && getComputedStyle(control).display !== 'none' && getComputedStyle(control).visibility === 'visible' : false,
      preview: preview ? !preview.hidden : false,
      attached: video?.srcObject != null,
      current: video?.srcObject != null && video.srcObject === w.streams.at(-1),
      immersive: document.body.classList.contains('immersive'),
    };
  };
  /** Where a touch on this would land, and what it would really hit. */
  w.point = (sel) => {
    const el = document.querySelector(sel);
    if (!el || el.hidden || getComputedStyle(el).display === 'none' || getComputedStyle(el).visibility !== 'visible') return null;
    const r = el.getBoundingClientRect();
    const [x, y] = [(r.left + r.right) / 2, (r.top + r.bottom) / 2];
    const hit = document.elementFromPoint(x, y);
    return { x, y, ok: hit === el || el.contains(hit), by: hit ? hit.id || String(hit.className) || hit.tagName : 'nothing' };
  };
}

/** A browser of its own, driven directly. */
async function launch({ deny = false, disableBFCache = false } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'camera-lifecycle-'));
  // The hosted Ubuntu runner does not provide a usable sandbox for this direct Chromium launch.
  const sandboxArgs = process.platform === 'linux' && process.env.GITHUB_ACTIONS === 'true' ? ['--no-sandbox'] : [];
  const browser = spawn(chromium.executablePath(), ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--no-default-browser-check',
    '--use-fake-device-for-media-stream', deny ? '--use-fake-ui-for-media-stream=deny' : '--use-fake-ui-for-media-stream', '--window-size=1100,760',
    ...(disableBFCache ? ['--disable-back-forward-cache'] : []),
    ...sandboxArgs, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const url = await new Promise((resolve, reject) => {
    let text = '';
    browser.stderr.on('data', (d) => { text += d; const m = text.match(/ws:\/\/\S+/); if (m) resolve(m[0]); });
    setTimeout(() => reject(new Error(`no DevTools address: ${text.slice(0, 200)}`)), 30000).unref();
  });
  let ws;
  for (let attempt = 0; ; attempt++) {
    try {
      ws = await new Promise((resolve, reject) => {
        const socket = new WebSocket(url);
        socket.addEventListener('open', () => resolve(socket), { once: true });
        socket.addEventListener('error', () => reject(new Error('DevTools socket refused')), { once: true });
      });
      break;
    } catch (e) {
      if (attempt >= 20) throw e;
      await delay(250);
    }
  }
  let id = 0;
  const waiting = new Map();
  const errors = [];
  // Every document the app's tab was sent to and what came of it, so a page that never loads can say why.
  const started = Date.now();
  const documents = [];
  const seen = (entry) => documents.push({ at: Date.now() - started, ...entry });
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === 'Page.frameNavigated' && !m.params.frame.parentId) seen({ event: 'committed', url: m.params.frame.url, ...(m.params.frame.unreachableUrl ? { unreachable: m.params.frame.unreachableUrl } : {}) });
    if (m.method === 'Network.responseReceived' && m.params.type === 'Document') seen({ event: 'response', url: m.params.response.url, status: m.params.response.status });
    if (m.method === 'Network.loadingFailed' && m.params.type === 'Document') seen({ event: 'load failed', errorText: m.params.errorText, canceled: Boolean(m.params.canceled) });
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const i = ++id;
    waiting.set(i, (m) => (m.error ? reject(new Error(`${method}: ${JSON.stringify(m.error)}`)) : resolve(m.result)));
    ws.send(JSON.stringify({ id: i, method, params, sessionId }));
  });
  const open = async () => {
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    return { targetId, sessionId };
  };
  return {
    send, open, errors, documents, seen,
    async close() {
      await send('Browser.close').catch(() => {});
      ws.close();
      browser.kill();
      await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }).catch(() => {});
    },
  };
}

/** The app's tab, and a second one to put in front of it. */
async function openApp(b, path, { hold = false, phone = null, hiddenFromStart = false } = {}) {
  const tab = await b.open();
  const other = await b.open();
  const sid = tab.sessionId;
  await b.send('Page.enable', {}, sid);
  await b.send('Runtime.enable', {}, sid);
  await b.send('Network.enable', {}, sid);
  if (phone) {
    await b.send('Emulation.setDeviceMetricsOverride', { width: phone.width, height: phone.height, deviceScaleFactor: 2, mobile: true }, sid);
    await b.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 }, sid);
    await b.send('Emulation.setEmulatedMedia', { features: [{ name: 'hover', value: 'none' }, { name: 'pointer', value: 'coarse' }] }, sid);
    await b.send('Emulation.setUserAgentOverride', { userAgent: phone.userAgent ?? IPHONE }, sid);
  }
  await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${installWatch})(${JSON.stringify({ hold, css: phone?.css ?? '', quality: phone?.quality ?? 'low' })})` }, sid);
  const evaluate = async (fn, arg) => {
    const r = await b.send('Runtime.evaluate', { expression: `(${fn})(${JSON.stringify(arg ?? null)})`, returnByValue: true, awaitPromise: true }, sid);
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (fn, arg, what, timeout = 60000) => {
    const end = Date.now() + timeout;
    for (;;) {
      const value = await evaluate(fn, arg).catch(() => false);
      if (value) return value;
      if (Date.now() > end) throw new Error(`timed out waiting for ${what}: ${JSON.stringify(await evaluate(() => window.__camera?.state()).catch(() => null))} at ${JSON.stringify(await evaluate(() => [location.href, document.readyState]).catch((err) => err.message))}; documents: ${JSON.stringify(b.documents)}`);
      await delay(100);
    }
  };
  const activate = (target) => b.send('Target.activateTarget', { targetId: target.targetId });
  const app = {
    sid, evaluate, until, state: () => evaluate(() => window.__camera.state()),
    goto: async (url) => {
      // A server that never answers leaves Page.navigate open: without a limit the case would only hit its own timeout, with nothing recorded.
      const answered = new AbortController();
      const noAnswer = delay(60000, null, { ref: false, signal: answered.signal }).then(() => {
        b.seen({ event: 'no answer', url });
        throw new Error(`no answer navigating to ${url}; documents: ${JSON.stringify(b.documents)}`);
      });
      const { errorText } = await Promise.race([b.send('Page.navigate', { url: `${baseURL}${url}` }, sid), noAnswer]).finally(() => answered.abort());
      b.seen({ event: 'navigate', url, ...(errorText ? { errorText } : {}) });
    },
    tracking: () => until(() => document.querySelector('#status')?.dataset.kind === 'tracking', null, 'tracking', 120000),
    keyboard: () => until(() => document.querySelector('#status')?.dataset.kind === 'keyboard', null, 'keyboard mode'),
    /** Another tab in front. Fails if this one didn't really go hidden, with a trusted event. */
    async hide() {
      const before = await evaluate(() => window.__camera.realHidden);
      await activate(other);
      await until((n) => document.hidden && document.visibilityState === 'hidden' && window.__camera.realHidden > n, before, 'a really hidden tab', 10000);
    },
    async show() {
      await activate(tab);
      await until(() => !document.hidden && document.visibilityState === 'visible', null, 'a visible tab', 10000);
    },
    bare: { activateOther: () => activate(other), activateApp: () => activate(tab) },
    async click(sel) {
      const p = await evaluate((s) => window.__camera.point(s), sel);
      assert.ok(p, `${sel} isn't on screen`);
      assert.ok(p.ok, `a click on ${sel} hits ${p.by}`);
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
        await b.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1 }, sid);
      }
    },
    async touch(sel) {
      const p = await evaluate((s) => window.__camera.point(s), sel);
      assert.ok(p, `${sel} isn't on screen`);
      assert.ok(p.ok, `a touch on ${sel} hits ${p.by}`);
      await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y }] }, sid);
      await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }, sid);
    },
    /** A finger down at a spot, held, then up. */
    async press({ x, y }, holdMs) {
      await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }, sid);
      await delay(holdMs);
      await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }, sid);
    },
    /** `text` makes it a typed key, which is what activates a focused button. */
    async key(key, code, keyCode, text) {
      await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code, windowsVirtualKeyCode: keyCode, ...(text ? { text } : {}) }, sid);
      await b.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode }, sid);
    },
    /** Real Tab presses until the control has focus: it has to be reachable the way a keyboard user reaches it. */
    async tabTo(sel) {
      for (let i = 0; i < 40; i++) {
        await app.key('Tab', 'Tab', 9);
        if (await evaluate((s) => document.activeElement === document.querySelector(s), sel)) return i + 1;
      }
      assert.fail(`40 Tab presses never reached ${sel}; focus is on ${await evaluate(() => document.activeElement?.id || document.activeElement?.tagName)}`);
    },
    async cancelledPress({ x, y }, holdMs) {
      await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }, sid);
      await delay(holdMs);
      await b.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] }, sid);
    },
    /** What the changed controls look like (Chromium's fake camera: a test pattern, no real image). */
    async shot(name) {
      if (!artifacts) return;
      const { data } = await b.send('Page.captureScreenshot', { format: 'png' }, sid);
      await writeFile(join(artifacts, `${dev ? 'dev' : 'prod'}-${name}.png`), Buffer.from(data, 'base64'));
    },
  };
  if (hiddenFromStart) await app.bare.activateOther();
  else await activate(tab);
  await app.goto(path);
  return app;
}

const off = (s, where) => {
  assert.equal(s.live, 0, `${where}: live camera tracks`);
  assert.equal(s.attached, false, `${where}: the video still holds a stream`);
};
/** Off, with the way back on: nothing restarted, the status says so, the control and no empty preview. */
async function offAndOffered(app, calls, where, wakeHud = false) {
  await app.until(() => document.querySelector('#status')?.dataset.kind === 'keyboard' && !document.querySelector('#hand-control').hidden, null, `${where}: the restart control`);
  await delay(2500); // long enough for anything that would restart by itself
  // The 3 s phone idle timeout can expire during tab switching and
  // observation. Keep the full privacy check before waking the HUD.
  if (wakeHud) {
    const before = await app.state();
    off(before, where);
    assert.equal(before.calls, calls, where);
    assert.ok(before.control || before.immersive, where);
    await app.key('Shift', 'ShiftLeft', 16);
    await app.until(() => window.__camera.state().control, null, where + ': restart after HUD wake');
  }
  const s = await app.state();
  off(s, where);
  assert.equal(s.calls, calls, `${where}: the camera was asked for again`);
  assert.equal(s.status, 'keyboard', where);
  assert.match(s.statusText, /disconnected/i, where);
  assert.equal(s.control, true, `${where}: no restart control`);
  assert.equal(s.preview, false, `${where}: an empty camera preview is showing`);
}
async function restartedOnce(app, calls, where) {
  await app.tracking();
  const s = await app.state();
  assert.equal(s.calls, calls, `${where}: calls`);
  assert.equal(s.live, 1, `${where}: live camera tracks`);
  assert.equal(s.current, true, `${where}: the video shows the newest stream`);
  assert.equal(s.control, false, `${where}: the restart control should go`);
  assert.equal(s.preview, true, `${where}: the preview should be back`);
  const before = await app.evaluate(() => document.querySelector('#preview video').currentTime);
  await app.until((t) => document.querySelector('#preview video').currentTime > t, before, `${where}: camera frames`, 10000);
}
/** How the documents loaded, in the case's log and its artifacts, when the case failed or a load did. It changes no result. */
async function recordDocuments(t, b, name, failed) {
  if (!failed && !b.documents.some((d) => d.errorText || d.status >= 400)) return;
  t.diagnostic(`documents: ${JSON.stringify(b.documents)}`);
  if (artifacts) await writeFile(join(artifacts, `${dev ? 'dev' : 'prod'}-${name.replace(/[^\w-]+/g, '-').slice(0, 80)}-documents.json`), JSON.stringify(b.documents, null, 1));
}

/** One case, with a browser of its own. `skip` is a reason: the case is reported as skipped, never silently left out. */
function lifecycle(name, options, body) {
  if (only && !only.test(name)) return;
  selectedCases++;
  test(name, { timeout: 240000, skip: options.skip ?? false }, async (t) => {
    const b = await launch(options);
    let failed = true;
    try {
      await body(b);
      assert.deepEqual(b.errors, [], 'uncaught errors in the page');
      failed = false;
    } finally {
      await recordDocuments(t, b, name, failed);
      await b.close();
    }
  });
}

before(async () => {
  if (artifacts) await mkdir(artifacts, { recursive: true });
  const vite = await import('vite');
  if (dev) {
    server = await vite.createServer({ root, logLevel: 'error', server: { host: '127.0.0.1', port: 0 } });
    await server.listen();
    baseURL = server.resolvedUrls.local[0].replace(/\/$/, '');
    await warmUp(chromium, baseURL);
    return;
  }
  server = await vite.preview({ root, logLevel: 'error', preview: { host: '127.0.0.1', port: 0 } });
  baseURL = server.resolvedUrls.local[0].replace(/\/$/, '');
});
after(() => server?.close());

async function openAndroidWorker(b, delegate = 'cpu') {
  const phone = { width: 392, height: 728, quality: 'auto',
    userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/132.0.0.0 Mobile Safari/537.36' };
  const app = await openApp(b, `/?lang=en&ultra4k=live&handWorker=${delegate}&debug=performance`, { phone });
  await app.tracking();
  await app.until(() => Number(document.querySelector('#performance-dashboard')?.dataset.handCallbacks) >= 5,
    null, 'worker results');
  const workers = () => app.evaluate(() => window.__camera.detectors);
  assert.equal(await workers(), 1);
  const state = await app.state();
  assert.equal(state.live, 1);
  assert.equal(state.calls, 1);
  assert.ok(state.statusText.includes(`(${delegate.toUpperCase()})`), `Expected ${delegate} worker, got ${state.statusText}`);
  return { app, workers };
}

async function checkIdleWorkerStop(b, delegate) {
  const { app, workers } = await openAndroidWorker(b, delegate);
  const spot = await app.until(() => {
    const point = window.__camera.point('#camera-off');
    return document.body.classList.contains('immersive') && point?.ok && point;
  }, null, 'idle stop with worker tracking', 20000);
  await app.evaluate(() => {
    window.__camera.stopClicks = 0;
    document.querySelector('#camera-off').addEventListener('click', e => {
      if (e.isTrusted) window.__camera.stopClicks++;
    });
  });
  await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: spot.x, y: spot.y }] }, app.sid);
  const held = await app.evaluate(async ({ x, y }) => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return document.querySelector('#camera-off').contains(document.elementFromPoint(x, y));
  }, spot);
  await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }, app.sid);
  assert.equal(held, true, 'the target moved under the finger while tracking');
  await offByUser(app, 1, 'idle worker stop');
  assert.equal(await app.evaluate(() => window.__camera.stopClicks), 1);
  assert.equal((await app.state()).stops, 1);
  assert.equal(await workers(), 0);
  assert.equal(await app.evaluate(() => sessionStorage.getItem('gse.cameraOff')), '1');

  const origin = await app.evaluate(() => performance.timeOrigin);
  await b.send('Page.reload', {}, app.sid);
  await app.until(old => performance.timeOrigin !== old && document.querySelector('#status')?.dataset.kind === 'keyboard',
    origin, 'new document in keyboard mode');
  assert.equal(await app.evaluate(() => performance.getEntriesByType('navigation')[0].type), 'reload');
  await delay(500);
  const state = await app.state();
  off(state, 'reloaded worker tab');
  assert.equal(state.calls, 0, 'reload must not reacquire the camera');
  assert.equal(await workers(), 0);
}

lifecycle('Android live worker stops on one idle Camera OFF tap and stays off after reload', {},
  b => checkIdleWorkerStop(b, 'cpu'));
if (process.env.CAMERA_LIFECYCLE_GPU === '1') {
  lifecycle('Android live worker cold GPU stops on one idle Camera OFF tap and stays off after reload', {},
    b => checkIdleWorkerStop(b, 'gpu'));
}

lifecycle('Android adaptive worker starts one-hand Redmi on CPU without probes, including restart', {},
  b => checkAdaptiveWorker(b, 1));
lifecycle('Android adaptive worker starts two-hand Redmi on CPU without probes, including restart', {},
  b => checkAdaptiveWorker(b, 2));

lifecycle('Android Lite SIMD opt-in runs real worker and stops cleanly', {}, async b => {
  const phone = { width: 392, height: 728, quality: 'auto',
    userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/132.0.0.0 Mobile Safari/537.36' };
  const app = await openApp(b, '/?lang=en&ultra4k=live&handWorker=auto&handProfile=redmi&handCount=2&debug=performance&handModel=lite', { phone });
  await app.tracking();
  await app.until(() => window.__camera.detectorStarts[0]?.replies >= 3, null, 'Lite detector results');
  const start = await app.evaluate(() => ({
    sessions: window.__camera.detectorStarts,
    full: performance.getEntriesByType('resource').some(r => r.name.includes('hand_landmarker.v1.task')),
  }));
  assert.equal(start.sessions.length, 1);
  assert.equal(start.sessions[0].model, 'lite');
  assert.equal(start.sessions[0].delegate, 'CPU');
  assert.equal(start.full, false);
  await app.hide();
  off(await app.state(), 'Lite hidden');
  assert.equal(await app.evaluate(() => window.__camera.detectors), 0);
});

lifecycle('Android Lite SIMD runtime fault switches once to Full without reopening camera', {}, async b => {
  const phone = { width: 392, height: 728, quality: 'auto',
    userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/132.0.0.0 Mobile Safari/537.36' };
  const app = await openApp(b, '/?lang=en&ultra4k=live&handWorker=auto&handProfile=redmi&handCount=2&debug=performance&handModel=lite', { phone });
  await app.tracking();
  await app.until(() => window.__camera.detectorStarts[0]?.replies >= 3, null, 'Lite detector results');
  await app.evaluate(() => window.__camera.failLite());
  await app.until(() => window.__camera.detectorStarts[1]?.replies >= 3, null, 'Full detector results');
  const result = await app.evaluate(() => {
    const { detectorStarts, peakWorkers, calls } = window.__camera;
    return { models: detectorStarts.map(s => s.model), peakWorkers, calls };
  });
  assert.deepEqual(result, { models: ['lite', 'full'], peakWorkers: 1, calls: 1 });
  await app.hide();
  off(await app.state(), 'Full fallback hidden');
  assert.equal(await app.evaluate(() => window.__camera.detectors), 0);
});

async function checkAdaptiveWorker(b, hands) {
  const phone = { width: 392, height: 728, quality: 'auto',
    userAgent: 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/132.0.0.0 Mobile Safari/537.36' };
  const app = await openApp(b, `/?lang=en&ultra4k=live&handWorker=auto&handProfile=redmi&handCount=${hands}&debug=performance`, { phone });
  const snapshot = () => app.evaluate(() => {
    const { detectors, probes, startedProbes, peakWorkers, calls, detectorStarts } = window.__camera;
    const data = document.querySelector('#performance-dashboard').dataset;
    return { detectors, probes, startedProbes, peakWorkers, calls, detectorStarts, ...data };
  });
  const active = async (attempt) => {
    await app.tracking();
    const start = await snapshot();
    assert.equal(start.calls, attempt);
    assert.equal(start.startedProbes, 0);
    assert.equal(start.detectors, 1, 'tracking must use a live worker, not a main-thread fallback');
    assert.equal(start.detectorStarts.length, attempt);
    const session = start.detectorStarts.at(-1);
    assert.equal(session.delegate, 'CPU', 'synthetic camera has no hand pressure to trigger reselection');
    assert.equal(session.hands, hands);
    assert.equal(session.model, 'full');
    await app.until(n => window.__camera.detectorStarts[n - 1].replies >= 3 &&
      Number(document.querySelector('#performance-dashboard')?.dataset.workerSamples) >= 3,
      attempt, 'live adaptive worker');
    const result = await snapshot();
    assert.equal(result.probes, 0);
    assert.equal(result.startedProbes, 0);
    assert.equal(result.detectors, 1);
    assert.equal(result.peakWorkers, 1);
    assert.equal(result.workerHands, String(hands));
    assert.equal(result.benchmarkPolicy, 'cpu-first');
    assert.equal(result.benchmarkWinner, 'CPU');
    assert.equal(result.benchmarkCached, 'false');
    assert.equal(result.benchmarkCpuMs, '');
    assert.equal(result.benchmarkGpuMs, '');
    assert.ok((await app.state()).statusText.includes('(CPU)'));
  };
  await active(1);
  await app.hide();
  await app.show();
  await offAndOffered(app, 1, 'adaptive worker hidden', true);
  assert.equal((await snapshot()).detectors, 0);
  await app.click('#hand-control');
  await active(2);
  await app.hide();
  const stopped = await app.state();
  off(stopped, 'adaptive worker stopped');
  assert.equal(stopped.stops, 2);
  assert.equal((await snapshot()).detectors, 0);
}

lifecycle('Android live worker submits frames and releases the camera when hidden', {}, async b => {
  const { app, workers } = await openAndroidWorker(b);
  await app.hide();
  const hidden = await app.state();
  off(hidden, 'worker tab hidden');
  assert.equal(hidden.stops, 1);
  await app.show();
  await app.keyboard();
  assert.equal(await workers(), 0);
  assert.equal((await app.state()).calls, 1);
});

lifecycle('a really hidden tab holds no live camera track, detector frames or preview', {}, async (b) => {
  const app = await openApp(b, '/?lang=en');
  await app.tracking();
  const visible = await app.state();
  assert.equal(visible.visibility, 'visible');
  assert.equal(visible.live, 1, 'the camera should be on before the tab hides');
  await app.hide();
  const hidden = await app.state();
  assert.equal(hidden.visibility, 'hidden');
  assert.equal(hidden.realHidden, 1, 'a real, trusted visibilitychange');
  off(hidden, 'hidden');
  assert.equal(hidden.ended, 1);
  assert.equal(hidden.stops, 1, 'each track stopped once');
  assert.equal(hidden.calls, 1);
  assert.equal(hidden.preview, false, 'hidden: the preview is still showing');
  // Nothing comes back on later, however long it stays hidden.
  await delay(5000);
  off(await app.state(), 'hidden, 5 s later');
});

lifecycle('coming back restarts nothing, and offers a working control', {}, async (b) => {
  const app = await openApp(b, '/?lang=en');
  await app.tracking();
  await app.shot('desktop-1-tracking');
  await app.hide();
  await app.show();
  await offAndOffered(app, 1, 'back');
  await app.shot('desktop-2-back-camera-off');
  await app.click('#hand-control');
  await restartedOnce(app, 2, 'restarted');
  await app.shot('desktop-3-restarted');
});

lifecycle('hide, return and restart, three times over: one stream at a time', {}, async (b) => {
  const app = await openApp(b, '/?lang=en');
  await app.tracking();
  for (let round = 1; round <= 3; round++) {
    await app.hide();
    assert.equal((await app.state()).live, 0, `round ${round}, hidden`);
    await app.show();
    await app.keyboard();
    await app.until(() => !document.querySelector('#hand-control').hidden, null, 'the restart control');
    await app.click('#hand-control');
    await restartedOnce(app, round + 1, `round ${round}`);
  }
  const s = await app.state();
  assert.deepEqual([s.streams, s.live, s.ended, s.stops], [4, 1, 3, 3]);
});

lifecycle('a double press on the control asks for one camera', {}, async (b) => {
  const app = await openApp(b, '/?lang=en');
  await app.tracking();
  await app.hide();
  await app.show();
  await app.until(() => !document.querySelector('#hand-control').hidden, null, 'the restart control');
  await app.evaluate(() => { const c = document.querySelector('#hand-control'); c.click(); c.click(); });
  await restartedOnce(app, 2, 'double press');
});

lifecycle('a camera answering while the tab is hidden is released at once', {}, async (b) => {
  const app = await openApp(b, '/?lang=en', { hold: true });
  await app.until(() => window.__camera?.releases.length === 1, null, 'the camera request');
  await app.hide();
  assert.equal((await app.state()).streams, 0, 'nothing has answered yet');
  await app.evaluate(() => { window.__camera.hold = false; window.__camera.releases.forEach((r) => r()); });
  await app.until(() => window.__camera.streams.length === 1, null, 'the late stream');
  await app.until(() => window.__camera.tracks().every((t) => t.readyState === 'ended'), null, 'the late stream ending', 5000);
  off(await app.state(), 'hidden, after the late answer');
  await app.show();
  await offAndOffered(app, 1, 'back');
  await app.click('#hand-control');
  await restartedOnce(app, 2, 'restarted');
});

lifecycle('hidden, back, and only then the camera answers: still off', {}, async (b) => {
  const app = await openApp(b, '/?lang=en', { hold: true });
  await app.until(() => window.__camera?.releases.length === 1, null, 'the camera request');
  await app.hide();
  await app.show();
  await app.evaluate(() => { window.__camera.hold = false; window.__camera.releases.forEach((r) => r()); });
  await app.until(() => window.__camera.streams.length === 1, null, 'the late stream');
  await app.until(() => window.__camera.tracks().every((t) => t.readyState === 'ended'), null, 'the late stream ending', 5000);
  await offAndOffered(app, 1, 'back');
});

lifecycle('hide and show rapidly: off, no duplicates, and it still restarts', {}, async (b) => {
  const app = await openApp(b, '/?lang=en');
  await app.tracking();
  for (let i = 0; i < 6; i++) {
    await app.bare.activateOther();
    await delay(60);
    await app.bare.activateApp();
    await delay(60);
  }
  await app.show();
  const s = await app.state();
  assert.ok(s.realHidden >= 1, `no real hidden event arrived, so this run proved nothing (${s.realHidden})`);
  await offAndOffered(app, 1, 'after rapid switching');
  assert.equal((await app.state()).stops, 1, 'each track stopped once');
  await app.click('#hand-control');
  await restartedOnce(app, 2, 'restarted');
});

lifecycle('a restart hidden while it is still starting, then restarted again: one live camera', {}, async (b) => {
  const app = await openApp(b, '/?lang=en');
  await app.tracking();
  await app.hide();
  await app.show();
  await app.until(() => !document.querySelector('#hand-control').hidden, null, 'the restart control');
  await app.evaluate(() => { window.__camera.hold = true; });
  await app.click('#hand-control');
  await app.until(() => window.__camera.releases.length === 1, null, 'the restart asking for the camera');
  await app.hide();
  await app.show();
  await app.until(() => !document.querySelector('#hand-control').hidden, null, 'the restart control again');
  await app.click('#hand-control');
  await app.until(() => window.__camera.releases.length === 2, null, 'the second restart asking');
  // The older request answers first, then the newer one: only the newer may live.
  await app.evaluate(() => { window.__camera.hold = false; window.__camera.releases[0](); });
  await app.until(() => window.__camera.streams.length === 2, null, 'the stale answer');
  await app.until(() => window.__camera.streams[1].getTracks().every((t) => t.readyState === 'ended'), null, 'the stale stream ending', 5000);
  await app.evaluate(() => window.__camera.releases[1]());
  await restartedOnce(app, 3, 'after the race');
  assert.deepEqual((await app.evaluate(() => window.__camera.streams.map((s) => s.getTracks()[0].readyState))), ['ended', 'ended', 'live']);
});

lifecycle('repeated hidden events stop nothing twice, and a mocked one changes nothing', {}, async (b) => {
  const app = await openApp(b, '/?lang=en');
  await app.tracking();
  // A mocked event on a visible page: the state is what counts, not the event.
  await app.evaluate(() => { for (let i = 0; i < 3; i++) document.dispatchEvent(new Event('visibilitychange')); });
  await delay(500);
  const mocked = await app.state();
  assert.equal(mocked.live, 1, 'a mocked event must not stop the camera');
  assert.equal(mocked.status, 'tracking');
  assert.equal(await app.evaluate(() => window.__camera.mocked), 3);
  await app.hide();
  await app.evaluate(() => { for (let i = 0; i < 5; i++) document.dispatchEvent(new Event('visibilitychange')); });
  await delay(300);
  await app.show();
  await app.hide();
  await app.show();
  const s = await app.state();
  assert.equal(s.stops, 1, 'each track stopped once');
  await offAndOffered(app, 1, 'after repeated events');
});

lifecycle('a page opened in the background asks for no camera until someone asks', {}, async (b) => {
  const app = await openApp(b, '/?lang=en', { hiddenFromStart: true });
  await app.until(() => document.readyState === 'complete' && document.querySelector('#status'), null, 'the app, loading hidden');
  await delay(4000);
  const hidden = await app.state();
  assert.equal(hidden.visibility, 'hidden', 'the tab should load hidden');
  assert.equal(hidden.calls, 0, 'asked for the camera while hidden');
  await app.show();
  await offAndOffered(app, 0, 'first shown');
  await app.click('#hand-control');
  await restartedOnce(app, 1, 'turned on');
});

lifecycle('permission denied: hiding changes nothing, and asking again is safe', { deny: true }, async (b) => {
  const app = await openApp(b, '/?lang=en');
  await app.keyboard();
  await app.until(() => !document.querySelector('#hand-control').hidden, null, 'the restart control');
  const denied = await app.state();
  assert.deepEqual([denied.calls, denied.streams, denied.live], [1, 0, 0]);
  assert.match(denied.statusTitle, /denied|allow|permission/i);
  await app.hide();
  await app.show();
  await delay(1000);
  const back = await app.state();
  assert.deepEqual([back.calls, back.streams, back.live, back.statusText, back.statusTitle], [1, 0, 0, denied.statusText, denied.statusTitle], 'hiding keeps the reason');
  await app.click('#hand-control');
  await app.until(() => window.__camera.calls === 2, null, 'asking again');
  await app.keyboard();
  await delay(1000);
  const again = await app.state();
  assert.deepEqual([again.streams, again.live, again.status], [0, 0, 'keyboard']);
});

for (const readOnly of [false, true]) {
  lifecycle(`mobile photo Save then same-tab navigation keeps camera off (session storage ${readOnly ? 'read-only' : 'normal'})`, {}, async (b) => {
    const app = await openApp(b, '/?lang=en', { phone: { width: 392, height: 728 } });
    await app.tracking();
    // Model quota exhaustion after startup. Reads still succeed, including on the next page.
    if (readOnly) {
      function exhaust() {
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key, value) {
          if (this === sessionStorage && key.startsWith('gse.')) throw new DOMException('Full', 'QuotaExceededError');
          set.call(this, key, value);
        };
      }
      await app.evaluate(exhaust);
      await b.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${exhaust})()` }, app.sid);
    }
    const wake = async (sel) => {
      await app.key('Shift', 'ShiftLeft', 16);
      await app.until(s => window.__camera.point(s)?.ok, sel, sel);
    };
    await wake('#camera-off');
    await app.touch('#camera-off');
    await offByUser(app, 1, 'before photo');
    await b.send('Browser.setDownloadBehavior', { behavior: 'deny' });
    await app.evaluate(() => {
      // Force the mobile Save route on desktop Chromium, and intercept the PNG before disk I/O.
      Object.defineProperty(navigator, 'canShare', { value: () => true });
      const click = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function () {
        if (this.href.startsWith('blob:')) window.__camera.saved = this.download;
        click.call(this);
      };
    });
    await wake('#menu');
    await app.touch('#menu');
    await app.until(() => window.__camera.point('#photo')?.ok, null, 'photo action');
    await app.touch('#photo');
    await app.until(() => window.__camera.point('#photo-toast .save')?.ok, null, 'Save photo');
    await app.touch('#photo-toast .save');
    await app.until(() => window.__camera.saved?.endsWith('.png'), null, 'photo download');
    assert.equal((await app.state()).calls, 1);
    const origin = await app.evaluate(() => performance.timeOrigin);
    await app.goto('/?base=cape&lang=my');
    await app.until(old => performance.timeOrigin !== old &&
      ['tracking', 'keyboard'].includes(document.querySelector('#status')?.dataset.kind), origin, 'new document');
    const state = await app.state();
    assert.equal(state.calls, 0, 'no automatic camera request after Save and navigation');
    off(state, 'same tab');
    await wake('#hand-control');
    await app.touch('#hand-control');
    await restartedOnce(app, 1, 'manual restart');
  });
}

// A history traversal can rebuild the page without restoring the old JS heap.
// Force that path separately from the persisted pageshow test below.
for (const navigation of ['reload', 'back_forward', 'navigate']) {
  for (const explicitOff of [true, false]) {
    if (navigation === 'navigate' && !explicitOff) continue;
    const label = `fresh document ${navigation} after camera ${explicitOff ? 'off' : 'on'}`;
    lifecycle(label, { disableBFCache: navigation === 'back_forward' }, async (b) => {
      const app = await openApp(b, '/?lang=en');
      await app.tracking();
      if (explicitOff) {
        await app.click('#camera-off');
        await offByUser(app, 1, 'before navigation');
      }
      const origin = await app.evaluate(() => performance.timeOrigin);
      if (navigation === 'reload') {
        await b.send('Page.reload', {}, app.sid);
      } else if (navigation === 'navigate') {
        await app.goto('/?lang=en&base=tanegashima');
      } else {
        const history = await b.send('Page.getNavigationHistory', {}, app.sid);
        await app.goto('/textures/LICENSE.txt');
        await app.until(() => location.pathname === '/textures/LICENSE.txt', null, 'leaving app');
        await b.send('Page.navigateToHistoryEntry', { entryId: history.entries[history.currentIndex].id }, app.sid);
      }
      await app.until(old => location.pathname === '/' && performance.timeOrigin !== old &&
        ['tracking', 'keyboard'].includes(document.querySelector('#status')?.dataset.kind), origin, label);
      assert.equal(await app.evaluate(() => performance.getEntriesByType('navigation')[0].type), navigation);
      await delay(500);
      const s = await app.state();
      assert.equal(s.calls, 0, 'no automatic camera request in a new document');
      off(s, label);
      assert.equal(s.status, 'keyboard');
      await app.click('#hand-control');
      await restartedOnce(app, 1, label);
    });
  }
}

// The dev server's hot-reload socket keeps a page out of the back-forward cache, so only the built app can prove a real restore.
lifecycle('pagehide and a real back-forward restore: released, off, and it restarts', { skip: dev ? 'dev server: the hot-reload socket makes the page ineligible for the back-forward cache; runs against the built app' : false }, async (b) => {
  const app = await openApp(b, '/?lang=en');
  await app.tracking();
  const entry = await b.send('Page.getNavigationHistory', {}, app.sid);
  await app.evaluate(() => sessionStorage.removeItem('__pageshow'));
  await app.goto('/textures/LICENSE.txt');
  await app.until(() => location.pathname === '/textures/LICENSE.txt', null, 'leaving the page');
  await b.send('Page.navigateToHistoryEntry', { entryId: entry.entries[entry.currentIndex].id }, app.sid);
  await app.until(() => location.pathname === '/' && sessionStorage.getItem('__pageshow') !== null, null, 'coming back');
  assert.equal(await app.evaluate(() => sessionStorage.getItem('__pageshow')), 'true', 'not restored from the back-forward cache, so this run proved nothing');
  await offAndOffered(app, 1, 'restored');
  assert.equal((await app.state()).stops, 1, 'leaving stopped the track once');
  await app.click('#hand-control');
  await restartedOnce(app, 2, 'restarted');
});

// Idling hides the restart control. Waking must not put it under a finger that wasn't aimed at it, or move it from under one that was.
// Real touch events at the control's own spot, at three hold lengths: a delay in the stylesheet is not taken on trust.
lifecycle('waking from idle on a phone: a tap that only wakes the page starts no camera, and an aimed touch starts one', {}, async (b) => {
  const app = await openApp(b, '/?lang=en', { phone: PORTRAIT_430 });
  const idle = () => app.until(() => document.body.classList.contains('immersive'), null, 'idling', 20000);
  await app.tracking();
  await app.hide();
  await app.show();
  await app.until(() => window.__camera.point('#hand-control')?.ok, null, 'the restart control');
  await app.shot('phone-430-1-back-camera-off');
  await idle();
  await app.shot('phone-430-2-idle');

  // Back from a hidden tab while idle: the page wakes, and from the moment the control takes a touch it stays where it is.
  await app.bare.activateOther();
  await app.until(() => document.hidden, null, 'hidden while idle', 10000);
  await app.show();
  await app.until(() => !document.body.classList.contains('immersive'), null, 'coming back awake', 3000);
  const spot = await app.until(() => { const p = window.__camera.point('#hand-control'); return p?.ok ? p : null; }, null, 'the restart control after waking', 10000);
  await delay(400);
  const settled = await app.evaluate(() => window.__camera.point('#hand-control'));
  assert.ok(settled?.ok, 'the restart control stopped taking touches');
  assert.deepEqual([Math.round(settled.x), Math.round(settled.y)], [Math.round(spot.x), Math.round(spot.y)], 'the restart control moved after it could be touched');

  // A blind tap at that very spot only wakes the page: short, medium, and longer than the control's own delay.
  for (const holdMs of [150, 400, 700]) {
    await idle();
    assert.equal((await app.evaluate(() => window.__camera.point('#hand-control')))?.ok ?? false, false, 'idle: the restart control still takes touches');
    await app.press(settled, holdMs);
    await app.until(() => !document.body.classList.contains('immersive'), null, 'waking', 3000);
    await delay(1000);
    const blind = await app.state();
    off(blind, `after a ${holdMs} ms tap that only woke the page`);
    assert.equal(blind.calls, 1, `a ${holdMs} ms tap that only woke the page asked for the camera`);
    assert.equal(blind.status, 'keyboard', `after a ${holdMs} ms waking tap`);
  }

  // Then one touch aimed at it starts one session.
  await app.until(() => window.__camera.point('#hand-control')?.ok, null, 'the restart control', 5000);
  await app.touch('#hand-control');
  await restartedOnce(app, 2, 'a touch aimed at it');
  await app.shot('phone-430-3-restarted');
});

// Guided mode. INJECTED 👍 observations through the dev-only window.__app (the fake camera shows no hand), so: dev server only.
// The real tracking loop's "no hand" frames are kept out of GuidedMission.observe, so only the injected ones count.
lifecycle('Guided: a half-held 👍 does not survive the camera stopping; touch still works; a fresh hold is needed after restarting', { skip: dev ? false : 'built app: no window.__app to inject a 👍 through; runs on the dev server' }, async (b) => {
  const app = await openApp(b, '/?flags=astrolife,guided&base=jezero&lang=en', { phone: PORTRAIT_430 });
  await app.tracking();
  await app.until(() => window.__app?.guided && window.__app.modes.mode === 'baseView', null, 'Jezero, guided');
  await app.evaluate(() => {
    const g = window.__app.guided, real = g.observe.bind(g);
    g.observe = (t, obs) => { if (obs?.injected) real(t, obs); };
    window.__thumb = (from, to) => { for (let t = from; t <= to; t += 100) g.observe(t, { thumbsUp: true, pose: 'fist', injected: true }); };
    window.__guided = () => ({ stage: g.session.stage, mode: window.__app.modes.mode, progress: document.querySelector('#guided-mission progress').value, feedback: document.querySelector('#guided-mission .guided-feedback').dataset.state });
  });
  const action = '#guided-mission > button';
  await app.touch(action);
  await app.until(() => window.__app.guided.session.stage !== 'idle', null, 'the guided session starting');
  await app.until((sel) => { if (window.__app.guided.session.stage === 'destination') return true; document.querySelector(sel).click(); return false; }, action, 'the destination step', 20000);
  await app.evaluate(() => document.querySelector('#guided-mission > div button').click());
  await delay(300);

  // Arriving at a step asks for the hand to be released first: one injected frame without a 👍. Then four with it: 300 ms of a 500 ms hold.
  await app.evaluate(() => { window.__app.guided.observe(0, { thumbsUp: false, pose: 'none', injected: true }); window.__thumb(100, 400); });
  const held = await app.evaluate(() => window.__guided());
  assert.deepEqual([held.stage, held.mode], ['destination', 'baseView']);
  assert.ok(Math.abs(held.progress - 0.6) < 0.01, `the injected hold should read 60%: ${held.progress}`);

  await app.hide();
  off(await app.state(), 'hidden in Guided');
  assert.equal((await app.evaluate(() => window.__guided())).progress, 0, 'hidden: the hold bar still shows the cut-off hold');
  await app.show();
  await offAndOffered(app, 1, 'back in Guided');
  const back = await app.evaluate(() => window.__guided());
  assert.deepEqual([back.stage, back.mode, back.progress], ['destination', 'baseView', 0], 'the journey is where it was, with no hold');
  assert.notEqual(back.feedback, 'holding', 'camera off, but the panel still says a hand is holding');
  assert.ok((await app.evaluate((sel) => window.__camera.point(sel), action))?.ok, 'camera off: the Guided button must take a touch');
  await app.shot('guided-430-1-back-camera-off');

  await app.touch('#hand-control');
  await restartedOnce(app, 2, 'restarted in Guided');
  // Two more frames on the old hold's clock would have completed it (300 + 100 + 100 ms) and launched.
  await app.evaluate(() => window.__thumb(500, 600));
  await delay(500);
  const stale = await app.evaluate(() => window.__guided());
  assert.deepEqual([stale.stage, stale.mode], ['destination', 'baseView'], 'a hold from before the stop was finished by the new session');
  assert.ok(stale.progress < 0.5, `only the new session's frames should count: ${stale.progress}`);
  // A whole hold in the new session confirms.
  await app.evaluate(() => window.__thumb(700, 1100));
  await app.until(() => window.__app.modes.mode === 'launch', null, 'the fresh hold confirming', 10000);
  await app.shot('guided-430-2-fresh-hold-confirmed');
});

// ---- The restart control itself: keyboard, a cancelled press, one touch, and what it is to assistive technology. ----
/** Camera on, tab hidden, back: the camera is off and the restart control is offered. */
async function backWithCameraOff(b, options) {
  const app = await openApp(b, '/?lang=en', options);
  await app.tracking();
  await app.hide();
  await app.show();
  await app.until(() => window.__camera.point('#hand-control')?.ok, null, 'the restart control');
  return app;
}

lifecycle('the restart control by keyboard: Tab reaches it, Enter starts one session, and Space starts one after the next stop', {}, async (b) => {
  const app = await backWithCameraOff(b);
  await app.tabTo('#hand-control');
  await app.key('Enter', 'Enter', 13, '\r');
  await restartedOnce(app, 2, 'Enter');
  await app.hide();
  await app.show();
  await app.until(() => window.__camera.point('#hand-control')?.ok, null, 'the restart control again');
  await app.tabTo('#hand-control');
  await app.key(' ', 'Space', 32, ' ');
  await restartedOnce(app, 3, 'Space');
  const s = await app.state();
  assert.deepEqual([s.streams, s.live, s.ended], [3, 1, 2]);
});

lifecycle('a cancelled press, unseen or on the visible control, starts nothing and does not block the next deliberate tap', {}, async (b) => {
  const app = await backWithCameraOff(b, { phone: PORTRAIT_430 });
  const spot = await app.evaluate(() => window.__camera.point('#hand-control'));
  // Unseen: the page is idle, the press wakes it and the system takes the touch away (a call, a gesture, a scroll).
  await app.until(() => document.body.classList.contains('immersive'), null, 'idling', 20000);
  await app.cancelledPress(spot, 700);
  await app.until(() => window.__camera.point('#hand-control')?.ok, null, 'the restart control after the cancelled press', 5000);
  await delay(800);
  assert.deepEqual(await app.evaluate(() => [window.__camera.calls, window.__camera.state().live]), [1, 0], 'a cancelled waking press asked for the camera');
  // Seen: a press on the visible control that is cancelled is not a tap.
  await app.cancelledPress(await app.evaluate(() => window.__camera.point('#hand-control')), 150);
  await delay(800);
  assert.deepEqual(await app.evaluate(() => [window.__camera.calls, window.__camera.state().live]), [1, 0], 'a cancelled press on the control asked for the camera');
  // Neither left it blocked.
  await app.until(() => window.__camera.point('#hand-control')?.ok, null, 'the restart control', 5000);
  await app.touch('#hand-control');
  await restartedOnce(app, 2, 'the deliberate tap after cancelled presses');
});

// Exercise the same document across rotation. A fresh page per viewport misses
// stale panel measurements and accidental camera restarts during resize.
for (const [lang, portrait, landscape] of [
  ['my', { width: 392, height: 784 }, { width: 856, height: 283 }],
  ['ja', PORTRAIT_320, { width: 568, height: 320 }],
  ['en', PORTRAIT_430, { width: 844, height: 390 }],
]) {
  lifecycle(`mobile camera layout: ${lang} portrait, landscape and restart`, {}, async (b) => {
    const phone = { ...portrait, css: portrait.css && `@media (orientation: portrait) { ${portrait.css} }` };
    const app = await openApp(b, `/?base=tanegashima&lang=${lang}`, { phone });
    async function check(size, active, phase) {
      const label = `${lang}-${phase}`;
      await app.until(([w, h]) => innerWidth === w && innerHeight === h, [size.width, size.height], label);
      await app.evaluate(async () => {
        await document.fonts.ready;
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      const issues = await app.evaluate((on) => {
        const problems = [];
        const selectors = [on ? '#camera-off' : '#hand-control', '#menu', '#base-panel'];
        if (on) selectors.push('#preview');
        const boxes = [];
        for (const sel of selectors) {
          const el = document.querySelector(sel);
          const r = el?.getBoundingClientRect();
          if (!r?.width || !r.height || el.hidden) {
            problems.push(`${sel} missing`);
            continue;
          }
          if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1)
            problems.push(`${sel} clipped: ${JSON.stringify(r)}`);
          if (el.matches('button') && !window.__camera.point(sel)?.ok) problems.push(`${sel} not tappable`);
          for (const [name, box] of boxes) {
            const x = Math.min(box.right, r.right) - Math.max(box.left, r.left);
            const y = Math.min(box.bottom, r.bottom) - Math.max(box.top, r.top);
            if (x > 1 && y > 1) problems.push(`${name} overlaps ${sel} by ${x}x${y}`);
          }
          boxes.push([sel, r]);
        }
        return problems;
      }, active);
      await app.shot(label);
      assert.deepEqual(issues, [], label);
    }
    const rotate = (size) => b.send('Emulation.setDeviceMetricsOverride',
      { ...size, deviceScaleFactor: 2, mobile: true }, app.sid);
    await app.tracking();
    await check(portrait, true, 'portrait');
    for (const tucked of [true, false]) {
      await app.touch('#preview .preview-toggle');
      await app.until(t => document.querySelector('#preview').classList.contains('tucked') === t, tucked, 'preview toggle');
      await check(portrait, true, tucked ? 'tucked' : 'expanded');
    }
    await rotate(landscape);
    await restartedOnce(app, 1, 'after rotation');
    await check(landscape, true, 'landscape');
    if (lang === 'my') {
      // The Redmi loses another 57px with Chrome's browser bars open.
      const short = { width: 856, height: 226 };
      await rotate(short);
      await check(short, true, 'short');
      const handle = '#base-panel .base-sheet-handle';
      if (await app.evaluate(s => document.querySelector(s).getAttribute('aria-expanded') === 'false', handle))
        await app.touch(handle);
      await app.until(() => ['#base-tab-overview', '#base-tab-travel', '#base-panel > .close'].every(
        s => window.__camera.point(s)?.ok), null, 'short landscape base controls');
      await app.touch('#base-tab-travel');
      await app.until(() => document.querySelector('#base-tab-travel').getAttribute('aria-selected') === 'true', null, 'Travel opened');
      await check(short, true, 'short-travel');
      await rotate(landscape);
    }
    await app.hide();
    await app.show();
    await app.keyboard();
    off(await app.state(), 'landscape return');
    await check(landscape, false, 'restart');
    await app.touch('#hand-control');
    await restartedOnce(app, 2, 'landscape tap');
    await rotate({ width: portrait.width, height: portrait.height });
    await restartedOnce(app, 2, 'portrait return');
    await check(portrait, true, 'restored');
  });
}

lifecycle('idle tab return: the first visible restart target stays under a single touch', {}, async (b) => {
  const app = await openApp(b, '/?lang=en', { phone: PORTRAIT_430 });
  await app.tracking();
  // Start with the status fully shrunk. On return it used to expand and wrap the
  // newly visible restart button onto the next line between touch-down and click.
  await app.until(() => document.body.classList.contains('immersive') &&
    getComputedStyle(document.querySelector('#status')).fontSize === '0px', null, 'settled idle status', 20000);
  await app.evaluate(() => {
    window.__restartEvents = [];
    for (const type of ['pointerdown', 'pointerup', 'click']) {
      document.addEventListener(type, (event) => {
        const point = window.__camera.point('#hand-control');
        window.__restartEvents.push({
          type, target: event.target.id, trusted: event.isTrusted,
          center: point && [Math.round(point.x), Math.round(point.y)],
        });
      }, true);
    }
  });
  await app.hide();
  await app.show();
  const first = await app.until(() => {
    const p = window.__camera.point('#hand-control');
    return p?.ok ? p : null;
  }, null, 'first actionable restart control', 10000);
  // Press immediately at that exact point and hold across the 250 ms transition.
  await app.press(first, 300);
  await app.until(() => window.__restartEvents.some(e => e.type === 'click'), null, 'restart tap click', 5000);
  const events = await app.evaluate(() => window.__restartEvents);
  const center = [Math.round(first.x), Math.round(first.y)];
  assert.deepEqual(events, ['pointerdown', 'pointerup', 'click'].map(type => ({
    type, target: 'hand-control', trusted: true, center,
  })), 'the first visible restart target must stay in place and receive the click');
  await restartedOnce(app, 2, 'first touch after idle tab return');
  const s = await app.state();
  assert.deepEqual([s.calls, s.streams, s.live, s.ended], [2, 2, 1, 1]);
});

lifecycle('one touch on the restart control is one click, one camera request and one session', {}, async (b) => {
  const app = await backWithCameraOff(b, { phone: PORTRAIT_430 });
  await app.evaluate(() => {
    window.__clicks = [];
    document.addEventListener('click', (e) => { if (e.target.closest?.('#hand-control')) window.__clicks.push({ detail: e.detail, pointerType: e.pointerType, trusted: e.isTrusted }); }, true);
  });
  await app.touch('#hand-control');
  await restartedOnce(app, 2, 'one touch');
  await delay(1500); // a synthesized second click, or a late duplicate request, would have arrived by now
  const s = await app.state();
  const clicks = await app.evaluate(() => window.__clicks);
  assert.equal(clicks.length, 1, `one touch produced ${JSON.stringify(clicks)}`);
  assert.equal(clicks[0].trusted, true);
  assert.deepEqual([s.calls, s.streams, s.live, s.ended], [2, 2, 1, 1], 'one touch: one new request, one live stream');
});

lifecycle('the restart control is a named, focusable button with a visible focus ring, and is out of reach while idle hides it', {}, async (b) => {
  const app = await backWithCameraOff(b);
  const described = await app.evaluate(() => {
    const el = document.querySelector('#hand-control');
    return { tag: el.tagName, role: el.getAttribute('role'), type: el.type, disabled: el.disabled, tabIndex: el.tabIndex, name: (el.getAttribute('aria-label') || el.textContent).trim(),
      ariaHidden: el.closest('[aria-hidden="true"]') !== null, inert: el.closest('[inert]') !== null, inForm: el.form !== null };
  });
  assert.equal(described.tag, 'BUTTON');
  assert.ok(described.role === null || described.role === 'button', `role ${described.role}`);
  assert.equal(described.disabled, false);
  assert.ok(described.tabIndex >= 0, 'not in the tab order');
  assert.match(described.name, /Turn on hand control/);
  assert.deepEqual([described.ariaHidden, described.inert], [false, false], 'hidden from assistive technology');
  assert.ok(described.type === 'button' || !described.inForm, 'a submit button inside a form');
  await app.tabTo('#hand-control');
  const ring = await app.evaluate(() => {
    const el = document.querySelector('#hand-control'), css = getComputedStyle(el);
    return { focusVisible: el.matches(':focus-visible'), outline: css.outlineStyle !== 'none' && parseFloat(css.outlineWidth) > 0, shadow: css.boxShadow !== 'none' };
  });
  assert.equal(ring.focusVisible, true, 'keyboard focus should count as visible focus');
  assert.ok(ring.outline || ring.shadow, `no visible focus indicator: ${JSON.stringify(ring)}`);
  await app.shot('desktop-4-keyboard-focus');
  // Idle hides it, on touch devices only (ui/chrome.ts): it must leave the focus order with it, not sit there invisible and focusable.
  const phone = await backWithCameraOff(b, { phone: PORTRAIT_430 });
  await phone.until(() => document.body.classList.contains('immersive'), null, 'idling', 20000);
  const idle = await phone.evaluate(() => {
    const el = document.querySelector('#hand-control');
    el.focus();
    return { visibility: getComputedStyle(el).visibility, focused: document.activeElement === el };
  });
  assert.deepEqual(idle, { visibility: 'hidden', focused: false }, 'idle: the hidden control can still take focus');
  assert.deepEqual(await phone.evaluate(() => [window.__camera.calls, window.__camera.state().live]), [1, 0]);
});

// ---- Turn off camera: the user's own stop. The same release as a hidden page, and nothing turns it back on but 🖐. ----
/** What assistive technology gets for an element: Chromium's own accessibility tree, not the DOM's text. */
async function accessible(b, app, sel) {
  const { root } = await b.send('DOM.getDocument', { depth: 0 }, app.sid);
  const { nodeId } = await b.send('DOM.querySelector', { nodeId: root.nodeId, selector: sel }, app.sid);
  const { nodes } = await b.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: false }, app.sid);
  return { role: nodes[0].role?.value, name: nodes[0].name?.value, ignored: nodes[0].ignored };
}
/** Off by the user's choice: every track ended, the neutral status, 🖐 offered, and still off a while later. */
async function offByUser(app, calls, where) {
  await app.until(() => window.__camera.tracks().length > 0 && window.__camera.tracks().every((t) => t.readyState === 'ended'), null, `${where}: every track ending`, 10000);
  await app.until(() => document.querySelector('#status')?.dataset.kind === 'keyboard' && !document.querySelector('#hand-control').hidden, null, `${where}: the restart control`);
  await delay(2500); // long enough for anything that would restart by itself
  const s = await app.state();
  off(s, where);
  assert.equal(s.calls, calls, `${where}: the camera was asked for again`);
  assert.equal(s.status, 'keyboard', where);
  assert.match(s.statusText, /Camera turned off/, where);
  assert.doesNotMatch(s.statusText, /disconnected|failed|denied/i, `${where}: an error, not the user's choice`);
  assert.ok(s.control || s.immersive, `${where}: no restart control`); // idle (phones) hides it until the page wakes
  assert.equal(s.preview, false, `${where}: an empty camera preview is showing`);
  assert.equal(await app.evaluate(() => document.querySelector('#camera-off').hidden), true, `${where}: Turn off camera is still offered`);
}

lifecycle('Turn off camera: every track ends, the AstroLife shell does not turn it back on, and only 🖐 does', {}, async (b) => {
  const app = await openApp(b, '/?flags=astrolife&lang=en');
  const explore = () => app.until(() => {
    const go = [...document.querySelectorAll('#shell button')].find((el) => /Open the explorer/.test(el.textContent));
    go?.click();
    return Boolean(go);
  }, null, 'the hub\'s Open the explorer');
  await explore();
  await app.tracking();
  assert.equal((await app.state()).live, 1, 'the camera should be on');
  await app.until(() => window.__camera.point('#camera-off')?.ok, null, 'Turn off camera');
  const named = await app.evaluate(() => { const el = document.querySelector('#camera-off'); return { tag: el.tagName, type: el.type, tabIndex: el.tabIndex, label: getComputedStyle(el.querySelector('.label')).position }; });
  assert.deepEqual(named, { tag: 'BUTTON', type: 'button', tabIndex: 0, label: 'static' }, 'a wide screen shows the label');
  assert.deepEqual(await accessible(b, app, '#camera-off'), { role: 'button', name: 'Turn off camera', ignored: false });
  await app.shot('desktop-5-camera-on-turn-off-offered');
  await app.click('#camera-off');
  await offByUser(app, 1, 'turned off');
  assert.equal((await app.state()).stops, 1, 'each track stopped once');
  await app.shot('desktop-6-camera-turned-off');

  // To the hub and back: closing the shell hands the screen back without the camera.
  await app.click('#to-hub');
  await app.until(() => !document.querySelector('#shell').hidden, null, 'the hub');
  await explore();
  await app.until(() => document.querySelector('#shell').hidden, null, 'the explorer again');
  await offByUser(app, 1, 'the shell closed');

  // 🖐 Turn on hand control: one new session. Then the keyboard reaches Turn off camera, and Enter turns it off again.
  await app.click('#hand-control');
  await restartedOnce(app, 2, 'turned on');
  await app.until(() => window.__camera.point('#camera-off')?.ok, null, 'Turn off camera again');
  await app.tabTo('#camera-off');
  await app.key('Enter', 'Enter', 13, '\r');
  await offByUser(app, 2, 'turned off by keyboard');
  const s = await app.state();
  assert.deepEqual([s.streams, s.live, s.ended, s.stops], [2, 0, 2, 2]);
});

lifecycle('Turn off camera on a 320 px phone, while the camera is still being asked for: a named 44 px icon, and the late answer is released', {}, async (b) => {
  const app = await openApp(b, '/?lang=en', { hold: true, phone: PORTRAIT_320 });
  await app.until(() => window.__camera?.releases.length === 1, null, 'the camera request');
  await app.until(() => document.querySelector('#status')?.dataset.kind === 'loading' && window.__camera.point('#camera-off')?.ok, null, 'Turn off camera while starting');
  const box = await app.evaluate(() => {
    const el = document.querySelector('#camera-off'), r = el.getBoundingClientRect(), label = el.querySelector('.label').getBoundingClientRect(), icon = el.querySelector('svg');
    return { width: r.width, height: r.height, label: label.width * label.height, icon: icon.getBoundingClientRect().width, iconHidden: icon.getAttribute('aria-hidden'), focusable: icon.getAttribute('focusable') };
  });
  assert.ok(box.width >= 44 && box.width < 45 && box.height >= 44 && box.height < 45, `a 44 px square touch target: ${JSON.stringify(box)}`);
  assert.ok(box.label <= 1 && box.icon > 0, `icon only on a narrow screen: ${JSON.stringify(box)}`);
  assert.deepEqual([box.iconHidden, box.focusable], ['true', 'false'], 'the icon is decoration');
  assert.deepEqual(await accessible(b, app, '#camera-off'), { role: 'button', name: 'Turn off camera', ignored: false }, 'the icon-only button keeps its name');
  await app.shot('phone-320-4-starting-turn-off-offered');
  await app.touch('#camera-off');
  await app.until(() => document.querySelector('#status')?.dataset.kind === 'keyboard', null, 'keyboard mode');
  await app.evaluate(() => { window.__camera.hold = false; window.__camera.releases.forEach((r) => r()); });
  await app.until(() => window.__camera.streams.length === 1, null, 'the late stream');
  await offByUser(app, 1, 'turned off while starting');
  await app.key('Shift', 'ShiftLeft', 16); // wakes the page if idle hid the controls
  await app.until(() => window.__camera.point('#hand-control')?.ok, null, 'the restart control', 5000);
  await app.touch('#hand-control');
  await restartedOnce(app, 2, 'turned on');
});

// A phone's idle fade used to take Turn off camera away about 3 s into a start that can last much longer, and on a slow phone
// almost as soon as it appeared. While the camera is on its way the page stays awake; once tracking runs it fades as before.
for (const phone of [PORTRAIT_320, PORTRAIT_430]) {
  lifecycle(`Turn off camera stays in reach while the camera starts, on a ${phone.width} px phone without a touch; tracking still fades the page`, {}, async (b) => {
    const app = await openApp(b, '/?lang=en', { hold: true, phone });
    await app.until(() => window.__camera?.releases.length === 1, null, 'the camera request');
    await app.until(() => window.__camera.point('#camera-off')?.ok, null, 'Turn off camera while starting');
    const seen = await app.evaluate(async () => {
      const lost = [], from = performance.now();
      while (performance.now() - from < 6000) { // twice the idle time
        if (!window.__camera.point('#camera-off')?.ok) lost.push(Math.round(performance.now() - from));
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return { lost: lost.length, first: lost[0] ?? null, status: document.querySelector('#status').dataset.kind };
    });
    assert.deepEqual(seen, { lost: 0, first: null, status: 'loading' }, 'Turn off camera went away while the camera was starting');
    await app.evaluate(() => { window.__camera.hold = false; window.__camera.releases.forEach((r) => r()); });
    await app.tracking();
    const idleStop = () => app.until(() => {
      const point = window.__camera.point('#camera-off');
      return document.body.classList.contains('immersive') && point?.ok && point;
    }, null, 'Turn off camera while idle', 20000);
    const stillLive = async (why) => {
      await delay(500);
      const s = await app.state();
      assert.deepEqual([s.calls, s.live, s.stops, s.status], [1, 1, 0, 'tracking'], why);
    };
    const touch = (type, ...touchPoints) => b.send('Input.dispatchTouchEvent', { type, touchPoints }, app.sid);
    await app.cancelledPress(await idleStop(), 180);
    await stillLive('cancelled stop');
    const { x, y } = await idleStop();
    await touch('touchStart', { x, y });
    await touch('touchMove', { x, y: y + 90 });
    await touch('touchEnd');
    await stillLive('dragged away from stop');

    const spot = await idleStop();
    assert.deepEqual(await accessible(b, app, '#camera-off'), { role: 'button', name: 'Turn off camera', ignored: false });
    assert.equal(await app.evaluate(() => document.body.classList.contains('immersive')), true);
    // Hold through actual rendering. A wake-induced layout change must not move the target out from under the finger.
    await touch('touchStart', { x: spot.x, y: spot.y });
    await delay(150);
    const underFinger = await app.evaluate(async ({ x, y }) => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return document.querySelector('#camera-off').contains(document.elementFromPoint(x, y));
    }, spot);
    await touch('touchEnd');
    assert.equal(underFinger, true, 'stop moved before release');
    await offByUser(app, 1, 'single sustained tap after cancelled touches');

    // Retain the original immediate tap case with a new camera session.
    await app.key('Shift', 'ShiftLeft', 16);
    await app.until(() => window.__camera.point('#hand-control')?.ok, null, 'restart after stop');
    await app.touch('#hand-control');
    await restartedOnce(app, 2, 'turned on again');
    await idleStop();
    await app.touch('#camera-off');
    await offByUser(app, 2, 'single quick tap');
  });
}

// ---- Debug diagnostics (SYNTHETIC: Chromium's fake camera in a hidden desktop tab, not a phone). ----
/** Opens the diagnostics panel and starts a session; the panel and its recorder load only now. */
async function startDiagnostics(app) {
  await app.until(() => window.__camera.point('#diagnostics-toggle')?.ok, null, 'the Diagnostics button');
  await app.click('#diagnostics-toggle');
  await app.until(() => window.__camera.point('#diagnostics-start')?.ok, null, 'the diagnostics panel');
  await app.click('#diagnostics-start');
  await app.until(() => document.querySelector('#diagnostics-rec')?.hidden === false, null, 'the recording indicator');
}
/** Stops the session and reads the frozen report from the panel's JSON view (no share sheet, no download). */
async function stopDiagnostics(app) {
  await app.click('#diagnostics-stop');
  await app.until(() => window.__camera.point('#diagnostics-show-json')?.ok, null, 'the report');
  await app.click('#diagnostics-show-json');
  const text = await app.until(() => document.querySelector('#diagnostics-json')?.value || null, null, 'the JSON');
  if (artifacts) await writeFile(join(artifacts, `${dev ? 'dev' : 'prod'}-diagnostics-${Date.now()}.json`), text);
  return JSON.parse(text);
}
const verdicts = (report) => Object.fromEntries(report.assertions.map((a) => [a.id, a.verdict]));

lifecycle('diagnostics (synthetic): started with the camera already on; hide, return, wait, restart: A2–A5 PASS, A1 instances PASS', {}, async (b) => {
  const app = await openApp(b, '/?lang=en&debug&token=must-not-appear');
  await app.tracking();
  await startDiagnostics(app);
  await app.hide();
  await app.show();
  // With ?debug the preview box stays up for the stats (by design): off means no camera image in it, not no box.
  await app.until(() => document.querySelector('#status')?.dataset.kind === 'keyboard' && !document.querySelector('#hand-control').hidden, null, 'back: the restart control');
  await delay(2500);
  const back = await app.state();
  off(back, 'back');
  assert.equal(back.calls, 1, 'back: the camera was asked for again');
  assert.equal(await app.evaluate(() => document.querySelector('#preview').classList.contains('stats-only')), true, 'back: the preview still shows a camera image');
  await delay(8500); // A4 needs ten visible seconds before a restart
  await app.click('#hand-control');
  await restartedOnce(app, 2, 'restarted');
  await delay(15500); // A5 judges a full 15 s window after the restart
  const report = await stopDiagnostics(app);
  const v = verdicts(report);
  assert.deepEqual({ ...v, A1: undefined }, { A1: undefined, A2: 'PASS', A3: 'PASS', A4: 'PASS', A5: 'PASS' }, JSON.stringify(report.assertions, null, 1));
  // A1: the hidden transition itself must be PASS. Overall it may be INCONCLUSIVE only by the reviewed rule that a
  // foreground frame gap of 1 s or more with no visibility event could hide a suspension (software WebGL stalls here).
  const a1 = report.assertions.find((a) => a.id === 'A1');
  assert.ok(a1.instances.length > 0 && a1.instances.every((i) => i.verdict === 'PASS'), JSON.stringify(a1));
  const gaps = report.events.filter((e) => e.type === 'unobserved-gap');
  if (v.A1 !== 'PASS') {
    assert.equal(v.A1, 'INCONCLUSIVE');
    assert.ok(gaps.length > 0 && /unobserved frame gap/.test(a1.reason), JSON.stringify(a1));
  } else assert.equal(gaps.length, 0);
  assert.equal(report.schema, 'gse-diagnostics/1');
  assert.equal(report.build.byteIdentity, 'NOT VERIFIED');
  assert.match(report.build.entryChunk, dev ? /main\.ts$/ : /^index-[\w-]+\.js$/);
  assert.equal(report.page.query.token, undefined, 'a query key off the allowlist was exported');
  assert.equal(report.events[0].type, 'snapshot');
  assert.ok(report.segments.length >= 2, 'segments around the hidden interval');
  // The panel's own share or download is not in the report: it was frozen at Stop.
  assert.equal(report.events.filter((e) => e.type === 'visibility').length, 2);
});

// An automatic camera request is injected as the app's own event (dev server only: the module is reachable by URL there).
lifecycle('diagnostics (synthetic, injected request): a camera request after return with no restart fails A4', { skip: dev ? false : 'built app: the camera-event module is not reachable by URL; runs on the dev server' }, async (b) => {
  const app = await openApp(b, '/?lang=en&debug');
  await app.tracking();
  await startDiagnostics(app);
  await app.hide();
  await app.show();
  await app.evaluate(async () => { (await import('/src/performance/cameraEvents.ts')).cameraEvents.request(99); });
  await delay(10500);
  const report = await stopDiagnostics(app);
  assert.equal(verdicts(report).A4, 'FAIL', JSON.stringify(report.assertions, null, 1));
});

lifecycle('diagnostics are absent without ?debug, and load only when opened with it', {}, async (b) => {
  const plain = await openApp(b, '/?lang=en');
  await plain.tracking();
  await delay(1000);
  const without = await plain.evaluate(() => ({
    toggle: Boolean(document.querySelector('#diagnostics-toggle')),
    panel: Boolean(document.querySelector('#diagnostics-panel')),
    chunks: performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /diagnostic/i.test(n)),
  }));
  assert.deepEqual(without, { toggle: false, panel: false, chunks: [] });
  const debug = await openApp(b, '/?lang=en&debug');
  await debug.tracking();
  await delay(1000);
  const closed = await debug.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /diagnostic/i.test(n)));
  assert.deepEqual(closed, [], 'the diagnostics code loaded before the panel was opened');
  await debug.click('#diagnostics-toggle');
  await debug.until(() => window.__camera.point('#diagnostics-start')?.ok, null, 'the panel, open and usable');
  assert.ok(await debug.evaluate(() => performance.getEntriesByType('resource').some((e) => /diagnostic/i.test(e.name))), 'opening the panel loads its code');
});

if (only && selectedCases === 0) {
  throw new Error(`CAMERA_LIFECYCLE_ONLY matched no tests (${only})`);
}
