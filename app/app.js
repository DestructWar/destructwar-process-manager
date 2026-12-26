import {
  $,
  $$,
  h,
  fill,
  icon,
  toast,
  group,
  int,
  bytes,
  pct,
  dateTime,
  confirmDialog,
  virtualList,
} from './ds/ds.js';
import { lineChart } from './ds/charts.js';
import { api, connect, stream } from './ds/local.js';
import { groups, groupKind, matches, order, label, fileTime } from './lib/rows.js';

const state = {
  rows: [],
  list: [],
  kind: 'all',
  q: '',
  by: 'memory',
  dir: -1,
  sel: null,
  paused: false,
  trend: new Map(),
  top: 1,
};
const ICON = { app: 'desktop-tower', background: 'layers', protected: 'shield' };
let hold = false;
// The list must not redraw between pressing and releasing the button, or the click would be lost.
let pressing = false;
document.addEventListener('pointerdown', () => {
  pressing = true;
});
for (const type of ['pointerup', 'pointercancel'])
  document.addEventListener(type, () => {
    setTimeout(() => {
      pressing = false;
    });
  });
const list = virtualList($('#rows'), {
  rowHeight: 46,
  render: (i) => {
    const g = state.list[i];
    const cpu = g.cpu ?? 0;
    return h(
      `div.row-p.item${g.key === state.sel ? '.on' : ''}`,
      { 'data-key': g.key },
      icon(ICON[groupKind(g)]),
      h(
        'div.truncate',
        null,
        g.label,
        h('small', null, g.rows.length > 1 ? `${g.rows.length} processes` : g.rows[0].name),
      ),
      h(
        `div.use${cpu >= 25 ? '.hot' : ''}`,
        null,
        h('div.meter', null, h('i', { style: { width: `${Math.min(100, cpu)}%` } })),
        h('span', null, g.cpu === null ? '-' : pct(cpu, 1)),
      ),
      h(
        'div.use',
        null,
        h('div.meter', null, h('i', { style: { width: `${(g.memory / state.top) * 100}%` } })),
        h('span', null, bytes(g.memory)),
      ),
    );
  },
});
function compute() {
  const found = groups(state.rows.filter((r) => matches(r, state.q)));
  state.top = Math.max(1, ...found.map((g) => g.memory));
  state.list = order(
    state.kind === 'all' ? found : found.filter((g) => groupKind(g) === state.kind),
    state.by,
    state.dir,
  );
  list.setCount(state.list.length, true);
  $('#none').hidden = state.list.length > 0;
  $('#rows').hidden = !state.list.length;
  for (const b of $$('.head button')) {
    const on = b.dataset.sort === state.by;
    b.setAttribute('aria-pressed', String(on));
    const text = b.textContent;
    fill(b, text, on && icon(state.dir === 1 ? 'chevron-up' : 'chevron-down', 's'));
  }
}
function receive(rows) {
  state.rows = rows;
  const all = groups(rows);
  const live = new Set();
  for (const g of all) {
    live.add(g.key);
    let t = state.trend.get(g.key);
    if (!t) state.trend.set(g.key, (t = []));
    t.push({ t: Date.now(), cpu: g.cpu });
    if (t.length > 90) t.shift();
  }
  for (const k of state.trend.keys()) if (!live.has(k)) state.trend.delete(k);
  const known = rows.filter((r) => r.cpu !== null);
  fill(
    $('#sum'),
    [
      ['Processes', int(rows.length)],
      [
        'Processor',
        known.length
          ? pct(
              Math.min(
                100,
                known.reduce((n, r) => n + r.cpu, 0),
              ),
            )
          : '-',
      ],
      ['Private memory', bytes(rows.reduce((n, r) => n + r.memory, 0))],
    ].map(([k, v]) => h('div', null, h('dt', null, k), h('dd', null, v))),
  );
  compute();
  detail();
  document.body.dataset.ready = 'true';
}
let chart = null;
let shown = null;
function detail() {
  const box = $('#detail');
  const g = state.sel && groups(state.rows).find((x) => x.key === state.sel);
  if (!g) {
    if (shown !== '') {
      shown = '';
      fill(
        box,
        h(
          'div.empty',
          null,
          icon('process', 'xl'),
          h('h2', null, state.sel ? 'This program has ended' : 'Select a program'),
          h('p', null, 'You see what it uses and can close it when that is safe.'),
        ),
      );
    }
    state.sel = null;
    return;
  }
  const signature = `${g.key}|${g.rows.map((r) => r.pid).join()}`;
  const first = g.rows[0];
  const k = groupKind(g);
  if (shown !== signature) {
    shown = signature;
    const host = h('div.trend');
    fill(
      box,
      h('div', null, h('h2', null, g.label), h('p.small.muted', null, first.company || 'Publisher not stated')),
      g.locked &&
        h(
          'div.note',
          { id: 'locked' },
          icon('shield'),
          h(
            'span',
            null,
            h('strong', null, g.locked === 'Runs this tool' ? 'In use. ' : 'Protected. '),
            g.locked === 'Runs this tool'
              ? 'Closing it would stop this tool.'
              : `${g.locked}. It cannot be closed from here.`,
          ),
        ),
      host,
      h(
        'dl',
        null,
        h('dt', null, 'Processor'),
        h('dd', { id: 'd-cpu' }),
        h('dt', null, 'Private memory'),
        h('dd', { id: 'd-mem' }),
        h('dt', null, 'Kind'),
        h('dd', null, { app: 'App with a window', background: 'Background program', protected: 'Protected' }[k]),
        h('dt', null, 'Started'),
        h('dd', null, fileTime(first.start) > 0 ? dateTime(fileTime(first.start)) : '-'),
        h('dt', null, 'File'),
        h('dd.mono', null, first.path || first.name),
      ),
      !g.locked &&
        h(
          'div.acts',
          null,
          g.windows > 0 &&
            h('button.btn.primary', { id: 'close', onclick: () => closeApp(g) }, icon('close'), 'Close app'),
          h(
            'button.btn.danger',
            { id: 'end', onclick: () => endAll(g.rows, g.label) },
            icon('process-stop'),
            g.rows.length > 1 ? `End all ${g.rows.length} processes` : 'End process',
          ),
        ),
      g.rows.length > 1 && h('ul.procs', { id: 'procs' }),
    );
    chart = lineChart(host, {
      label: `Processor use of ${g.label}`,
      format: (v) => pct(v),
      xFormat: () => '',
      max: undefined,
      floorMax: 5,
      area: true,
      slots: 90,
    });
  }
  $('#d-cpu').textContent = g.cpu === null ? '-' : pct(g.cpu, 1);
  $('#d-mem').textContent = bytes(g.memory);
  const t = state.trend.get(g.key) ?? [];
  chart.set(
    t.map((x) => x.t),
    [{ label: 'processor', color: '#ffffff', values: t.map((x) => x.cpu) }],
  );
  const procs = $('#procs');
  if (procs) {
    const rows = [...g.rows].sort((a, b) => b.memory - a.memory);
    fill(
      procs,
      rows.slice(0, 60).map((r) =>
        h(
          'li',
          null,
          h('span', null, r.pid, r.windows > 0 && h('span.muted', null, ' window')),
          h('span', null, r.cpu === null ? '-' : pct(r.cpu, 1)),
          h('span', null, bytes(r.memory)),
          g.locked
            ? h('span')
            : h(
                'button.btn.sm.ghost.square',
                {
                  'aria-label': `End process ${r.pid}`,
                  tip: 'End this process',
                  onclick: () => endAll([r], `${label(r)}, process ${r.pid}`),
                },
                icon('close', 's'),
              ),
        ),
      ),
    );
  }
}
const act = (op, r) => api(op, { pid: r.pid, start: r.start });
async function closeApp(g) {
  let left = 0;
  for (const r of g.rows.filter((x) => x.windows)) {
    try {
      if ((await act('close', r)).result !== 'closed') left++;
    } catch (e) {
      toast(e.message, 'bad');
      return;
    }
  }
  toast(
    left ? `${g.label} is still open. It may be asking whether to save.` : `${g.label} was closed`,
    left ? 'warn' : 'ok',
  );
  refresh();
}
async function endAll(rows, name) {
  hold = true;
  const ok = await confirmDialog({
    title: `End ${name}?`,
    body: [
      h('p', null, 'The program stops immediately and unsaved work in it is lost. This cannot be undone.'),
      rows.some((r) => r.windows) &&
        h('p', null, 'Close app is the safer choice, because it lets the program save first.'),
    ].filter(Boolean),
    confirm: rows.length > 1 ? `End ${rows.length} processes` : 'End process',
    danger: true,
  });
  hold = false;
  if (!ok) return;
  let done = 0;
  let problem = '';
  for (const r of rows) {
    try {
      await act('end', r);
      done++;
    } catch (e) {
      if (!/already ended/.test(e.message)) problem = e.message;
    }
  }
  toast(problem || `${name} was ended`, problem ? 'bad' : 'ok');
  refresh();
}
const keyAt = (e) => e.target.closest('.item')?.dataset.key ?? null;
function select(key) {
  if (!key) return;
  state.sel = key;
  list.refresh();
  detail();
}
// Browsers drop the click when the row was redrawn while the button was down, so press and release are compared too.
let pressed = null;
$('#rows').addEventListener('pointerdown', (e) => {
  pressed = e.button === 0 ? keyAt(e) : null;
});
$('#rows').addEventListener('pointerup', (e) => {
  if (pressed && keyAt(e) === pressed) select(pressed);
  pressed = null;
});
$('#rows').addEventListener('click', (e) => select(keyAt(e)));
$('#rows').addEventListener('keydown', (e) => {
  const d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  if (!d || !state.list.length) return;
  e.preventDefault();
  const i = Math.max(0, Math.min(state.list.length - 1, state.list.findIndex((g) => g.key === state.sel) + d));
  state.sel = state.list[i].key;
  const top = i * 46;
  const box = $('#rows');
  if (top < box.scrollTop || top + 46 > box.scrollTop + box.clientHeight) list.scrollTo(i);
  list.refresh();
  detail();
});
$('#q').addEventListener('input', (e) => {
  state.q = e.target.value;
  compute();
});
group($('#kind'), 'aria-pressed', (v) => {
  state.kind = v;
  compute();
})('all', true);
for (const b of $$('.head button'))
  b.addEventListener('click', () => {
    if (state.by === b.dataset.sort) state.dir *= -1;
    else {
      state.by = b.dataset.sort;
      state.dir = state.by === 'name' ? 1 : -1;
    }
    compute();
  });
let feed = null;
async function follow() {
  feed?.abort();
  const mine = (feed = new AbortController());
  try {
    await stream(
      'follow',
      { interval: 2000 },
      (e) => {
        if (!hold && !pressing && !state.paused && !document.hidden) receive(e.rows);
      },
      mine.signal,
    );
  } catch (e) {
    if (e.name !== 'AbortError') toast(e.message, 'bad');
  }
}
const refresh = () => {
  if (!state.paused) follow();
};
$('#pause').addEventListener('click', () => {
  state.paused = !state.paused;
  const b = $('#pause');
  b.setAttribute('aria-pressed', String(state.paused));
  fill(b, icon(state.paused ? 'play' : 'pause'), state.paused ? 'Resume' : 'Pause');
  if (state.paused) feed?.abort();
  else follow();
});
await connect();
follow();
