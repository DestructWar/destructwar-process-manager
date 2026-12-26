import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch, findBrowser } from '../scripts/lib/cdp.js';
import { start } from '../server/index.js';

const skip = findBrowser() ? false : 'no Chromium based browser';
/** @type {any} */ let browser;
/** @type {any} */ let app;
/** @type {any} */ let page;
before(async () => {
  if (skip) return;
  [browser, app] = await Promise.all([launch(), start({ sample: true })]);
  page = await browser.newPage();
  await page.goto(app.url);
  await page.waitFor("document.body.dataset.ready === 'true'");
});
after(async () => {
  await browser?.close();
  await app?.close();
});
const count = () => page.evaluate("document.querySelectorAll('.item').length");
const pick = async (/** @type {string} */ name) => {
  await page.fill('#q', name);
  await page.waitFor("document.querySelectorAll('.item').length === 1");
  await page.click('.item');
  await page.waitFor("document.querySelector('#d-mem')?.textContent");
};
test('filters by kind and text', { skip }, async () => {
  const all = await count();
  await page.click('#kind [data-value="protected"]');
  const guarded = await count();
  assert.ok(guarded > 3 && guarded < all);
  await page.click('#kind [data-value="all"]');
  await page.fill('#q', 'atlas');
  assert.equal(await count(), 1);
});
test('protected programs offer no way to close them', { skip }, async () => {
  await pick('lsass');
  assert.match(await page.evaluate("document.querySelector('#locked').textContent"), /Protected/);
  assert.equal(await page.evaluate("document.querySelectorAll('#close, #end').length"), 0);
});
test('ending asks first, and cancel changes nothing', { skip }, async () => {
  await pick('updater');
  assert.equal(await page.evaluate("document.querySelector('#close')"), null);
  await page.click('#end');
  await page.waitFor("document.querySelector('dialog[open]')");
  await page.click('dialog footer .btn:not(.danger)');
  await page.waitFor("!document.querySelector('dialog')");
  assert.equal(await count(), 1);
  await page.click('#end');
  await page.waitFor("document.querySelector('dialog[open]')");
  await page.click('dialog footer .btn.danger');
  await page.waitFor("document.querySelectorAll('.item').length === 0");
});
test('apps with a window can be closed politely', { skip }, async () => {
  await pick('notes');
  await page.click('#close');
  await page.waitFor("document.querySelectorAll('.item').length === 0");
});
test('a live update between pressing and releasing does not swallow the click', { skip }, async () => {
  await page.fill('#q', '');
  const at = await page.evaluate(() => {
    const r = document.querySelectorAll('.item')[2].getBoundingClientRect();
    return { x: r.x + 90, y: r.y + 20 };
  });
  const mouse = (/** @type {string} */ type) =>
    page.send('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
  await mouse('mousePressed');
  await new Promise((r) => {
    setTimeout(r, 2600);
  });
  await mouse('mouseReleased');
  await page.waitFor("document.querySelector('.item.on')");
});
test('no errors and no request leaves the local server', { skip }, () => {
  assert.deepEqual(page.errors, []);
  assert.deepEqual(
    page.requests.filter((/** @type {string} */ u) => !u.startsWith(app.origin) && !/^(data|blob):/.test(u)),
    [],
  );
});
