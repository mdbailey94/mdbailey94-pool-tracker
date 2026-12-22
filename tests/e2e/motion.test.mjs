// How the app moves: follows the finger, can be interrupted, leaves nothing behind, and
// costs the measuring nothing.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { launch, serve } from '../../tools/browser.mjs';
import { IPHONE_UPRIGHT, openApp, simulate } from './fake-phone.mjs';

let site, browser;
before(async () => { [site, browser] = await Promise.all([serve(), launch()]); });
after(async () => { await browser.close(); site.close(); });

const jump = (athlete, heightM) => ({ athlete, heightM, lowM: heightM - 0.02, highM: heightM + 0.02, flightTime: 0.5, confidence: 'high', flags: [] });
const SESSIONS = Array.from({ length: 14 }, (_, i) => ({ id: `s${i}`, startedAt: new Date(Date.UTC(2026, 0, 20 - i)).toISOString(), athletes: 3, names: ['Test A', '', ''], jumps: [jump(0, 0.3 + i / 100), jump(0, 0.35), jump(1, 0.4), jump(2, 0.45)] }));
const open = (extra) => openApp(browser, site.url, { device: IPHONE_UPRIGHT, storage: { 'jump-height-sessions': SESSIONS }, ...extra });
const LEFT = '.page-leaving, .carried, .scrim, dialog, [inert]';
const leftovers = (page) => page.$$eval(LEFT, (els) => els.map((e) => e.className || e.tagName));

async function toReview(page) {
  await page.click('a[href="#/history"]');
  await page.click('[data-list="sessions"]');
  await page.click('a[href="#/review/s0"]');
  await page.click('.tile');
  await page.waitForFunction(() => document.querySelector('dialog').getAnimations().length === 0);
}
async function pull(page, moves) { // [distance, ms after the one before]
  const touch = await page.context().newCDPSession(page), box = await page.locator('dialog h2').boundingBox();
  const at = (y) => [{ x: box.x + 60, y: box.y + 10 + y }];
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
  for (const [y, ms] of moves) { await page.waitForTimeout(ms); await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(y) }); }
  return () => touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
const offset = (page) => page.$eval('dialog', (d) => new DOMMatrix(getComputedStyle(d).transform).m42);

test('a sheet follows the finger, springs back from a small pull, and leaves with a throw', async () => {
  const { page, problems } = await open();
  await toReview(page);
  let letGo = await pull(page, [[20, 20], [60, 20], [90, 20]]);
  assert.ok(Math.abs(await offset(page) - 90) < 2, 'stays under the finger');
  await page.waitForTimeout(150); // held still first: not a throw
  await letGo();
  await page.waitForFunction(() => document.querySelector('dialog[open]').getAnimations().length === 0);
  assert.equal(await offset(page), 0);
  // A second finger on the way does not strand it.
  const touch = await page.context().newCDPSession(page), box = await page.locator('dialog h2').boundingBox();
  const fingers = (...ys) => ys.map((y, id) => ({ x: box.x + 60 + 90 * id, y: box.y + 10 + y, id }));
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(0) });
  for (const y of [20, 60, 90]) await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(y) });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(90, 90) });
  await page.waitForTimeout(150);
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForFunction(() => document.querySelector('dialog[open]').getAnimations().length === 0);
  assert.equal(await offset(page), 0);
  letGo = await pull(page, [[30, 16], [90, 16], [170, 16], [250, 16]]);
  await letGo();
  await page.waitForFunction((s) => !document.querySelector(s), LEFT, { timeout: 2000 });
  assert.equal(await page.$$eval('.lane', (e) => e.length), 3); // still on the review
  assert.deepEqual(problems, []);
});

test('screens can be changed faster than they move, and nothing is left behind', async () => {
  const { page, problems } = await open();
  await page.evaluate(async () => {
    const tap = (s) => document.querySelector(s).click(), wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
    for (let i = 0; i < 4; i++) {
      tap('#page a[href="#/history"]'); await wait(40);
      tap('#page a[href="#/review/s1"]'); await wait(40);
      tap('#page .tile'); await wait(30);
      history.back(); await wait(60); // with the sheet open
      tap('#page a[href="#/"]'); await wait(20);
    }
  });
  await page.waitForFunction((s) => !document.querySelector(s), LEFT, { timeout: 3000 });
  assert.equal(await page.$$eval('.page', (e) => e.length), 1);
  await page.click('#start'); // and all of it still works
  await page.waitForFunction(() => !document.querySelector('#camera').hidden);
  assert.deepEqual(problems, []);
});

test('back returns to where the list was', async () => {
  const { page } = await open();
  const size = await page.evaluate(() => [innerWidth, innerHeight]), same = async () => assert.deepEqual(await page.evaluate(() => [innerWidth, innerHeight]), size, 'the phone zoomed out');
  await page.click('a[href="#/history"]');
  await same(); // while the page is still sliding in
  await page.evaluate(() => document.querySelector('[data-list="sessions"]').click());
  await page.evaluate(() => window.scrollTo(0, 400));
  await page.evaluate(() => document.querySelector('a[href="#/review/s9"]').click());
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  await page.waitForTimeout(100);
  await same();
  await page.goBack();
  await same();
  assert.equal(await page.evaluate(() => window.scrollY), 400);
});

test('the page fades out from where it was scrolled to when the camera opens', async () => {
  const long = { ...SESSIONS[0], jumps: Array.from({ length: 20 }, (_, i) => jump(0, 0.3 + i / 100)) }; // longer than the screen
  const { page } = await open({ storage: { 'jump-height-sessions': [long] } });
  await toReview(page);
  await page.click('[data-close]');
  const top = await page.evaluate(() => {
    window.scrollTo(0, 300);
    const y = window.scrollY;
    document.querySelector('#more').click();
    return [y, parseFloat(document.querySelector('.page-leaving .page').style.marginTop)];
  });
  assert.ok(top[0] > 100);
  assert.equal(top[1], -top[0]);
});

test('a phone set to less motion gets none', async () => {
  const { page, problems } = await open({ context: { reducedMotion: 'reduce' } });
  await page.click('a[href="#/history"]');
  assert.deepEqual(await leftovers(page), []);
  await page.click('[data-list="sessions"]');
  await page.click('a[href="#/review/s0"]');
  await page.click('.tile');
  await page.click('[data-move="1"]');
  assert.deepEqual(await leftovers(page), []);
  assert.deepEqual(await page.$$eval('.lane', (els) => els.map((l) => l.querySelectorAll('.tile').length)), [1, 2, 1]);
  assert.deepEqual(problems, []);
});

test('while measuring, only what the graphics chip moves by itself is moved', async () => {
  const { page } = await openApp(browser, site.url, { sim: simulate('front, at the same time', { seed: 3 }), device: IPHONE_UPRIGHT });
  await page.evaluate(() => {
    window.__moved = new Set();
    const look = () => {
      if (document.querySelector('#camera').dataset.stage === 'live') document.getAnimations().forEach((a) => a.effect.getKeyframes().forEach((k) => Object.keys(k).forEach((p) => window.__moved.add(p))));
      requestAnimationFrame(look);
    };
    look();
  });
  await page.click('#start');
  await page.waitForFunction(() => document.querySelectorAll('.slab-num:not(.none)').length === 3, null, { timeout: 20000 });
  await page.waitForTimeout(800);
  const moved = (await page.evaluate(() => [...window.__moved])).filter((p) => !['offset', 'computedOffset', 'easing', 'composite'].includes(p));
  assert.ok(moved.includes('transform'));
  // The two colours are the bar and the labels changing once, at the start.
  assert.deepEqual(moved.filter((p) => !['transform', 'transformOrigin', 'opacity', 'color', 'backgroundColor'].includes(p)), []);
});
