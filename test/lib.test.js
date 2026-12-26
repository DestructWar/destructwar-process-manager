import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { copyFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { groups, groupKind, matches, order, fileTime } from '../app/lib/rows.js';
import { NativeHost } from '../server/lib/host.js';

const row = (/** @type {Partial<import('../app/lib/rows.js').Row>} */ r) => ({
  pid: 10,
  parent: 1,
  start: '1',
  name: 'a.exe',
  app: null,
  company: null,
  path: null,
  cpu: 1,
  memory: 10,
  threads: 1,
  handles: 1,
  windows: 0,
  locked: null,
  ...r,
});
test('processes of one program are grouped', () => {
  const g = groups([
    row({ path: 'C:\\A.exe', cpu: 2 }),
    row({ path: 'c:\\a.exe', windows: 1, cpu: null }),
    row({ path: 'C:\\b.exe', name: 'b.exe' }),
  ]);
  assert.equal(g.length, 2);
  assert.deepEqual([g[0].cpu, g[0].memory, groupKind(g[0]), groupKind(g[1])], [2, 20, 'app', 'background']);
});
test('protected and normal processes never share a group', () => {
  const g = groups([row({ locked: 'x' }), row({})]);
  assert.equal(g.length, 2);
});
test('search and sorting', () => {
  assert.ok(
    matches(row({ company: 'Example' }), 'exam') &&
      matches(row({ pid: 4012 }), '401') &&
      !matches(row({ pid: 4012 }), '12'),
  );
  const g = groups([row({ name: 'x', memory: 1 }), row({ name: 'y', memory: 5 })]);
  assert.deepEqual(
    order(g, 'memory', -1).map((x) => x.label),
    ['y', 'x'],
  );
  assert.deepEqual(
    order(g, 'name', 1).map((x) => x.label),
    ['x', 'y'],
  );
  assert.equal(fileTime('116444736000000000'), 0);
});

const windows = process.platform === 'win32' ? false : 'needs Windows';
const host = new NativeHost();
after(() => host.close());
test('the real list protects Windows, services and this tool', { skip: windows }, async () => {
  await host.call('list');
  await new Promise((r) => {
    setTimeout(r, 400);
  });
  const list = await host.call('list');
  assert.ok(list.length > 20);
  const by = (/** @type {string} */ n) => list.filter((/** @type {any} */ p) => p.name.toLowerCase() === n);
  for (const n of [
    'system',
    'csrss.exe',
    'wininit.exe',
    'winlogon.exe',
    'services.exe',
    'lsass.exe',
    'svchost.exe',
    'smss.exe',
    'dwm.exe',
    'explorer.exe',
    'msmpeng.exe',
    'securityhealthservice.exe',
    'wpcmon.exe',
  ])
    for (const p of by(n)) assert.ok(p.locked, n);
  assert.equal(list.find((/** @type {any} */ p) => p.pid === process.pid).locked, 'Runs this tool');
  assert.ok(list.every((/** @type {any} */ p) => p.memory >= 0 && (p.cpu === null || (p.cpu >= 0 && p.cpu <= 100))));
});
test('protected processes are refused by the helper itself', { skip: windows }, async () => {
  const list = await host.call('list');
  const targets = [
    list.find((/** @type {any} */ p) => p.pid === process.pid),
    ...list.filter((/** @type {any} */ p) => ['csrss.exe', 'lsass.exe', 'winlogon.exe'].includes(p.name)).slice(0, 3),
  ];
  for (const op of ['close', 'end'])
    for (const p of targets) await assert.rejects(host.call(op, { pid: p.pid, start: p.start }), op);
  await assert.rejects(host.call('end', { pid: 4, start: '0' }), /Invalid/);
});
test('ends only the exact process that was chosen', { skip: windows }, async () => {
  // A private copy of Node stands in for an ordinary app. It lives outside the Windows folder and is not an ancestor.
  const dir = await mkdtemp(path.join(tmpdir(), 'dw-proc-'));
  const exe = path.join(dir, 'target.exe');
  await copyFile(process.execPath, exe);
  const child = spawn(exe, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore', windowsHide: true });
  const gone = new Promise((r) => {
    child.once('exit', r);
  });
  try {
    await new Promise((r) => {
      setTimeout(r, 300);
    });
    const p = (await host.call('list')).find((/** @type {any} */ x) => x.pid === child.pid);
    assert.equal(p.locked, null);
    assert.equal(p.windows, 0);
    assert.equal((await host.call('close', { pid: p.pid, start: p.start })).result, 'no-window');
    await assert.rejects(host.call('end', { pid: p.pid, start: String(BigInt(p.start) + 1n) }), /already ended/);
    assert.equal(child.exitCode, null);
    assert.equal((await host.call('end', { pid: p.pid, start: p.start })).result, 'closed');
    await gone;
    await assert.rejects(host.call('end', { pid: p.pid, start: p.start }), /already ended/);
  } finally {
    child.kill();
    await gone;
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
