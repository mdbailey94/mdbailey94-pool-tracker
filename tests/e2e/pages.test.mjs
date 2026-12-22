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
  assert.equal(await page.$$eval('.list a', (e) => e.filter((a) => a.offsetParent).length), 2);
  await page.click('.sessions .list li:nth-child(1) a');
  assert.deepEqual(await page.$$eval('.lane', (els) => els.map((l) => [...l.querySelectorAll('.tile-num')].map((n) => n.firstChild.textContent).join())), ['35.0', '', '46.0']);
  assert.equal(await page.$$eval('.tile .mark', (e) => e.length), 1); // the low-confidence one
  await page.click('[data-lane="2"]');
  await page.fill('[data-name="2"]', "Test <b>O'C</b>");
  await page.press('[data-name="2"]', 'Enter'); // the last one: that closes it
  await page.waitForSelector('dialog[open]', { state: 'detached' });
  assert.match(await page.textContent('.lane:nth-child(3) .lane-name'), /Test <b>O'C<\/b>/);
  await page.goBack();
  await page.click('[data-list="people"]');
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
  await page.click('[data-lane="0"]');
  assert.equal(await page.evaluate(() => document.activeElement.dataset.name), '0'); // ready to type: there are no names to choose from
  await page.keyboard.type('Test A');
  await page.click('[data-name="2"]');
  await page.keyboard.type('Test C');
  await page.click('dialog [data-close]'); // straight from typing
  await page.click('[data-jump]');
  await page.waitForSelector('dialog.leaving', { state: 'detached' });
  assert.match(await page.textContent('dialog h2'), /Test A, jump 1/);
  await page.click('[data-close]');
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage['jump-height-sessions'])[0].names), ['Test A', '', 'Test C']);
  await page.click('#undo');
  assert.deepEqual(await page.$$eval('.lane-name', (e) => e.map((n) => n.textContent.trim())), ['Test A', 'Add name', 'Add name']);
  // A deleted session is gone, also for the back gesture.
  await page.click('#delete');
  await page.click('#delete');
  await page.waitForSelector('#start');
  assert.equal(await page.evaluate(() => JSON.parse(localStorage['jump-height-sessions']).length), 1);
  assert.deepEqual(problems, []);
});

const jump = (id, athlete, heightM, flags = []) => ({ id, athlete, heightM, lowM: heightM - 0.02, highM: heightM + 0.02, flightTime: 0.5, confidence: flags.length ? 'low' : 'high', flags });
const team = (id, daysAgo, names, jumps) => ({ id, startedAt: new Date(Date.UTC(2026, 5, 20, 12) - daysAgo * 864e5).toISOString(), athletes: 3, names, jumps });
const kept = (page, i = 0) => page.evaluate((k) => JSON.parse(localStorage['jump-height-sessions'])[k], i);

test('a team that has jumped before is named without typing', async () => {
  const list = [team('new', 0, ['', '', ''], [0, 1, 2].map((a) => jump(`n${a}`, a, 0.4))), team('last', 2, ['Test A', 'Test B', 'Test C'], [0, 1, 2].map((a) => jump(`l${a}`, a, 0.4))), team('older', 9, ['Test D', '', ''], [jump('o', 0, 0.3)])];
  const { page, problems } = await openApp(browser, site.url, { device: IPHONE_UPRIGHT, storage: { 'jump-height-sessions': list } });
  await page.click('a[href="#/history"]');
  await page.click('[data-list="sessions"]');
  await page.click('a[href="#/review/new"]');
  // One by one: a tap names an athlete and goes on to the next. No name is offered twice.
  await page.click('[data-lane="1"]');
  assert.equal(await page.evaluate(() => document.activeElement.tagName === 'INPUT'), false); // no keyboard over them
  await page.click('[data-pick="Test D"]');
  assert.equal(await page.$('[data-pick="Test D"]'), null);
  await page.click('[data-pick="Test A"]');
  await page.click('dialog [data-close]');
  assert.deepEqual((await kept(page)).names, ['', 'Test D', 'Test A']);
  await page.click('#toast button'); // the message says what was undone, and offers the one before
  assert.match(await page.textContent('#toast'), /^Undone/);
  await page.click('#toast button');
  assert.equal(await page.$eval('#undo', (b) => b.hidden), true);
  assert.deepEqual((await kept(page)).names, ['', '', '']);
  // All at once.
  await page.click('[data-lane="0"]');
  await page.click('[data-team]');
  await page.click('dialog [data-close]');
  assert.deepEqual((await kept(page)).names, ['Test A', 'Test B', 'Test C']);
  // Typing narrows them down.
  await page.click('[data-lane="0"]');
  await page.keyboard.type('test d'); // over the name that is there
  assert.deepEqual(await page.$$eval('dialog[open] [data-pick]', (e) => e.map((b) => b.dataset.pick)), ['Test D']);
  await page.click('dialog[open] [data-pick]');
  await page.click('dialog [data-close]');
  assert.equal((await kept(page)).names[0], 'Test D');
  assert.deepEqual(problems, []);
});

test('jumps to be checked are gone through one after the other, and each answer can be taken back', async () => {
  const list = [team('s', 0, ['Test A', 'Test B', ''], [jump('a', 0, 0.4, ['identity']), jump('b', 1, 0.41), jump('c', 1, 0.42, ['identity']), jump('d', 2, 0.43, ['identity'])])];
  const { page, problems } = await openApp(browser, site.url, { device: IPHONE_UPRIGHT, storage: { 'jump-height-sessions': list } });
  await page.click('a[href="#/history"]');
  await page.click('[data-list="sessions"]');
  await page.click('a[href="#/review/s"]');
  assert.match(await page.textContent('#check'), /Check 3 jumps/);
  await page.click('#check');
  const at = () => page.textContent('dialog h2 small');
  assert.match(await at(), /check 1 of 3/);
  await page.click('[data-keep]');
  assert.match(await at(), /check 2 of 3/);
  await page.click('[data-undo]');
  assert.match(await at(), /check 1 of 3/);
  assert.match(await page.textContent('#check'), /Check 3 jumps/);
  await page.click('[data-keep]');
  await page.click('[data-move="0"]');
  assert.match(await at(), /check 3 of 3/);
  await page.click('[data-remove]');
  await page.waitForSelector('dialog[open]', { state: 'detached' });
  assert.equal(await page.$('#check'), null);
  assert.deepEqual((await kept(page)).jumps.map((j) => [j.id, j.athlete, Boolean(j.checked)]), [['a', 0, true], ['b', 1, false], ['c', 0, true]]);
  await page.click('#toast button'); // the last one, from the message
  assert.equal((await kept(page)).jumps.length, 4);
  assert.deepEqual(problems, []);
});

test('history finds a name or a date, and back goes where you came from', async () => {
  const list = Array.from({ length: 30 }, (_, i) => team(`s${i}`, i * 5, i === 17 ? ['Test Q', '', ''] : ['Test A', 'Test B', ''], [jump(`x${i}`, 0, 0.4), jump(`y${i}`, 1, 0.42)]));
  const { page, problems } = await openApp(browser, site.url, { device: IPHONE_UPRIGHT, storage: { 'jump-height-sessions': list } });
  await page.click('a[href="#/history"]');
  await page.click('[data-list="sessions"]');
  const rows = () => page.$$eval('[data-find]', (e) => e.filter((r) => r.offsetParent).length);
  assert.equal(await rows(), 30);
  await page.fill('.search input', 'test q');
  assert.equal(await rows(), 1);
  await page.fill('.search input', 'zz');
  assert.match(await page.textContent('.nothing'), /Nothing found/);
  await page.fill('.search input', 'april');
  const april = await rows();
  assert.ok(april >= 5 && april <= 7, `${april} in April`);
  // Into a session and back: the same list, still searched.
  await page.click('.sessions li:not([hidden]) a');
  await page.waitForSelector('.lanes');
  await page.click('.top a');
  await page.waitForSelector('.history');
  assert.equal(await rows(), april);
  // From an athlete to a session, and back to the athlete, not to home.
  await page.fill('.search input', '');
  await page.click('[data-list="people"]');
  await page.click('.people a');
  await page.waitForSelector('#chart svg');
  await page.click('.person .sessions a');
  await page.waitForSelector('.lanes');
  await page.click('.top a');
  await page.waitForSelector('#chart svg');
  await page.click('.top a');
  await page.waitForSelector('.history');
  await page.click('.top a');
  await page.waitForSelector('#start');
  assert.deepEqual(problems, []);
});

test('the chart marks the best that counts, and shows every jump of a long first session', async () => {
  const jump = (heightM, confidence = 'high') => ({ athlete: 0, heightM, flightTime: 0.5, confidence, flags: [] });
  const session = (id, day, name, jumps) => ({ id, startedAt: `2026-03-0${day}T10:00:00.000Z`, athletes: 1, names: [name], jumps });
  const { page, problems } = await openApp(browser, site.url, { device: IPHONE_UPRIGHT, storage: { 'jump-height-sessions': [
    session('s1', 1, 'Test A', [jump(0.55)]), session('s2', 2, 'Test A', [jump(0.9, 'low')]),
    session('s3', 3, 'Test B', Array.from({ length: 80 }, (_, i) => jump(0.3 + i / 1000)))] } });
  const open = async (name) => {
    await page.evaluate((at) => { history.pushState({ at }, ''); dispatchEvent(new PopStateEvent('popstate')); }, `#/athlete/${encodeURIComponent(name)}`);
    await page.waitForSelector('#chart svg');
  };
  await open('test a');
  assert.equal(await page.textContent('#chart .value'), 'Best 55.0');
  await open('test b');
  assert.deepEqual(await page.$$eval('#chart rect', (e) => [e.length, e.every((r) => r.width.baseVal.value > 1)]), [80, true]);
  assert.deepEqual(problems, []);
});

test('storage that is full is said, and the session can still be saved once there is room', async () => {
  const { page } = await openApp(browser, site.url, { device: IPHONE_UPRIGHT, storage: { 'jump-height-sessions': OLD } });
  await page.click('a[href="#/history"]');
  await page.click('.sessions .list li:nth-child(1) a');
  await page.evaluate(() => { window.__setItem = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError'); }; });
  await page.click('[data-jump]');
  await page.click('[data-move="1"]');
  assert.match(await page.textContent('.error'), /not saved/);
  await page.evaluate(() => { Storage.prototype.setItem = window.__setItem; });
  await page.click('#again');
  assert.equal(await page.$('.error'), null);
  assert.equal((await kept(page)).jumps.filter((j) => j.athlete === 1).length, 1);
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
    const small = await page.$$eval('button, a, input:not([type=file])', (els) => els.filter((e) => e.offsetParent && !e.closest('[hidden]')).map((e) => [e.textContent.trim() || e.getAttribute('aria-label') || e.id, e.getBoundingClientRect()]).filter(([, r]) => r.height < 47.9 || r.width < 47.9).map(([n, r]) => `${n} ${Math.round(r.width)}x${Math.round(r.height)}`));
    assert.deepEqual(small, [], name);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} scrolls sideways`);
  };
  await check('home');
  await page.click('#settings');
  await check('settings');
  await page.click('[data-close]');
  await page.click('a[href="#/history"]');
  await check('history');
  await page.click('.sessions .list li:nth-child(1) a');
  await check('review');
  await page.click('[data-jump]');
  await check('jump');
  await page.click('[data-close]');
  await page.click('#check');
  await check('checks');
  await page.click('dialog [data-close]');
  await page.click('[data-lane="1"]');
  await check('names');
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
