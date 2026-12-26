/** @typedef {{pid: number, parent: number, start: string, name: string, app: string|null, company: string|null, path: string|null, cpu: number|null, memory: number, threads: number, handles: number, windows: number, locked: string|null}} Row */
/** @typedef {{key: string, label: string, rows: Row[], cpu: number|null, memory: number, windows: number, locked: string|null}} Group */
/** @param {Row} r */
export const label = (r) => r.app || r.name.replace(/\.exe$/i, '');
/** @param {Row} r @returns {'app'|'background'|'protected'} */
export const kind = (r) => (r.locked ? 'protected' : r.windows ? 'app' : 'background');
/** Combine the processes of one program. A program with a visible window counts as an app as a whole. @param {Row[]} rows @returns {Group[]} */
export function groups(rows) {
  /** @type {Map<string, Group>} */ const map = new Map();
  for (const r of rows) {
    const key = `${r.locked ? '!' : ''}${(r.path ?? r.name).toLowerCase()}`;
    let g = map.get(key);
    if (!g)
      map.set(key, (g = { key, label: label(r), rows: [], cpu: null, memory: 0, windows: 0, locked: r.locked }));
    g.rows.push(r);
    if (r.cpu !== null) g.cpu = (g.cpu ?? 0) + r.cpu;
    g.memory += r.memory;
    g.windows += r.windows;
  }
  return [...map.values()];
}
/** @param {Group} g */
export const groupKind = (g) => (g.locked ? 'protected' : g.windows ? 'app' : 'background');
/** Search by name, program, company or exact number. @param {Row} r @param {string} q */
export function matches(r, q) {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  if (/^\d+$/.test(s)) return String(r.pid).startsWith(s);
  return [r.name, r.app, r.company].some((v) => v?.toLowerCase().includes(s));
}
/** @param {Group[]} list @param {'name'|'cpu'|'memory'} by @param {1|-1} dir */
export const order = (list, by, dir) =>
  [...list].sort(
    (a, b) =>
      (by === 'name' ? dir * a.label.localeCompare(b.label) : dir * ((a[by] ?? -1) - (b[by] ?? -1))) ||
      a.label.localeCompare(b.label) ||
      a.key.localeCompare(b.key),
  );
/** Windows FILETIME to milliseconds. @param {string} v */
export const fileTime = (v) => Number(BigInt(v) / 10000n) - 11644473600000;
