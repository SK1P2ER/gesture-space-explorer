// node --test tests/browser/planet-atlas.test.mjs
// Free flight from Tanegashima. Hand samples use the same dev-only input path as destination-picker.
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

const destinations = {
  mercury: null, venus: null, earth: null, moon: 'tranquility', jupiter: 'conamara',
  saturn: 'kraken', uranus: null, neptune: null, mars: 'jezero',
};

for (const [width, height, lang] of [[1366, 768, 'en'], [390, 844, 'my'], [844, 390, 'my']]) {
  test(`Atlas ${width}×${height} ${lang}: nine choices, safe previews and a reversible Mars booking`, async () => {
    const hasTouch = width < 1000;
    const context = await browser.newContext({ viewport: { width, height }, hasTouch, isMobile: hasTouch, reducedMotion: 'reduce' });
    try {
      await context.addInitScript(() => {
        localStorage.setItem('gse.quality', 'low');
        navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('test: no camera', 'NotAllowedError'); };
      });
      if (!hasTouch) await context.addInitScript(() => {
        // The first gesture may fail to unlock audio. Tap the actual gain output
        // on retry so a green button with a silent graph cannot pass this test.
        window.cues = { attempts: 0, notes: [], peak: 0 };
        window.AudioContext = class extends AudioContext {
          constructor() {
            if (++window.cues.attempts === 1) throw new DOMException('blocked', 'NotAllowedError');
            super();
          }
          createOscillator() {
            const tone = super.createOscillator();
            const start = tone.start.bind(tone);
            tone.start = at => { window.cues.notes.push(tone.frequency.value); start(at); };
            return tone;
          }
          createGain() {
            const gain = super.createGain();
            if (window.cues.peak > .08) return gain;
            const analyser = this.createAnalyser();
            analyser.fftSize = 32768;
            gain.connect(analyser);
            const samples = new Float32Array(analyser.fftSize);
            const until = performance.now() + 3000;
            const sample = () => {
              analyser.getFloatTimeDomainData(samples);
              for (const value of samples) window.cues.peak = Math.max(window.cues.peak, Math.abs(value));
              if (window.cues.peak < .08 && performance.now() < until) requestAnimationFrame(sample);
              else analyser.disconnect();
            };
            requestAnimationFrame(sample);
            return gain;
          }
        };
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      page.setDefaultTimeout(45000);
      const activate = locator => hasTouch ? locator.tap() : locator.click();
      await page.goto(url + '?site=ground&base=tanegashima&lang=' + lang + (hasTouch ? '&boardingDebug=1' : ''));
      await page.waitForFunction(() => window.__app?.localSpaceport.active && document.querySelector('#status')?.dataset.kind === 'keyboard');
      await activate(page.locator('#terminal-start:visible, #picker-open:visible'));
      const worlds = page.locator('button.sl-world');
      const book = page.locator('.sl-book');
      await worlds.first().waitFor();
      assert.equal(await worlds.count(), 9);
      const sound = page.locator('button.sl-sound');
      if (!hasTouch) {
        assert.equal(await sound.getAttribute('aria-pressed'), 'false', 'failed unlock must not look enabled');
        await activate(sound);
        await page.waitForFunction(() => window.cues.peak > .08, null, { timeout: 5000 });
        const { attempts, notes } = await page.evaluate(() => window.cues);
        assert.equal(attempts, 2);
        assert.deepEqual(notes, [660]);
      }
      const initial = await sound.getAttribute('aria-pressed');
      assert.match(initial, /^(true|false)$/);
      await activate(sound);
      assert.equal(await sound.getAttribute('aria-pressed'), String(initial !== 'true'));
      if (!hasTouch) {
        await page.evaluate(() => window.__app.picker.view.atlas.gestureCue('lock'));
        assert.deepEqual(await page.evaluate(() => window.cues.notes), [660], 'mute blocks gesture audio');
      }
      await activate(sound);
      assert.equal(await sound.getAttribute('aria-pressed'), initial);
      if (!hasTouch) assert.deepEqual(await page.evaluate(() => window.cues.notes.splice(0)), [660, 660]);
      const route = page.locator('svg.sl-route path');
      for (const [id, base] of Object.entries(destinations)) {
        const button = page.locator(`button.sl-world[data-world="${id}"]`);
        await activate(button);
        await page.locator(`button.sl-world[data-world="${id}"][aria-pressed="true"]`).waitFor();
        assert.equal(await worlds.evaluateAll(nodes => nodes.filter(n => n.getAttribute('aria-pressed') === 'true').length), 1);
        assert.equal(await book.isEnabled(), !!base, id);
        assert.equal(await route.isVisible(), !!base, `flight path for ${id}`);
        if (base) assert.equal(await page.evaluate(() => window.__app.flow.preview), base);
        assert.equal(await page.evaluate(() => window.__app.flow.screen), 'select');
      }
      const stats = page.locator('.sl-stats dd');
      assert.ok(await stats.count() >= 4, 'Mars has at least four measurements');
      assert.equal(await page.locator('.sl-stats dt').count(), await stats.count());
      assert.ok((await stats.allTextContents()).every(value => value.trim()));
      await checkAtlasMotion(page);
      if (hasTouch) {
        // Check before tap() can scroll the booking control into view.
        assert.ok(await book.evaluate(button => {
          const rect = button.getBoundingClientRect();
          return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight
            && button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
        }), 'booking is on screen and unobstructed');
      }
      // Observe even short animations without assuming frame rate on CI.
      await page.evaluate(() => {
        window.departures = [];
        const picker = document.querySelector('#destination-picker');
        new MutationObserver(records => {
          for (const record of records) for (const node of record.addedNodes) {
            if (!node.classList?.contains('sl-departure')) continue;
            window.departures.push({
              target: node.querySelector('.is-bound')?.dataset.world,
              worlds: node.querySelectorAll('.sl-preview').length,
              route: !!node.querySelector('path')?.getAttribute('d'),
              inert: node.inert,
            });
          }
        }).observe(picker, { childList: true });
      });
      await activate(book);
      const card = page.locator('.picker-card[data-screen="confirm"]');
      await card.waitFor();
      assert.equal(await page.evaluate(() => window.__app.flow.confirmed), 'jezero');
      assert.deepEqual(await page.evaluate(() => window.departures), [], 'reduced motion skips flyout');
      assert.equal(await card.locator('.picker-flight').textContent(), 'SL-226');
      assert.equal(await card.locator('.sl-preflight').getAttribute('data-ready'), 'true');
      assert.equal(await card.locator('.sl-preflight [data-ok=true]').count(), 3);
      const legs = await card.locator('.picker-route-leg').evaluateAll(rows => rows.map(row => ({
        body: row.dataset.body, texture: getComputedStyle(row, '::before').backgroundImage,
      })));
      assert.deepEqual(legs.map(leg => leg.body), ['earth', 'mars']);
      if (width !== 844) {
        assert.match(legs[0].texture, /earth_day.jpg/);
        assert.match(legs[1].texture, /mars.jpg/);
      }
      const statsText = await card.locator('.sl-ticket-stats strong').allTextContents();
      assert.equal(statsText[0], 'A03');
      assert.match(statsText[1], /km$/);
      assert.match(statsText[2], /m\/s²$/);
      await checkBoardingControls(card);
      if (hasTouch) {
        await page.evaluate(() => {
          const a = window.__app;
          a.state.status = { kind: 'tracking', delegate: 'GPU' };
          a.gestures.ui = {pose:'fist', action:null, pointer:null, hoverId:null, progress:0};
          a.gestures.lastObs = {pose:'fist', thumbsUp:true, boardingThumb:false, center:{x:.5,y:.5}};
          a.trackingFrame(100000);
        });
        await card.locator('.sl-preflight[data-ready="false"]').waitFor();
        assert.match(await page.locator('#boarding-debug').textContent(), /R1 S0 WAIT/);
        assert.match(await card.locator('.sl-preflight strong').textContent(), /✋/);
        await checkBoardingControls(card);
      }
      if (width === 844) {
        for (const [w, h] of [[856, 226], [667, 304], [390, 664], [844, 390]]) {
          await page.setViewportSize({ width: w, height: h });
          await page.waitForFunction(() => window.innerWidth === visualViewport.width && document.querySelector('.picker-card').getBoundingClientRect().right <= innerWidth);
          await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))));
          await checkBoardingControls(card);
        }
      }
      await activate(card.locator('.picker-back'));
      await worlds.first().waitFor();
      await page.locator('#boarding-debug').waitFor({state:'detached'});
      if (!hasTouch) await gestureRoundTrip(page);
      assert.deepEqual(errors, []);
    } finally { await context.close(); }
  });
}

async function checkBoardingControls(card) {
  for (const name of ['.picker-confirm', '.picker-back']) {
    assert.ok(await card.locator(name).evaluate(button => {
      const r = button.getBoundingClientRect();
      return r.height >= 44 && r.width >= 44 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight &&
        button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }), `${name} must remain reachable without scrolling`);
  }
}

async function checkAtlasMotion(page) {
  const mars = page.locator('.sl-world[data-world="mars"] .sl-globe');
  assert.equal(await mars.evaluate(el => getComputedStyle(el, '::before').animationName), 'none');
  assert.equal(await page.locator('.sl-route circle').isVisible(), false);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const [start, later] = await mars.evaluate(globe => {
    const beacon = document.querySelector('.sl-route circle');
    const pose = () => ({
      texture: getComputedStyle(globe, '::before').backgroundPosition,
      distance: getComputedStyle(beacon).offsetDistance,
      boxes: [...document.querySelectorAll('button.sl-world, button.sl-world .sl-globe')]
        .map(el => el.getBoundingClientRect().toJSON()),
    });
    const first = pose();
    // Advance both animations without waiting for the slow planetary rotation.
    for (const animation of [...globe.getAnimations({ subtree: true }), ...beacon.getAnimations()]) {
      if (animation.playState === 'running') animation.currentTime += 1000;
    }
    return [first, pose()];
  });
  assert.notEqual(later.texture, start.texture, 'Mars texture turns');
  assert.ok(await page.locator('.sl-route circle').isVisible());
  assert.notEqual(later.distance, start.distance, 'beacon travels along the route');
  assert.deepEqual(later.boxes, start.boxes, 'world and globe hit boxes stay fixed');
  await page.emulateMedia({ reducedMotion: 'reduce' });
}

async function gestureRoundTrip(page) {
  // Pick a different destination to prove the hand moved selection after returning from Mars.
  const pointer = await page.evaluate(() => {
    const target = window.__app.picker.view.currentTargets.find(t => t.baseId === 'tranquility');
    return { x: target.x / innerWidth, y: target.y / innerHeight };
  });
  let time = 100000;
  async function feed(pose, centers, strict = false, raw = false) {
    await page.evaluate(({ pose, centers, time, strict, raw }) => {
      const app = window.__app;
      for (const center of centers) {
        app.gestures.ui = { pose, action: null, pointer: pose === 'point' ? center : null, hoverId: null, progress: 0 };
        app.gestures.lastObs = {
          pose, center, thumbsUp: raw, boardingThumb: strict,
          indexTip: { x: .15 + .7 * center.x, y: .15 + .7 * center.y },
          fingers: { thumb: false, index: pose !== 'fist', middle: pose === 'palm', ring: pose === 'palm', pinky: pose === 'palm' },
        };
        time += 50;
        app.trackingFrame(time);
      }
    }, { pose, centers, time, strict, raw });
    time += centers.length * 50;
  }
  // A hand gets immediate visual feedback even without a confirmed point.
  await feed('palm', Array(14).fill(pointer));
  await page.locator('#pointer').waitFor();
  assert.equal(await page.evaluate(() => window.__app.picker.logic.hover), null);
  assert.equal(await page.evaluate(() => window.__app.flow.preview), 'jezero');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await feed('palm', [{x:.81, y:.27}]);
  await page.waitForFunction(() => {
    const rect = document.querySelector('#pointer svg').getBoundingClientRect();
    return Math.abs(rect.x + rect.width/2 - innerWidth * .81) < 2 && Math.abs(rect.y + rect.height/2 - innerHeight * .27) < 2;
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // A stale smoothed engine cursor must not delay a fresh observed fingertip.
  await page.evaluate(({ pointer, time }) => {
    const app = window.__app;
    app.gestures.ui = {pose:'point',action:null,pointer:{x:.9,y:.1},hoverId:null,progress:0};
    app.gestures.lastObs = {pose:'point',center:pointer,thumbsUp:false,
      indexTip:{x:.15+.7*pointer.x,y:.15+.7*pointer.y},
      fingers:{thumb:false,index:true,middle:false,ring:false,pinky:false}};
    app.trackingFrame(time);
  }, { pointer, time });
  assert.equal(await page.evaluate(() => window.__app.picker.logic.hover), 'tranquility');
  // A transient raw-pose mismatch must not undo the progress or the visual pull.
  const edge = { ...pointer, x: pointer.x + .018 };
  await feed('point', Array(8).fill(edge));
  const cursor = page.locator('#pointer[data-atlas-state="scanning"]');
  await cursor.waitFor();
  const before = await cursor.boundingBox();
  await page.evaluate(t => {
    const app = window.__app;
    app.gestures.lastObs.pose = 'none';
    app.trackingFrame(t);
  }, time + 50);
  time += 50;
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  assert.deepEqual(await cursor.boundingBox(), before);
  await feed('point', [edge]);
  // A detector stall must not book the planet on the first frame back.
  time += 165;
  await feed('point', [edge]);
  assert.equal(await page.evaluate(() => window.__app.picker.logic.focusProgress), 0);
  assert.equal(await page.evaluate(() => window.__app.flow.preview), 'jezero');
  // The hand stops off-centre, then curls above another planet.
  await feed('point', Array(13).fill({ ...pointer, x: pointer.x + .018 }));
  await page.locator('.sl-world[data-world="moon"][aria-pressed="true"]').waitFor();
  const locked = page.locator('.sl-world.is-scanned[data-world="moon"]');
  await locked.waitFor();
  const halo = () => locked.evaluate(el => {
    const ring = getComputedStyle(el, '::before');
    return [ring.borderTopWidth, ring.opacity, getComputedStyle(el, '::after').animationName];
  });
  assert.deepEqual(await halo(), ['2px', '1', 'none']);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  assert.deepEqual(await halo(), ['2px', '1', 'sl-scan-pulse']);
  const checkLock = async state => {
    await page.locator('#pointer[data-atlas-state="' + state + '"]').waitFor({timeout:5000});
    await page.waitForFunction(({x,y}) => {
      const box = document.querySelector('#pointer svg').getBoundingClientRect();
      return Math.abs(box.x + box.width/2 - innerWidth*x) < 2 && Math.abs(box.y + box.height/2 - innerHeight*y) < 2;
    }, pointer, {timeout: 5000});
  };
  await checkLock('locked');
  const other = { x: .49, y: .45 };
  await feed('fist', Array(5).fill(other));
  await checkLock('fist');
  assert.equal(await page.evaluate(() => window.__app.flow.screen), 'select');
  await feed('fist', Array(4).fill(other));
  await page.locator('.picker-card[data-screen="confirm"]').waitFor();
  assert.equal(await page.evaluate(() => window.__app.flow.confirmed), 'tranquility');
  assert.deepEqual(await page.evaluate(() => window.departures), [{ target: 'moon', worlds: 9, route: true, inert: true }]);
  // Stationary palm arms the pass. A wave must still cancel during a partial hold.
  await page.evaluate(() => { window.__app.state.status = {kind:'tracking', delegate:'GPU'}; });
  const repeats = n => Array(n).fill(other);
  await feed('fist', repeats(25), true, true);
  const ring = page.locator('.picker-confirm[data-hand-launch]');
  await ring.waitFor();
  await page.locator('.sl-preflight[data-ready="false"]').waitFor();
  assert.equal(await page.locator('#boarding-debug').count(), 0);
  await feed('palm', repeats(5));
  await page.locator('.sl-preflight[data-ready="true"]').waitFor();
  await feed('fist', repeats(25), false, true);
  assert.equal(await page.evaluate(() => window.__app.picker.logic.confirmProgress), 0);
  await feed('fist', repeats(9), true);
  await page.waitForFunction(() => document.querySelector('.picker-card').style.getPropertyValue('--charge') === '0.5');
  const meter = await ring.evaluate(el => {
    const style = getComputedStyle(el,'::after');
    return [style.backgroundImage, style.animationName, style.display];
  });
  assert.match(meter[0], /conic-gradient/);
  assert.equal(meter[1], 'none');
  assert.notEqual(meter[2], 'none');
  await feed('fist', repeats(1));
  await page.waitForFunction(() => document.querySelector('.picker-card').style.getPropertyValue('--charge') === '0');
  await feed('fist', repeats(16), true);
  assert.equal(await page.evaluate(() => window.__app.flow.screen), 'confirm');
  await feed('palm', [0.2, 0.3, 0.4, 0.53, 0.64].map(x => ({ x, y: 0.5 })));
  await page.locator('button.sl-world').first().waitFor();
  assert.equal(await page.evaluate(() => window.__app.flow.screen), 'select');
  assert.equal(await page.locator('.sl-departure').count(), 0);
  assert.equal(await page.locator('.sl-world.is-scanned').count(), 0);
  assert.equal(await page.evaluate(() => !!window.__app.mission.countdown), false);
  assert.deepEqual(await page.evaluate(() => window.cues.notes.splice(0)), [660, 554, 830, 660, 440], 'scan, lock, back');
  await page.locator('.sl-world[data-world="mars"]').click();
  await page.locator('.sl-book').click();
  await page.locator('.sl-preflight[data-ready="false"]').waitFor();
  await page.evaluate(() => window.cues.notes.splice(0));
  await feed('palm', repeats(5));
  await feed('fist', repeats(17), true);
  assert.equal(await page.evaluate(() => window.__app.modes.mode), 'launch');
  assert.deepEqual(await page.evaluate(() => window.cues.notes), [440, 660, 880], 'launch chord');
}

test('Redmi cadence: Mars booking waits for a palm and a full 328 ms cadence thumb hold', async t => {
  const context = await browser.newContext({
    viewport: {width: 392, height: 784}, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Redmi 12 5G) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36',
  });
  t.after(() => context.close());
  await context.addInitScript(() => {
    localStorage.setItem('gse.quality', 'low');
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('no camera', 'NotAllowedError'); };
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(60000);
  await page.goto(url + '?base=tanegashima&flight=SL-226&lang=en');
  await page.locator('button.sl-world').first().waitFor();
  const result = await page.evaluate(() => {
    const app = window.__app;
    const target = app.picker.view.currentTargets.find(t => t.baseId === 'jezero');
    const center = {x: target.x / innerWidth, y: target.y / innerHeight};
    let time = 100000;
    const sample = (pose, gap) => {
      time += gap;
      const point = pose === 'point';
      app.gestures.ui = {pose, action: null, pointer: point ? center : null, hoverId: null, progress: 0};
      app.gestures.lastObs = {
        pose, center, thumbsUp: false, boardingThumb: false,
        indexTip: point ? {x: .15 + .7 * center.x, y: .15 + .7 * center.y} : {x: .8, y: .85},
        fingers: {thumb: false, index: point, middle: false, ring: false, pinky: false},
      };
      app.trackingFrame(time);
    };
    for (const gap of [185, 232, 229, 168, 180, 164, 232, 328, 232, 260, 232, 232]) sample('point', gap);
    const locked = app.picker.logic.scanned;
    const visible = !!app.picker.logic.cursorAt(time + 210, innerWidth, innerHeight);
    for (const gap of [232, 250, 328, 232, 232, 232, 232]) sample('fist', gap);
    return {locked, visible, countdown: !!app.mission.countdown};
  });
  assert.deepEqual(result, {locked: true, visible: true, countdown: false});
  const card = page.locator('.picker-card[data-screen="confirm"]');
  await card.waitFor();
  assert.equal(await card.locator('.picker-flight').textContent(), 'SL-226');
  assert.match(await card.innerText(), /Jezero/i);
  assert.equal(await page.evaluate(() => !!window.__app.mission.countdown), false);
  await page.locator('.sl-preflight').waitFor();
  const launch = await page.evaluate(() => {
    const app = window.__app;
    app.state.status = {kind: 'tracking', delegate: 'GPU'};
    let time = 110000;
    function feed(pose, count) {
      for (let n = 0; n < count; n++) {
        const thumb = pose === 'fist';
        app.gestures.ui = {pose, action: null, pointer: null, hoverId: null, progress: 0};
        app.gestures.lastObs = {
          pose, center: {x: .5, y: .5}, thumbsUp: thumb, boardingThumb: thumb,
          fingers: {thumb, index: !thumb, middle: !thumb, ring: !thumb, pinky: !thumb},
        };
        time += 328;
        app.trackingFrame(time);
      }
      return app.modes.mode;
    }
    const beforePalm = feed('fist', 12);
    feed('palm', 4);
    const partial = feed('fist', 8);
    const progress = app.picker.logic.confirmProgress;
    return {beforePalm, partial, progress, after: feed('fist', 1)};
  });
  assert.deepEqual(launch, {beforePalm: 'baseView', partial: 'baseView', progress: .875, after: 'launch'});
  assert.deepEqual(errors, []);
});
