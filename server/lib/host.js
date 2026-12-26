// Talks to one long-lived Windows PowerShell process that hosts a small compiled helper.
// Requests are JSON lines with an operation name from a fixed list. No text is ever evaluated as a command.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { UserError } from './http.js';

/** Electron keeps scripts outside its archive so Windows can read them. @param {string} file */
export const unpacked = (file) => file.replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked');
export const system32 = (/** @type {string[]} */ ...parts) =>
  path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', ...parts);
export const powershell = () => system32('WindowsPowerShell', 'v1.0', 'powershell.exe');
/** PowerShell 5.1 cannot load modules from a PowerShell 7 module path. */
export function childEnv() {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.toLowerCase() === 'psmodulepath') delete env[key];
  return env;
}

export class NativeHost {
  /** @type {import('node:child_process').ChildProcessWithoutNullStreams | null} */
  #child = null;
  /** @type {Map<number, {resolve: (v: any) => void, reject: (e: Error) => void, timer: NodeJS.Timeout}>} */
  #pending = new Map();
  #seq = 0;
  /** @type {number[]} */
  #starts = [];
  #fatal = '';

  #start() {
    if (process.platform !== 'win32') throw new UserError('This tool needs Windows 10 or 11', 501);
    const now = Date.now();
    this.#starts = this.#starts.filter((t) => now - t < 60000);
    if (this.#starts.length >= 4)
      throw new UserError(this.#fatal || 'The Windows helper keeps stopping. Restart the tool.', 503);
    this.#starts.push(now);
    const script = unpacked(path.join(import.meta.dirname, 'host.ps1'));
    const child = spawn(
      powershell(),
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script],
      { shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: childEnv() },
    );
    this.#child = child;
    child.stdin.on('error', () => {});
    let stderr = '';
    child.stderr.on('data', (d) => {
      stderr = (stderr + d).slice(-2000);
    });
    createInterface({ input: child.stdout }).on('line', (line) => {
      /** @type {any} */
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        return;
      }
      if (msg.fatal) {
        this.#fatal = `Windows did not allow the helper to start: ${msg.fatal}`;
        return;
      }
      const slot = this.#pending.get(msg.id);
      if (!slot) return;
      this.#pending.delete(msg.id);
      clearTimeout(slot.timer);
      if (msg.ok) slot.resolve(msg.data);
      else slot.reject(new UserError(msg.error, 422));
    });
    const end = () => {
      if (this.#child !== child) return;
      this.#child = null;
      if (stderr && !this.#fatal) console.error(stderr);
      for (const slot of this.#pending.values()) {
        clearTimeout(slot.timer);
        slot.reject(new UserError(this.#fatal || 'The Windows helper stopped', 503));
      }
      this.#pending.clear();
    };
    child.on('error', end);
    child.on('exit', end);
    return child;
  }

  /** @param {string} op @param {Record<string, unknown>} [args] @param {number} [timeout] @returns {Promise<any>} */
  async call(op, args = {}, timeout = 20000) {
    const child = this.#child ?? this.#start();
    const id = ++this.#seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new UserError('Windows took too long to answer', 504));
      }, timeout);
      this.#pending.set(id, { resolve, reject, timer });
      child.stdin.write(`${JSON.stringify({ id, op, args })}\n`);
    });
  }

  /** The helper exits by itself when its input closes. */
  close() {
    const child = this.#child;
    this.#child = null;
    child?.stdin.end();
    for (const s of this.#pending.values()) {
      clearTimeout(s.timer);
      s.reject(new UserError('The tool is closing', 503));
    }
    this.#pending.clear();
  }
}
