// Generated processes for demos and screenshots. Every name is invented.
const MB = 1024 ** 2;
let seed = 5;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
/** @type {[string, string, string, number, number, number, string|null][]} name, app, company, cpu, MB, windows, locked */
const APPS = [
  ['atlas.exe', 'Atlas Browser', 'Example Software', 6, 412, 2, null],
  ['atlas.exe', 'Atlas Browser', 'Example Software', 3, 288, 0, null],
  ['atlas.exe', 'Atlas Browser', 'Example Software', 1.2, 164, 0, null],
  ['atlas.exe', 'Atlas Browser', 'Example Software', 0.3, 96, 0, null],
  ['canvas.exe', 'Canvas Editor', 'Example Studio', 14, 1240, 1, null],
  ['tempo.exe', 'Tempo Music', 'Example Audio', 1.1, 210, 1, null],
  ['courier.exe', 'Courier Chat', 'Example Software', 0.8, 336, 1, null],
  ['courier.exe', 'Courier Chat', 'Example Software', 0.2, 121, 0, null],
  ['notes.exe', 'Field Notes', 'Example Studio', 0.1, 74, 1, null],
  ['syncbox.exe', 'Syncbox', 'Example Storage', 0.9, 143, 0, null],
  ['updater.exe', 'Example Updater', 'Example Software', 0, 18, 0, null],
  ['launcher.exe', 'Arcade Launcher', 'Example Games', 0.4, 188, 0, null],
  ['explorer.exe', 'Windows Explorer', 'Microsoft Corporation', 0.6, 132, 2, 'Part of Windows'],
  ['dwm.exe', 'Desktop Window Manager', 'Microsoft Corporation', 2.4, 96, 0, 'Belongs to Windows or another account'],
  ['svchost.exe', '', '', 0.3, 24, 0, 'System service'],
  ['svchost.exe', '', '', 0.1, 31, 0, 'System service'],
  ['svchost.exe', '', '', 0, 12, 0, 'System service'],
  ['lsass.exe', '', '', 0.1, 19, 0, 'System service'],
  ['csrss.exe', '', '', 0.1, 6, 0, 'Belongs to Windows or another account'],
  ['MsMpEng.exe', '', '', 1.7, 241, 0, 'System service'],
  ['System', '', '', 0.7, 0.2, 0, 'Windows kernel'],
];
export function sampleHost() {
  let rows = APPS.map(([name, app, company, cpu, mb, windows, locked], i) => ({
    pid: name === 'System' ? 4 : 2400 + i * 68,
    parent: 4,
    start: String(134000000000000000 + i),
    name,
    app: app || null,
    company: company || null,
    path: app ? (locked ? `C:\\Windows\\${name}` : `C:\\Program Files\\${app}\\${name}`) : null,
    cpu,
    base: cpu,
    memory: mb * MB,
    threads: 6 + ((i * 7) % 40),
    handles: 180 + ((i * 131) % 900),
    windows,
    locked,
  }));
  return {
    close() {},
    async call(/** @type {string} */ op, /** @type {any} */ args = {}) {
      if (op === 'list') {
        rows = rows.map((r) => ({
          ...r,
          cpu: Math.round(Math.max(0, r.base * (0.55 + random() * 0.9)) * 100) / 100,
          memory: Math.round(r.memory * (0.995 + random() * 0.01)),
        }));
        return rows.map(({ base, ...r }) => r);
      }
      const row = rows.find((r) => r.pid === args.pid);
      if (op === 'close' && !row?.windows) return { result: 'no-window' };
      rows = rows.filter((r) => r !== row);
      return { result: 'closed' };
    },
  };
}
