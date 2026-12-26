import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { start } from '../server/index.js';

/** @type {Awaited<ReturnType<typeof start>>} */
let app;
before(async () => {
  app = await start({ sample: true });
});
after(() => app.close());
/** @param {string} path @param {Record<string, string>} headers @param {string} [body] @param {string} [method] @returns {Promise<{status: number, headers: any, body: string}>} */
const raw = (path, headers, body = '{}', method = 'POST') =>
  new Promise((resolve, reject) => {
    const r = request(
      app.origin + path,
      { method, headers: { 'content-type': 'application/json', ...headers } },
      (res) => {
        let s = '';
        res.on('data', (d) => {
          s += d;
        });
        res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: s }));
      },
    );
    r.on('error', reject);
    r.end(method === 'GET' ? undefined : body);
  });
const auth = () => ({ authorization: `Bearer ${app.token}` });

test('only loopback is served', () => assert.match(app.origin, /^http:\/\/127\.0\.0\.1:\d+$/));
test('the API needs the session key, the right host and the right origin', async () => {
  assert.equal((await raw('/api/info', auth())).status, 200);
  assert.equal((await raw('/api/info', {})).status, 401);
  assert.equal((await raw('/api/info', { authorization: `Bearer ${'a'.repeat(43)}` })).status, 401);
  assert.equal((await raw('/api/info', { ...auth(), origin: 'https://example.com' })).status, 403);
  assert.equal((await raw('/api/info', { ...auth(), host: 'example.com' })).status, 421);
  assert.equal((await raw('/api/info', { ...auth(), 'content-type': 'text/plain' })).status, 405);
  assert.equal((await raw('/api/info', auth(), '', 'GET')).status, 405);
});
test('damaged and oversized requests are refused', async () => {
  assert.equal((await raw('/api/info', auth(), '{')).status, 400);
  assert.equal((await raw('/api/info', auth(), '[]')).status, 400);
  assert.equal(
    (await raw('/api/info', auth(), JSON.stringify({ a: 'x'.repeat(300000) })).catch(() => ({ status: 413 }))).status,
    413,
  );
  assert.equal((await raw('/api/__proto__', auth())).status, 404);
});
test('files outside the interface cannot be read', async () => {
  for (const p of [
    '/../package.json',
    '/..%2fpackage.json',
    '/%2e%2e/package.json',
    '/..\\package.json',
    '/server/index.js',
    '/C:/Windows/win.ini',
    '/ds/../../package.json',
    '//package.json',
  ]) {
    const r = await raw(p, {}, '', 'GET');
    assert.equal(r.status, 404, p);
  }
  const page = await raw('/', {}, '', 'GET');
  assert.equal(page.status, 200);
  assert.match(page.headers['content-security-policy'], /default-src 'none'/);
  assert.ok(!page.body.includes(app.token));
});
