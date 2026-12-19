// Shared addresses keep their language: what the app writes in the address bar (and in a souvenir link) opens in the
// language it was copied in, whoever opens it. A visit with no language in the link and none saved is Japanese.
//   node --test --test-concurrency=1 tests/browser/deep-link-language.test.mjs
//   npm run build; SMOKE_PREVIEW=1 node --test --test-concurrency=1 tests/browser/deep-link-language.test.mjs   # the built app
// Chromium, camera refused, a new browser profile per visitor. Everything is read from the page itself, so both builds work.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { correction, generate } from 'lean-qr';
import { chromium } from 'playwright-core';
import { createServer, preview } from 'vite';
import { warmUp } from './helpers/warmup.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const built = process.env.SMOKE_PREVIEW === '1';
let server, browser, url;
before(async () => {
  const at = { host: '127.0.0.1', port: 0 };
  server = built ? await preview({ root, logLevel: 'error', preview: at }) : await createServer({ root, logLevel: 'error', server: at });
  if (!built) await server.listen();
  url = server.resolvedUrls.local[0].replace(/\/$/, '');
  if (!built) await warmUp(chromium, url); // a built app has no cold compile
  browser = await chromium.launch({ headless: true, ...(process.platform === 'win32' ? { args: ['--use-gl=angle', '--use-angle=d3d11'] } : {}) });
});
after(async () => { await browser?.close(); await server?.close(); });

const PLANET = { query: 'body=saturn', focus: { en: 'Saturn', ja: '土星', my: 'စနေ' } };
const BASE = { query: 'base=conamara', focus: { en: 'Europa', ja: 'エウロパ', my: 'ယူရိုပါ' } };
const MOON = { query: 'base=tranquility&view=horizon', focus: { en: 'Moon', ja: '月', my: 'လ' } };
const JEZERO = { query: 'base=jezero&view=horizon', focus: { en: 'Mars', ja: '火星', my: 'အင်္ဂါ' } };
const AMERICAN = { locale: 'en-US' }, JAPANESE = { locale: 'ja-JP' };

/** Someone with their own browser profile: its locale, and the language (and anything else) the app saved there before. */
async function visit(path, { locale = 'en-US', lang, saved = {}, permissions = [], before } = {}) {
  const stored = { 'gse.quality': 'low', ...(lang ? { 'gse.lang': lang } : {}), ...saved };
  const localStorage = Object.entries(stored).map(([name, value]) => ({ name, value }));
  const context = await browser.newContext({ reducedMotion: 'reduce', locale, permissions, storageState: { cookies: [], origins: [{ origin: url, localStorage }] } });
  await context.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('test: no camera', 'NotAllowedError'); };
  });
  if (before) await context.addInitScript(before);
  const page = await context.newPage();
  page.setDefaultTimeout(45000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  let loads = 0;
  page.on('request', (r) => { if (r.isNavigationRequest() && r.frame() === page.mainFrame()) loads++; });
  await page.goto(new URL(path, url).href);
  return {
    page,
    /** Page loads and history entries so far: neither grows while the address follows the view. */
    trail: async () => ({ loads, entries: await page.evaluate(() => history.length) }),
    leave: async () => { await context.close(); assert.deepEqual(errors, []); },
  };
}
const frames = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
/** The app runs and shows this place in this language. Resolves to its address then, without the origin. */
async function showing(page, place, lang) {
  await page.waitForFunction(({ name, horizon }) => document.querySelector('#status')?.dataset.kind === 'keyboard' &&
    Object.values(name).includes(document.querySelector('#focus').textContent) && document.body.classList.contains('horizon') === horizon,
  { name: place.focus, horizon: place.query.includes('view=horizon') });
  await frames(page);
  const seen = await page.evaluate(() => ({ lang: document.documentElement.lang, focus: document.querySelector('#focus').textContent }));
  assert.deepEqual(seen, { lang, focus: place.focus[lang] }, `${place.query} at ${page.url()}`);
  return page.url().slice(url.length);
}
/** Someone using the app in `lang` opens the place and copies its address. */
async function copiedFrom(lang, place) {
  const { page, leave } = await visit(`/?utm_source=chat&${place.query}#part`, { lang });
  const address = await showing(page, place, lang);
  await leave();
  assert.equal(address, `/?utm_source=chat&${place.query}&lang=${lang}#part`); // other parameters and the fragment stay
  return address;
}
async function opensIn(lang, place, address, visitor) {
  const { page, leave } = await visit(address, visitor);
  assert.equal(await showing(page, place, lang), address);
  await leave();
}

for (const [name, place] of Object.entries({ 'a planet': PLANET, 'a base': BASE, 'Moon Explore': MOON, 'Jezero Explore': JEZERO })) {
  test(`${name}: an address copied in English opens in English, for a first visit and over a saved Japanese`, async () => {
    const address = await copiedFrom('en', place);
    for (const visitor of [AMERICAN, JAPANESE, { lang: 'ja' }]) await opensIn('en', place, address, visitor);
  });
}

for (const lang of ['ja', 'my']) {
  test(`an address copied in ${lang} opens in ${lang}, for a first visit and over a saved English`, async () => {
    for (const place of [PLANET, JEZERO]) {
      const address = await copiedFrom(lang, place);
      for (const visitor of [AMERICAN, { lang: 'en' }]) await opensIn(lang, place, address, visitor);
    }
  });
}

test('a link with no language: Japanese on a first visit, otherwise the saved language', async () => {
  for (const [visitor, lang] of [[AMERICAN, 'ja'], [JAPANESE, 'ja'], [{ lang: 'my' }, 'my'], [{ lang: 'en' }, 'en']]) {
    const { page, leave } = await visit(`/?${PLANET.query}`, visitor);
    assert.equal(await showing(page, PLANET, lang), `/?${PLANET.query}&lang=${lang}`);
    await leave();
  }
});

test('without URLSearchParams.size (Safari before 17) the address still names the view and the language', async () => {
  const { page, leave } = await visit(`/?${PLANET.query}&lang=en`, { before: () => { delete URLSearchParams.prototype.size; } });
  assert.equal(await page.evaluate(() => new URLSearchParams('a=1').size), undefined);
  assert.equal(await showing(page, PLANET, 'en'), `/?${PLANET.query}&lang=en`);
  await leave();
});

test('reload, Back and Forward keep the language and the view, with no history entries of the app’s own', async () => {
  const { page, trail, leave } = await visit(`/?${PLANET.query}&lang=en#part`);
  const address = await showing(page, PLANET, 'en');
  const start = await trail();
  // A different view: the address follows in place.
  const uranus = { query: 'body=uranus', focus: { en: 'Uranus', ja: '天王星', my: 'ယူရေးနပ်စ်' } };
  await page.keyboard.press('ArrowRight');
  assert.equal(await showing(page, uranus, 'en'), '/?body=uranus&lang=en#part');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await showing(page, PLANET, 'en'), address);
  assert.deepEqual(await trail(), start);
  await page.reload();
  assert.equal(await showing(page, PLANET, 'en'), address);
  assert.deepEqual(await trail(), { loads: start.loads + 1, entries: start.entries });
  // Another page of this site, where the saved language becomes Japanese: the address still says English.
  const other = `${url}/icons/icon.svg`;
  await page.goto(other);
  await page.evaluate(() => localStorage.setItem('gse.lang', 'ja'));
  await page.goBack();
  assert.equal(await showing(page, PLANET, 'en'), address);
  await page.goForward();
  assert.equal(page.url(), other);
  await page.goBack();
  assert.equal(await showing(page, PLANET, 'en'), address);
  assert.equal((await trail()).entries, start.entries + 1); // the other page's
  await leave();
});

for (const [name, place] of Object.entries({ 'a base': BASE, 'Moon Explore': MOON, 'Jezero Explore': JEZERO })) {
  test(`${name}: a language chosen in Settings goes in the address, in place`, async () => {
    const { page, trail, leave } = await visit(`/?utm_source=chat&${place.query}&lang=en#part`);
    await showing(page, place, 'en');
    const start = await trail();
    await page.locator('#menu').click();
    for (const lang of ['my', 'ja', 'en']) {
      await page.locator('#language').click();
      assert.equal(await showing(page, place, lang), `/?utm_source=chat&${place.query}&lang=${lang}#part`);
    }
    assert.deepEqual(await trail(), start);
    await leave();
  });
}

/** What someone who stopped at the place in Japanese has saved: a journey to continue, and that language. */
async function savedInJapanese(place) {
  const { page, leave } = await visit(`/?${place.query}`);
  await showing(page, place, 'ja');
  const id = new URLSearchParams(place.query).get('base');
  const journey = await page.waitForFunction((base) => {
    const text = localStorage.getItem('gse.mission.v1');
    return JSON.parse(text ?? 'null')?.baseId === base && text;
  }, id).then((found) => found.jsonValue());
  await leave();
  assert.equal(JSON.parse(journey).lang, 'ja');
  return { lang: 'ja', saved: { 'gse.mission.v1': journey } };
}

test('Continue keeps the language of the link, over the one the journey was saved in', async () => {
  const { page, leave } = await visit(`/?${BASE.query}&lang=en`, await savedInJapanese(BASE));
  await page.locator('#resume-mission').getByRole('button', { name: 'Continue mission' }).click();
  await page.locator('#resume-mission').waitFor({ state: 'detached' });
  assert.equal(await showing(page, BASE, 'en'), `/?${BASE.query}&lang=en`);
  await leave();
});

test('Continue keeps a language chosen while the offer waited', async () => {
  const { page, leave } = await visit(`/?${BASE.query}`, await savedInJapanese(BASE));
  await page.locator('#resume-mission').waitFor();
  await page.keyboard.press('l'); // Japanese to English
  await page.locator('#resume-mission').getByRole('button', { name: 'Continue mission' }).click();
  await page.locator('#resume-mission').waitFor({ state: 'detached' });
  assert.equal(await showing(page, BASE, 'en'), `/?${BASE.query}&lang=en`);
  await leave();
});

test('a boarding pass shared in English opens in English; a pass link from before languages still opens', async () => {
  const booking = {
    ref: 'AL-9NH92', attempt: 'language-attempt-01', traveller: { name: 'Ada', avatar: 'a2' }, from: 'cape', to: 'jezero',
    departure: 'AL216', cabin: 'suite', status: 'checkedIn', createdAt: Date.UTC(2026, 9, 30), checkedInAt: Date.UTC(2026, 9, 30, 1),
  };
  const sender = await visit('/?flags=astrolife', {
    lang: 'en', permissions: ['clipboard-read', 'clipboard-write'],
    saved: { 'gse.astrolife': JSON.stringify({ v: 1, traveller: booking.traveller, bookings: [booking] }) },
  });
  await sender.page.getByRole('button', { name: 'View booking' }).click();
  await sender.page.getByRole('button', { name: 'Copy souvenir link' }).click();
  await sender.page.getByRole('button', { name: /Copied/ }).waitFor();
  const link = await sender.page.evaluate(() => navigator.clipboard.readText());
  const drawn = await sender.page.locator('#shell .al-qr path').getAttribute('d');
  await sender.leave();
  assert.equal(link, `${url}/?flags=astrolife&lang=en#souvenir=1&ref=AL-9NH92&nick=Ada&av=a2&fl=AL216&cab=suite`);
  // The QR code is this same link (src/shell/qr.ts draws one square per dark module, inside a margin of four).
  const code = generate(link, { minCorrectionLevel: correction.M });
  let squares = '';
  for (let y = 0; y < code.size; y++) for (let x = 0; x < code.size; x++) if (code.get(x, y)) squares += `M${x + 4} ${y + 4}h1v1h-1z`;
  assert.equal(drawn, squares);

  for (const [address, visitor, lang, title] of [
    [link, JAPANESE, 'en', 'Ada’s journey to Jezero Dome'],
    [link, { lang: 'ja' }, 'en', 'Ada’s journey to Jezero Dome'],
    [link.replace('&lang=en', ''), AMERICAN, 'ja', 'Adaさんのジェゼロ・ドームへの旅'],
  ]) {
    const { page, leave } = await visit(address, visitor);
    await page.locator('#shell .al-pass[data-ref="AL-9NH92"]').waitFor();
    await frames(page);
    assert.equal(await page.locator('#shell-title').textContent(), title);
    assert.equal(await page.evaluate(() => document.documentElement.lang), lang);
    await leave();
  }
});
