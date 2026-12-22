// The screens that need no camera, a recorded video, and working without a connection.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, launch, serve } from '../../tools/browser.mjs';
import { IPHONE_UPRIGHT, openApp, simulate } from './fake-phone.mjs';

let site, browser;
before(async () => { [site, browser] = await Promise.all([serve(), launch()]); });
after(async () => { await browser.close(); site.close(); });

const OLD = [ // as the version before this one saved them, and as the first one did
  { id: 'old-3', startedAt: '2026-02-01T09:00:00.000Z', athletes: 3, jumps: [
    { at: 1, athlete: 2, heightM: 0.41, lowM: 0.39, highM: 0.43, flightTime: 0.578, confidence: 'high', notes: ['a note'], offsetM: 0.05 },
    { at: 2, athlete: 0, heightM: 0.35, flightTime: 0.534, confidence: 'low', notes: [] }] },
  { id: 'old-1', startedAt: '2025-11-01T09:00:00.000Z', jumps: [{ heightM: 0.3, flightTime: 0.495, confidence: 'medium' }] },
];

test('sessions from earlier versions open, can be named, and then have a history', async () => {
  const { page, problems } = await openApp(browser, site.url, { device: IPHONE_UPRIGHT, storage: { 'jump-height-sessions': OLD } });
  await page.click('a[href="#/history"]');
  assert.equal(await page.$$eval('.list a', (e) => e.length), 2);
  await page.click('.list li:nth-child(1) a');
  assert.deepEqual(await page.$$eval('.lane', (els) => els.map((l) => [...l.querySelectorAll('.tile-num')].map((n) => n.firstChild.textContent).join())), ['35.0', '', '46.0']);
  assert.equal(await page.$$eval('.tile .mark', (e) => e.length), 1); // the low-confidence one
  await page.fill('[data-name="2"]', "Test <b>O'C</b>");
  await page.press('[data-name="2"]', 'Enter');
  await page.goBack();
  assert.equal(await page.textContent('.people b'), "Test <b>O'C</b>"); // shown as typed, never as markup
  await page.click('.people a');
  assert.match(await page.textContent('.chart-read'), /One session so far/);
  await page.goBack();
  await page.goBack();
  await page.waitForSelector('#start');
  // Inches everywhere once chosen.
  await page.click('#settings');
  await page.click('[data-set="unit"][data-value="in"]');
  await page.click('[data-close]');
  await page.click('a[href="#/history"]');
  assert.match(await page.textContent('.people .figure'), /18\.1Best, in/);
  assert.deepEqual(problems, []);
});

test('naming one athlete after another: the tap that ends one name starts the next', async () => {
  const { page, problems } = await openApp(browser, site.url, { device: IPHONE_UPRIGHT, storage: { 'jump-height-sessions': OLD } });
  await page.evaluate(() => { history.pushState({ at: '#/review/old-3' }, ''); dispatchEvent(new PopStateEvent('popstate')); });
  await page.click('[data-name="0"]');
  await page.keyboard.type('Test A');
  await page.click('[data-name="2"]');
  await page.keyboard.type('Test C');
  await page.click('[data-jump]'); // straight from typing to a jump
  await page.waitForSelector('dialog[open]');
  assert.match(await page.textContent('dialog h2'), /Test A, jump 1/);
  await page.click('[data-close]');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage['jump-height-sessions'])[0].names), ['Test A', '', 'Test C']);
  await page.click('#undo');
  assert.deepEqual([await page.inputValue('[data-name="0"]'), await page.inputValue('[data-name="2"]')], ['Test A', '']);
  // A deleted session is gone, also for the back gesture.
  await page.click('#delete');
  await page.click('#delete');
  await page.waitForSelector('#start');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage['jump-height-sessions']).length), 1);
  assert.deepEqual(problems, []);
});

test('reading a video can be cancelled', async () => {
  const { page } = await openApp(browser, site.url, { sim: simulate('front, at the same time', { seed: 5 }) });
  await page.setInputFiles('#file', fileURLToPath(new URL('../fixtures/blank-30fps.webm', import.meta.url)));
  await page.waitForFunction(() => /Reading the video/.test(document.querySelector('#camera-note').textContent));
  await page.click('#camera-go');
  await page.waitForSelector('#start');
  assert.equal(await page.$eval('#camera', (e) => e.hidden), true);
});

test('controls are large enough for a thumb, and no page scrolls sideways', async () => {
  const { page } = await openApp(browser, site.url, { device: IPHONE_UPRIGHT, storage: { 'jump-height-sessions': OLD } });
  const check = async (name) => {
    const small = await page.$$eval('button, a, input:not([type=file])', (els) => els.filter((e) => e.offsetParent && !e.closest('[hidden]')).map((e) => [e.textContent.trim() || e.getAttribute('aria-label') || e.id, e.getBoundingClientRect()]).filter(([, r]) => r.height < 40 || r.width < 40).map(([n, r]) => `${n} ${Math.round(r.width)}x${Math.round(r.height)}`));
    assert.deepEqual(small, [], name);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} scrolls sideways`);
  };
  await check('home');
  await page.click('#settings');
  await check('settings');
  await page.click('[data-close]');
  await page.click('a[href="#/history"]');
  await check('history');
  await page.click('.list li:nth-child(1) a');
  await check('review');
  await page.click('[data-jump]');
  await check('jump');
});

test('a recorded video is read frame by frame and lands in the review', async () => {
  const sim = simulate('front, at the same time', { seed: 5 });
  const { page, problems } = await openApp(browser, site.url, { sim, tilt: null });
  await page.setInputFiles('#file', fileURLToPath(new URL('../fixtures/blank-30fps.webm', import.meta.url)));
  await page.waitForSelector('.lanes', { timeout: 60000 });
  const got = await page.$$eval('.lane', (els) => els.map((l) => [...l.querySelectorAll('.tile-num')].map((n) => parseFloat(n.firstChild.textContent))));
  [0, 1, 2].forEach((a) => { // a video is not mirrored
    const real = sim.truth.filter((j) => j.athlete === a).map((j) => 100 * j.heightM);
    assert.equal(got[a].length, real.length, `athlete ${a + 1}`);
    real.forEach((h, i) => assert.ok(Math.abs(got[a][i] - h) < 4, `${got[a][i]} for ${h.toFixed(1)}`));
  });
  await page.waitForFunction(() => document.querySelectorAll('.tile.pictured').length === 3);
  assert.deepEqual(problems, []);
});

test('works offline once opened, pose model included; an update waits for the home screen', async () => {
  // The site as it is published: a copy with the service worker stamped.
  const dir = mkdtempSync(join(tmpdir(), 'jump-site-'));
  for (const f of ['index.html', 'app.css', 'sw.js', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'src', 'vendor']) cpSync(join(ROOT, f), join(dir, f), { recursive: true });
  const sw = readFileSync(join(ROOT, 'sw.js'), 'utf8'), stamp = (v) => writeFileSync(join(dir, 'sw.js'), sw.replace("BUILD = 'dev'", `BUILD = '${v}'`));
  stamp('one');
  const published = await serve({}, 0, dir), context = await browser.newContext(), page = await context.newPage();
  try {
    await page.goto(published.url);
    for (let k = 0; k < 100 && await page.evaluate(async () => (await (await caches.open('jump-height-mediapipe-0.10.14')).keys()).length) < 4; k++) await page.waitForTimeout(200);
    await context.setOffline(true);
    await page.reload();
    await page.waitForSelector('#start');
    assert.equal(await page.evaluate(() => document.fonts.load('700 20px "Barlow Condensed"').then((f) => f.length)), 1);
    const delegate = await page.evaluate(async () => (await (await import('./src/model.js')).loadModel(3)).delegate); // the real model
    assert.ok(delegate);
    await context.setOffline(false);
    // A new version: picked up on the home screen, all files at once, the old copy removed.
    writeFileSync(join(dir, 'src/ui/home.js'), readFileSync(join(dir, 'src/ui/home.js'), 'utf8').replace('Start camera', 'Start camera now'));
    stamp('two');
    await page.reload();
    await page.waitForFunction(() => document.querySelector('#start')?.textContent === 'Start camera now', null, { timeout: 20000 });
    assert.deepEqual(await page.evaluate(async () => (await caches.keys()).sort()), ['jump-height-app-two', 'jump-height-mediapipe-0.10.14']);
  } finally { await context.close(); published.close(); rmSync(dir, { recursive: true }); }
});
