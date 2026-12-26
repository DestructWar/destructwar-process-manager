// Loopback HTTP server shared by the DestructWar desktop tools.
// Every API call needs the random session token, a matching Host header and, when sent by a browser, the same origin.
import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const TYPES = /** @type {Record<string, string>} */ ({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
});
const HEADERS = {
  'content-security-policy':
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'cache-control': 'no-store',
};
const BODY_LIMIT = 256 * 1024;

/** An error whose message is meant for the person using the tool. */
export class UserError extends Error {
  /** @param {string} message @param {number} [status] */
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** @param {string} dir @param {string} [prefix] @returns {Promise<[string, string][]>} */
async function listFiles(dir, prefix = '/') {
  /** @type {[string, string][]} */
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) out.push(...(await listFiles(path.join(dir, entry.name), `${prefix}${entry.name}/`)));
    else if (path.extname(entry.name) in TYPES) out.push([`${prefix}${entry.name}`, path.join(dir, entry.name)]);
  }
  return out;
}

/** @param {import('node:http').IncomingMessage} req */
async function readBody(req) {
  /** @type {Buffer[]} */
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > BODY_LIMIT) throw new UserError('The request is too large', 413);
    chunks.push(chunk);
  }
  /** @type {unknown} */
  let value;
  try {
    value = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new UserError('The request is not valid JSON');
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    throw new UserError('The request has to be an object');
  return /** @type {Record<string, unknown>} */ (value);
}

/** @typedef {(input: Record<string, unknown>, signal: AbortSignal) => unknown} Route */
/**
 * @param {{appDir: string, routes: Record<string, Route>, port?: number}} options
 * @returns {Promise<{url: string, origin: string, token: string, close: () => Promise<void>}>}
 */
export async function serveApp({ appDir, routes, port = 0 }) {
  // Files are looked up in a fixed list, so a request path never reaches the file system.
  const files = new Map(await listFiles(appDir));
  const table = new Map(Object.entries(routes));
  const token = randomBytes(32).toString('base64url');
  const expected = Buffer.from(`Bearer ${token}`);
  let origin = '';

  /** @param {import('node:http').IncomingMessage} req */
  const allowed = (req) => {
    const given = Buffer.from(req.headers.authorization ?? '');
    return given.length === expected.length && timingSafeEqual(given, expected);
  };

  const server = createServer(async (req, res) => {
    /** @param {number} status @param {unknown} body */
    const json = (status, body) => {
      res.writeHead(status, { ...HEADERS, 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    };
    try {
      if (`http://${req.headers.host}` !== origin) return json(421, { error: 'Unknown host' });
      const pathname = (req.url ?? '/').split('?', 1)[0];
      if (!pathname.startsWith('/api/')) {
        const file = files.get(pathname === '/' ? '/index.html' : pathname);
        if (req.method !== 'GET' || !file) return json(404, { error: 'Not found' });
        const body = await readFile(file);
        res.writeHead(200, { ...HEADERS, 'content-type': TYPES[path.extname(file)] });
        return res.end(body);
      }
      if (req.headers.origin !== undefined && req.headers.origin !== origin)
        return json(403, { error: 'Wrong origin' });
      if (!allowed(req)) return json(401, { error: 'Open the tool again from its start link' });
      if (req.method !== 'POST' || !req.headers['content-type']?.startsWith('application/json'))
        return json(405, { error: 'Send JSON with POST' });
      const route = table.get(pathname.slice(5));
      if (!route) return json(404, { error: 'Not found' });
      const input = await readBody(req);
      const abort = new AbortController();
      res.on('close', () => abort.abort());
      const result = await route(input, abort.signal);
      if (result === null || typeof result !== 'object' || !(Symbol.asyncIterator in result))
        return json(200, result ?? {});
      res.writeHead(200, { ...HEADERS, 'content-type': 'application/x-ndjson; charset=utf-8' });
      res.flushHeaders();
      try {
        for await (const item of /** @type {AsyncIterable<unknown>} */ (result)) {
          if (abort.signal.aborted) break;
          if (!res.write(`${JSON.stringify(item)}\n`))
            await new Promise((resolve) => {
              res.once('drain', () => resolve(null));
              res.once('close', () => resolve(null));
            });
        }
      } catch (e) {
        if (!abort.signal.aborted) res.write(`${JSON.stringify({ error: messageFor(e) })}\n`);
      }
      return res.end();
    } catch (e) {
      if (res.headersSent) return res.end();
      return json(e instanceof UserError ? e.status : 500, { error: messageFor(e) });
    }
  });
  server.headersTimeout = 10000;
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve(null));
  });
  origin = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`;
  return {
    origin,
    token,
    url: `${origin}/#${token}`,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/** Internal details stay in the terminal. @param {unknown} e */
function messageFor(e) {
  if (e instanceof UserError) return e.message;
  console.error(e);
  return 'Something went wrong inside the tool. The terminal shows the details.';
}
