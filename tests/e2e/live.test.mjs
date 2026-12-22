// A whole session, from opening the app to the CSV, with three simulated athletes.

import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { launch, serve } from '../../tools/browser.mjs';
import { IPHONE, IPHONE_UPRIGHT, openApp, setTilt, simulate } from './fake-phone.mjs';

let site, browser;
before(async () => { [site, browser] = await Promise.all([serve(), launch()]); });
after(async () => { await browser.close(); site.close(); });

const stage = (page, name, timeout = 15000) => page.waitForFunction((n) => document.querySelector('#camera').dataset.stage === n, name, { timeout });
const live = (page) => page.evaluate(async () => (await import('./src/ui/camera.js')).inspect());
const counted = (page, n, timeout) => page.waitForFunction((want) => [...document.querySelectorAll('.slab-count')].reduce((s, e) => s + (parseInt(e.textContent, 10) || 0), 0) >= want, n, { timeout });
// Finish asks first, and does not take the second half of a double tap for an answer.
async function finish(page) {
  await page.click('#camera-go');
  assert.equal(await page.textContent('#camera-go'), 'Keep going');
  await page.waitForTimeout(350);
  await page.click('#camera-end');
  await page.waitForSelector('.lanes');
}
// The front camera shows a mirror image, so the simulator's athletes come out right to left.
const seenBy = (truth, n = 3) => truth.map((j) => ({ ...j, athlete: n - 1 - j.athlete }));

test('setup turns green, starts by itself, and every jump is counted, timed and saved', async (t) => {
  const sim = simulate('front, close together (1-2 s)', { seed: 2 });
  const { page, problems } = await openApp(browser, site.url, { sim });
  await page.evaluate(() => { // when each number appears, on the scene's clock
    window.__shown = [];
    new MutationObserver((ms) => {
      if (!ms.some((m) => m.target.classList?.contains('slab-num') && m.addedNodes.length)) return;
      if (document.querySelector('.slab-num:not(.none)')) window.__shown.push((performance.now() - window.__scene.now) / 1000);
    }).observe(document.querySelector('#slabs'), { childList: true, subtree: true });
  });
  await page.click('#start');
  await page.waitForFunction(() => document.querySelector('#camera').dataset.state === 'ready');
  assert.deepEqual(await page.$$eval('.tag span', (els) => els.map((e) => e.textContent)), ['Ready', 'Ready', 'Ready']);
  await stage(page, 'live');
  await counted(page, sim.truth.length, 60000);
  await page.waitForFunction(() => /Expected error ±\d\.\d cm at (29|30|31) fps/.test(document.querySelector('#camera-note').textContent));
  const run = await live(page), truth = seenBy(sim.truth);
  // The app's own clock starts at the first frame, as the scene does.
  const jumps = run.jumps.map((j) => ({ ...j, flags: j.flags.map((code) => ({ code })) }));
  for (let a = 0; a < 3; a++) {
    const mine = jumps.filter((j) => j.athlete === a), real = truth.filter((j) => j.athlete === a);
    assert.equal(mine.length, real.length, `athlete ${a + 1}`);
    mine.forEach((j, i) => assert.ok(Math.abs(j.heightM - real[i].heightM) < 0.045 || j.confidence === 'low', `athlete ${a + 1} jump ${i + 1}: ${j.heightM} for ${real[i].heightM}`));
  }
  const shown = await page.evaluate(() => window.__shown), landings = sim.truth.map((j) => j.landingT).sort((a, b) => a - b);
  const waits = landings.map((l) => Math.min(...shown.filter((s) => s > l).map((s) => s - l))).sort((a, b) => a - b);
  t.diagnostic(`number on screen ${(1000 * waits[waits.length >> 1]).toFixed(0)} ms after landing, at most ${(1000 * waits.at(-1)).toFixed(0)} ms; camera to first measured frame ${run.startupMs} ms`);
  assert.ok(waits.at(-1) < 1, `a result took ${waits.at(-1).toFixed(2)} s`);

  // ---- Finish: straight to the review, already saved, with a picture for every jump
  await finish(page);
  assert.match(await page.evaluate(() => history.state.at), /^#\/review\//);
  await page.waitForFunction((n) => document.querySelectorAll('.tile.pictured').length === n, sim.truth.length);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage['jump-height-sessions'])[0].jumps.length), sim.truth.length);

  // ---- rename, move, delete, undo
  const name = () => page.textContent('.lane:nth-child(1) .lane-name');
  await page.click('[data-lane="0"]');
  await page.fill('[data-name="0"]', 'Test A');
  await page.click('dialog [data-close]');
  assert.equal((await name()).trim(), 'Test A');
  const lanes = () => page.$$eval('.lane', (els) => els.map((l) => l.querySelectorAll('.tile').length));
  const start = await lanes();
  await page.click('.lane:nth-child(1) .tile');
  await page.waitForFunction(() => { const c = document.querySelector('.replay:not([hidden]) canvas'); return c && c.width === 180; });
  await page.click('[data-move="1"]');
  assert.deepEqual(await lanes(), [start[0] - 1, start[1] + 1, start[2]]);
  await page.click('#toast button');
  assert.deepEqual(await lanes(), start);
  await page.click('.lane:nth-child(3) .tile');
  await page.click('[data-remove]');
  assert.deepEqual(await lanes(), [start[0], start[1], start[2] - 1]);
  await page.click('#undo');
  assert.deepEqual(await lanes(), start);

  // ---- it is all still there after closing the app
  await page.reload();
  assert.equal((await name()).trim(), 'Test A');
  assert.deepEqual(await lanes(), start);
  const [file] = await Promise.all([page.waitForEvent('download').catch(() => null), page.evaluate(() => { navigator.canShare = undefined; document.querySelector('#csv').click(); })]);
  const csv = readFileSync(await file.path(), 'utf8').trim().split('\n');
  assert.equal(csv.length, sim.truth.length + 1);
  assert.match(csv.join('\n'), /,1,Test A,/);

  // ---- history knows the athlete who was named
  await page.click('.top a');
  await page.waitForSelector('#start'); // reopened on the review: there is nothing behind it but home
  await page.click('a[href="#/history"]');
  assert.equal(await page.textContent('.people b'), 'Test A');
  await page.click('.people a');
  await page.waitForSelector('#chart svg');
  assert.deepEqual(problems, []);
});

test('everyone at once: three numbers, none held up; back ends the session on its review', async () => {
  const sim = simulate('front, at the same time', { seed: 3 });
  const { page, problems } = await openApp(browser, site.url, { sim, device: IPHONE_UPRIGHT });
  await page.click('#start');
  await page.waitForFunction(() => document.querySelectorAll('.slab-num:not(.none)').length === 3, null, { timeout: 20000 });
  const { jumps } = await live(page);
  assert.equal(new Set(jumps.map((j) => j.athlete)).size, 3);
  await page.evaluate(() => history.back());
  await page.waitForSelector('.lanes');
  assert.equal(await page.$eval('#camera', (e) => e.hidden), true);
  // More jumps can be added to the same session.
  await page.evaluate(() => { window.__scene.k = 0; window.__scene.t0 = window.__scene.now = undefined; });
  await page.click('#more');
  await counted(page, 6, 20000);
  await finish(page);
  await page.waitForFunction(() => document.querySelectorAll('.tile').length === 6);
  assert.deepEqual(problems, []);
});

test('athletes dressed alike swap places: the jump is marked to be checked, and a tap settles it', async () => {
  const sim = simulate('crossing over, same clothes', { seed: 1 });
  sim.frames.forEach((f) => { f.kit = f.who.map(() => 0); });
  const { page, problems } = await openApp(browser, site.url, { sim });
  await page.click('#start');
  await page.waitForSelector('.slab-check', { timeout: 30000 });
  await counted(page, sim.truth.length, 20000);
  await finish(page);
  const marks = () => page.$$eval('.tile .mark', (e) => e.length), first = await marks();
  assert.ok(first >= 2, `${first} marked`);
  await page.click('.tile:has(.mark)');
  assert.match(await page.textContent('.reasons'), /check who made this jump/);
  await page.click('[data-keep]');
  assert.equal(await marks(), first - 1);
  assert.deepEqual(problems, []);
});

test('says when the setup is too poor to measure, and never turns green then', async () => {
  const sim = simulate('front, one after another', { seed: 4 });
  sim.frames.forEach((f) => { f.t *= 6; }); // they stand still for a while
  const { page } = await openApp(browser, site.url, { sim, tilt: 60 });
  await page.click('#start');
  await page.waitForFunction(() => document.querySelector('#camera').dataset.state === 'poor');
  assert.match(await page.textContent('#problem'), /Stand the phone up more.*leans back too far to measure/);
  await page.waitForFunction(() => { const e = document.querySelector('#problem'), r = e.getBoundingClientRect(); return e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) && r.width === innerWidth && r.top === 0; }, null, { timeout: 3000 }); // over everything, all the way across
  assert.equal(await page.textContent('#camera-go'), 'Start anyway');
  await page.waitForTimeout(2000);
  assert.equal(await page.$eval('#camera', (e) => e.dataset.stage), 'setup');
  await setTilt(page, 14); // put right
  await page.waitForFunction(() => !document.querySelector('#problem').textContent);
  await stage(page, 'live');
});

test('settings changed while the camera is starting take effect; replays off keeps no pictures', async () => {
  const sim = simulate('front, at the same time', { seed: 3 });
  const { page, problems } = await openApp(browser, site.url, { sim });
  await page.evaluate(() => { // a camera that takes its time
    const open = navigator.mediaDevices.getUserMedia;
    navigator.mediaDevices.getUserMedia = async (c) => { (window.__asked ??= []).push(c.video.facingMode?.ideal); await new Promise((ok) => { setTimeout(ok, 2500); }); return open(c); };
  });
  await page.click('#start');
  await page.click('#camera-settings');
  await page.click('[data-set="facing"][data-value="environment"]');
  await page.click('[data-set="replays"][data-value="false"]');
  await page.click('[data-close]');
  await counted(page, 3, 20000);
  assert.deepEqual(await page.evaluate(() => window.__asked), ['user', 'environment']);
  await finish(page);
  await page.waitForTimeout(500);
  assert.equal(await page.$$eval('.tile.pictured', (e) => e.length), 0);
  assert.deepEqual(problems, []);
});

test('tracking that breaks is reported, and starting again works', async () => {
  const sim = simulate('front, at the same time', { seed: 3 });
  const { page } = await openApp(browser, site.url, { sim });
  await page.evaluate(() => { window.__breakModel = true; });
  await page.click('#start');
  await page.waitForSelector('.error');
  assert.match(await page.textContent('.error'), /Tracking stopped/);
  await page.click('#start');
  await counted(page, 3, 20000);
});

test('an empty room says where to put the phone; a blocked camera says what to do', async () => {
  const { page } = await openApp(browser, site.url, {});
  await page.click('#start');
  await page.waitForFunction(() => /Prop the phone low/.test(document.querySelector('#camera-note').textContent));
  assert.deepEqual(await page.$$eval('.tag span', (els) => els.map((e) => e.textContent)), ['Step in', 'Step in', 'Step in']);
  assert.ok(await page.$('#guide svg')); // and shows it
  await page.evaluate(() => history.back());
  await page.waitForSelector('#start');
  await page.evaluate(() => { window.__noCamera = 'NotAllowedError'; });
  await page.click('#start');
  assert.match(await page.textContent('.error'), /camera is blocked/);
  assert.equal(await page.$$eval('.error li', (e) => e.length), 3); // step by step
});

test('Live says which number is the newest and what came before it; Finish is hard to do by accident', async () => {
  const sim = simulate('front, one after another', { seed: 4 });
  const { page, problems } = await openApp(browser, site.url, { sim });
  await page.evaluate(() => { // what is on the slabs whenever a number has been put up, and whether the curtain went up before it
    window.__seen = [];
    let air = 0;
    new MutationObserver((ms) => {
      if (ms.some((m) => m.attributeName === 'class' && m.target.classList.contains('air'))) air++;
      if (!ms.some((m) => m.target.classList?.contains('slab-num') && m.addedNodes.length) || !document.querySelector('.slab-num:not(.none)')) return;
      const all = [...document.querySelectorAll('.slab')], text = (s, q) => s.querySelector(q).textContent;
      window.__seen.push({ air, latest: all.map((s) => s.classList.contains('latest')), rows: all.map((s) => ({ num: text(s, '.slab-num'), before: text(s, '.slab-before'), count: text(s, '.slab-count') })) });
    }).observe(document.querySelector('#slabs'), { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  });
  await page.click('#start');
  await counted(page, 2, 40000);

  // One tap, or two in the same place, ends nothing, and jumps go on being counted.
  await page.evaluate(() => { document.querySelector('#camera-go').click(); document.querySelector('#camera-end').click(); }); // the second too soon to be meant
  assert.deepEqual(await page.$eval('#camera', (e) => [e.dataset.stage, e.hidden]), ['live', false]);
  await counted(page, 3, 20000);
  await page.click('#camera-go'); // Keep going
  assert.deepEqual([await page.textContent('#camera-go'), await page.$eval('#camera-end', (e) => e.hidden)], ['Finish', true]);
  await counted(page, sim.truth.length, 60000);

  const seen = await page.evaluate(() => window.__seen), last = seen.at(-1), { jumps } = await live(page);
  assert.ok(last.air >= sim.truth.length, `the curtain went up ${last.air} times`);
  seen.forEach((s) => assert.equal(s.latest.filter(Boolean).length, 1));
  assert.equal(last.latest.indexOf(true), jumps.at(-1).athlete);
  const again = [0, 1, 2].filter((a) => jumps.filter((j) => j.athlete === a).length > 1);
  assert.ok(again.length > 0);
  again.forEach((a) => assert.equal(last.rows[a].before, (100 * jumps.filter((j) => j.athlete === a).at(-2).heightM).toFixed(1)));
  await finish(page);
  assert.equal(await page.$$eval('.tile', (e) => e.length), jumps.length);
  assert.deepEqual(problems, []);
});

test('a phone that fills up during the session: the review says the later jumps are not saved', async () => {
  const { page } = await openApp(browser, site.url, { sim: simulate('front, at the same time', { seed: 3 }) });
  await page.click('#start');
  await counted(page, 1, 30000);
  await page.evaluate(() => { Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  const stored = () => page.evaluate(() => JSON.parse(localStorage['jump-height-sessions'])[0].jumps.length);
  await counted(page, await stored() + 1, 30000);
  await finish(page);
  assert.ok(await stored() < await page.$$eval('.tile', (e) => e.length)); // an older copy is there
  assert.match(await page.textContent('.error'), /not saved/);
});

test('the drawing shows as many athletes as were chosen, also the second time', async () => {
  const { page } = await openApp(browser, site.url, { device: IPHONE });
  const drawn = async (n) => {
    await page.click(`.pick button:nth-child(${n})`);
    await page.click('#start');
    await page.waitForFunction(() => document.querySelector('#guide').dataset.kind === 'place');
    const picture = await page.innerHTML('#guide');
    await page.goBack();
    await page.waitForSelector('#start');
    return picture;
  };
  const three = await drawn(3), one = await drawn(1);
  assert.ok(one.length < three.length);
});
