// Minimal Chrome DevTools Protocol driver. No dependencies: Node 22 ships fetch and WebSocket.
// Used by the browser tests and by the screenshot script; never loaded by the application.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

/** Locate a Chromium based browser, or null when none is installed. */
export function findBrowser() {
  const env = process.env;
  const list = [
    env.CHROME_PATH,
    ...[env.LOCALAPPDATA, env.PROGRAMFILES, env['PROGRAMFILES(X86)']]
      .filter(Boolean)
      .flatMap((root) => [
        path.join(String(root), 'Google/Chrome/Application/chrome.exe'),
        path.join(String(root), 'Microsoft/Edge/Application/msedge.exe'),
      ]),
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  return list.find((p) => p && existsSync(p)) || null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Start a headless browser with a throwaway profile. */
export async function launch() {
  const exe = findBrowser();
  if (!exe) throw new Error('No Chromium based browser found. Set CHROME_PATH.');
  const profile = await mkdtemp(path.join(tmpdir(), 'dw-cdp-'));
  const args = [
    '--headless=new',
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-background-networking',
    '--disable-sync',
    '--hide-scrollbars',
    '--force-color-profile=srgb',
    '--lang=en-US',
    'about:blank',
  ];
  if (process.env.CI && process.platform === 'linux') args.unshift('--no-sandbox');
  const child = spawn(exe, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  const endpoint = await new Promise((resolve, reject) => {
    let text = '';
    const timer = setTimeout(() => reject(new Error('Browser did not start in time')), 30000);
    child.stderr.on('data', (chunk) => {
      text += chunk;
      const m = text.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) {
        clearTimeout(timer);
        resolve(m[1]);
      }
    });
    child.once('exit', () => reject(new Error('Browser exited early')));
  });
  const origin = `http://${new URL(endpoint).host}`;

  async function newPage({ width = 1440, height = 900, scale = 1, mobile = false } = {}) {
    const target = await (await fetch(`${origin}/json/new?about:blank`, { method: 'PUT' })).json();
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = () => reject(new Error('CDP socket failed'));
    });
    let seq = 0;
    const pending = new Map();
    const listeners = new Map();
    const errors = [];
    const requests = [];
    ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id) {
        const slot = pending.get(msg.id);
        pending.delete(msg.id);
        if (slot) msg.error ? slot.reject(new Error(msg.error.message)) : slot.resolve(msg.result);
        return;
      }
      if (msg.method === 'Runtime.exceptionThrown')
        errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
      if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error')
        errors.push(msg.params.args.map((a) => a.value ?? a.description).join(' '));
      if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error')
        errors.push(`${msg.params.entry.text} ${msg.params.entry.url || ''}`);
      if (msg.method === 'Network.requestWillBeSent') requests.push(msg.params.request.url);
      for (const fn of listeners.get(msg.method) || []) fn(msg.params);
    };
    const send = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const id = ++seq;
        pending.set(id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      });
    await Promise.all([
      send('Page.enable'),
      send('Runtime.enable'),
      send('Log.enable'),
      send('Network.enable'),
      send('DOM.enable'),
      // The same clock and language everywhere, so captures never show where they were made.
      send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' }),
      send('Emulation.setLocaleOverride', { locale: 'en-US' }),
    ]);
    const page = {
      errors,
      requests,
      send,
      setViewport: (w, h, s = scale, m = mobile) =>
        send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: s, mobile: m }),
      async goto(url) {
        const loaded = new Promise((resolve) => listeners.set('Page.loadEventFired', [resolve]));
        await send('Page.navigate', { url });
        await loaded;
      },
      /** Evaluate a function (with JSON arguments) or an expression in the page. */
      async evaluate(fn, ...args) {
        const expression = typeof fn === 'function' ? `(${fn})(...${JSON.stringify(args)})` : fn;
        const res = await send('Runtime.evaluate', {
          expression,
          awaitPromise: true,
          returnByValue: true,
          userGesture: true,
        });
        if (res.exceptionDetails)
          throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
        return res.result.value;
      },
      async waitFor(expression, timeout = 10000) {
        const end = Date.now() + timeout;
        while (Date.now() < end) {
          if (await page.evaluate(`Boolean(${expression})`).catch(() => false)) return;
          await sleep(40);
        }
        throw new Error(`Timed out waiting for: ${expression}`);
      },
      async click(selector) {
        const box = await page.evaluate((s) => {
          const el = document.querySelector(s);
          if (!el) return null;
          el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
          const r = el.getBoundingClientRect();
          return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        }, selector);
        if (!box) throw new Error(`Nothing matches ${selector}`);
        for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
          await send('Input.dispatchMouseEvent', {
            type,
            x: box.x,
            y: box.y,
            button: type === 'mouseMoved' ? 'none' : 'left',
            clickCount: 1,
          });
        }
      },
      hover: (x, y) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }),
      type: (text) => send('Input.insertText', { text }),
      async fill(selector, value) {
        await page.evaluate(
          (s, v) => {
            const el = document.querySelector(s);
            el.focus();
            const proto =
              el instanceof HTMLTextAreaElement
                ? HTMLTextAreaElement
                : el instanceof HTMLSelectElement
                  ? HTMLSelectElement
                  : HTMLInputElement;
            Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, v);
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
          },
          selector,
          value,
        );
      },
      async setFiles(selector, files) {
        const { root } = await send('DOM.getDocument');
        const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector });
        await send('DOM.setFileInputFiles', { nodeId, files });
      },
      async screenshot(options = {}) {
        const { data } = await send('Page.captureScreenshot', { format: 'png', ...options });
        return Buffer.from(data, 'base64');
      },
      close: () => {
        ws.close();
        return fetch(`${origin}/json/close/${target.id}`).catch(() => {});
      },
    };
    await page.setViewport(width, height, scale, mobile);
    return page;
  }

  return {
    newPage,
    async close() {
      const gone = new Promise((resolve) => child.once('exit', resolve));
      child.kill();
      await Promise.race([gone, sleep(3000)]);
      await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }).catch(() => {});
    },
  };
}
export { sleep };
