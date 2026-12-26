// Start from a terminal: `node server/index.js [--sample] [--port 4000] [--no-open]`.
import { spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { system32 } from './host.js';

/** @param {string} moduleUrl @param {(options: {sample: boolean, port: number}) => Promise<{url: string, close: () => Promise<void>}>} start */
export async function runCli(moduleUrl, start) {
  if (!process.argv[1] || moduleUrl !== pathToFileURL(process.argv[1]).href) return;
  const { values } = parseArgs({
    options: {
      sample: { type: 'boolean', default: false },
      port: { type: 'string', default: '0' },
      'no-open': { type: 'boolean', default: false },
    },
  });
  const port = Number(values.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw new Error('--port has to be a number from 0 to 65535');
  const app = await start({ sample: values.sample, port });
  console.log(`Ready: ${app.url}\nThe link contains a private session key. Press Ctrl+C to stop.`);
  if (!values['no-open'] && process.platform === 'win32')
    spawn(system32('rundll32.exe'), ['url.dll,FileProtocolHandler', app.url], {
      shell: false,
      stdio: 'ignore',
      windowsHide: true,
    }).on('error', () => {});
  const stop = async () => {
    await app.close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
