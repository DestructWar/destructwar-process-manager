import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { serveApp } from './lib/http.js';
import { NativeHost } from './lib/host.js';
import { runCli } from './lib/cli.js';
import { int, text } from './lib/validate.js';
import { sampleHost } from './sample.js';

/** @param {{sample?: boolean, port?: number}} [options] */
export async function start({ sample = false, port = 0 } = {}) {
  const host = sample ? sampleHost() : new NativeHost();
  const target = (/** @type {Record<string, unknown>} */ input) => ({
    pid: int(input.pid, 'Process', 5, 2 ** 31 - 1),
    start: text(input.start, 'Start time', /^\d{1,20}$/, 20),
  });
  const app = await serveApp({
    port,
    appDir: path.join(import.meta.dirname, '../app'),
    routes: {
      info: () => ({ sample }),
      async *follow(input, signal) {
        const interval = int(input.interval, 'Interval', 1000, 10000);
        while (!signal.aborted) {
          yield { rows: await host.call('list') };
          await sleep(interval, undefined, { signal }).catch(() => {});
        }
      },
      close: (input) => host.call('close', target(input)),
      end: (input) => host.call('end', target(input)),
    },
  });
  return {
    ...app,
    close: async () => {
      host.close();
      await app.close();
    },
  };
}
await runCli(import.meta.url, start);
