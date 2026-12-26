// DestructWar interface helpers. All text reaches the page through text nodes, never as HTML.
import { ICONS } from './icons.js';

const SVG = 'http://www.w3.org/2000/svg';
/** @param {string} selector @param {ParentNode} [root] @returns {any} */
export const $ = (selector, root = document) => root.querySelector(selector);
/** @param {string} selector @param {ParentNode} [root] @returns {any[]} */
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

/** Build an icon element from the bundled set. */
export function icon(name, className = '') {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', `icon ${className}`.trim());
  svg.setAttribute('aria-hidden', 'true');
  // Icon bodies are constants generated at build time, not user data.
  svg.innerHTML = ICONS[name] || '';
  return svg;
}

/**
 * Create an element. Strings become text nodes, so untrusted values are always safe.
 * @param {string} tag `button.btn.primary` style shorthand
 * @param {Record<string, any>|null} [props]
 * @param {...any} children
 * @returns {any}
 */
export function h(tag, props, ...children) {
  const [name, ...classes] = tag.split('.');
  const el = document.createElement(name || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'class') el.className = `${el.className} ${value}`.trim();
    else if (key === 'style') for (const [k, v] of Object.entries(value)) el.style.setProperty(k, String(v));
    else if (key === 'tip') {
      el.dataset.tip = value;
      if (!el.textContent && !props['aria-label']) el.setAttribute('aria-label', value);
    } else if (key in el && typeof value !== 'string') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(
    ...children
      .flat(Infinity)
      .filter((c) => c != null && c !== false)
      .map((c) => (c instanceof Node ? c : document.createTextNode(String(c)))),
  );
  return el;
}
export const fill = (el, ...children) => {
  el.replaceChildren(
    ...children
      .flat(Infinity)
      .filter((c) => c != null && c !== false)
      .map((c) => (c instanceof Node ? c : document.createTextNode(String(c)))),
  );
  return el;
};

/** Replace `<i data-icon="name">` placeholders with real icons. */
export function hydrate(root = document) {
  for (const el of $$('[data-icon]', root)) el.replaceWith(icon(el.dataset.icon, el.className));
}

/* Tooltips -------------------------------------------------------------- */
let tipEl = null;
export function showTip(content, x, y) {
  if (!tipEl) {
    tipEl = h('div.tip', { role: 'tooltip' });
  }
  const host = document.querySelector('dialog[open]') || document.body;
  if (tipEl.parentNode !== host) host.append(tipEl);
  fill(tipEl, content);
  const r = tipEl.getBoundingClientRect();
  tipEl.style.left = `${Math.max(8, Math.min(innerWidth - r.width - 8, x + 14 + r.width > innerWidth - 8 ? x - r.width - 14 : x + 14))}px`;
  tipEl.style.top = `${Math.max(8, Math.min(innerHeight - r.height - 8, y + 16 + r.height > innerHeight - 8 ? y - r.height - 12 : y + 16))}px`;
  tipEl.classList.add('on');
}
export const hideTip = () => tipEl?.classList.remove('on');
function wireTips() {
  const anchor = (e) => (e.target instanceof Element ? e.target.closest('[data-tip]') : null);
  const open = (el) => {
    const r = el.getBoundingClientRect();
    showTip(el.dataset.tip, r.left - 6, r.bottom - 8);
  };
  document.addEventListener('pointerover', (e) => {
    const el = anchor(e);
    if (el && e.pointerType !== 'touch') open(el);
  });
  document.addEventListener('pointerout', (e) => {
    if (anchor(e)) hideTip();
  });
  document.addEventListener('focusin', (e) => {
    const el = anchor(e);
    if (el && el.matches(':focus-visible')) open(el);
  });
  document.addEventListener('focusout', hideTip);
  document.addEventListener('pointerdown', hideTip);
}

/* Feedback -------------------------------------------------------------- */
export function toast(message, kind = 'ok') {
  let host = $('.toasts');
  if (!host) document.body.append((host = h('div.toasts', { role: 'status', 'aria-live': 'polite' })));
  const el = h(
    `div.toast.${kind}`,
    null,
    icon(kind === 'ok' ? 'check-circle' : kind === 'bad' ? 'close-circle' : 'warning'),
    h('span', null, message),
  );
  host.append(el);
  while (host.children.length > 4) host.firstChild.remove();
  setTimeout(() => el.remove(), kind === 'bad' ? 7000 : 3200);
}

/** Modal confirmation. Resolves true only on an explicit click of the confirm button. */
export function confirmDialog({ title, body, confirm = 'Confirm', cancel = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    let ok = false;
    const dialog = h(
      'dialog',
      { 'aria-label': title },
      h(
        'div.body',
        null,
        h('h2', null, title),
        body instanceof Node || Array.isArray(body) ? body : h('p', null, body),
      ),
      h(
        'footer',
        null,
        h('button.btn', { type: 'button', autofocus: true, onclick: () => dialog.close() }, cancel),
        h(
          `button.btn.${danger ? 'danger' : 'primary'}`,
          {
            type: 'button',
            'data-confirm': '',
            onclick: () => {
              ok = true;
              dialog.close();
            },
          },
          confirm,
        ),
      ),
    );
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(ok);
    });
    document.body.append(dialog);
    dialog.showModal();
  });
}

/* Data out -------------------------------------------------------------- */
export function download(name, data, type = 'application/octet-stream') {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
export async function copy(text, label = 'Copied') {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = h('textarea', { style: { position: 'fixed', opacity: 0 } });
    area.value = text;
    document.body.append(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }
  toast(label);
}

/* Formatting: always en-US so output does not depend on the system locale. */
const nf = new Intl.NumberFormat('en-US');
export const int = (v) => (v == null || Number.isNaN(v) ? '-' : nf.format(Math.round(v)));
export function bytes(v, digits = 1) {
  if (v == null || Number.isNaN(v)) return '-';
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
  let i = 0;
  let n = Math.abs(v);
  while (n >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  return `${v < 0 ? '-' : ''}${n.toFixed(i === 0 || n >= 100 ? 0 : digits)} ${units[i]}`;
}
export const rate = (v) => (v == null ? '-' : `${bytes(v)}/s`);
export const ms = (v) =>
  v == null || Number.isNaN(v) ? '-' : `${v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)} ms`;
export const pct = (v, d = 0) => (v == null || Number.isNaN(v) ? '-' : `${v.toFixed(d)}%`);
export function duration(sec) {
  if (sec == null) return '-';
  const d = Math.floor(sec / 86400);
  const hh = Math.floor(sec / 3600) % 24;
  const m = Math.floor(sec / 60) % 60;
  const s = Math.floor(sec % 60);
  return d ? `${d}d ${hh}h` : hh ? `${hh}h ${m}m` : m ? `${m}m ${s}s` : `${s}s`;
}
export const clock = (t) => new Date(t).toLocaleTimeString('en-GB');
export const dateTime = (t) => {
  const d = new Date(t);
  const p = (v) => String(v).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
export const stamp = () => dateTime(Date.now()).replace(/[: ]/g, '-');

/** Segmented control or tab strip: keeps aria state in sync and supports arrow keys. */
export function group(root, attr, onChange) {
  const items = () => $$('button[data-value]', root);
  const set = (value, silent) => {
    for (const b of items()) {
      const on = b.dataset.value === value;
      b.setAttribute(attr, String(on));
      if (attr === 'aria-selected') b.tabIndex = on ? 0 : -1;
    }
    if (!silent) onChange(value);
  };
  root.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-value]');
    if (b) set(b.dataset.value);
  });
  root.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const list = items();
    const next = list[(list.indexOf(document.activeElement) + step + list.length) % list.length];
    next.focus();
    set(next.dataset.value);
    e.preventDefault();
  });
  return set;
}

/** Fixed row height virtual list: only visible rows exist in the DOM. */
export function virtualList(root, { rowHeight, render }) {
  const pad = h('div', { style: { position: 'relative' } });
  root.append(pad);
  let count = 0;
  let frame = 0;
  let from = -1;
  let to = -1;
  // Browsers cap element height, so very long lists are scrolled proportionally.
  const MAX = 12_000_000;
  const draw = (force) => {
    frame = 0;
    const full = count * rowHeight;
    const height = Math.min(full, MAX);
    const view = root.clientHeight || 600;
    const ratio = full > MAX ? (full - view) / (height - view) : 1;
    const top = root.scrollTop * ratio;
    const a = Math.max(0, Math.floor(top / rowHeight) - 6);
    const b = Math.min(count, Math.ceil((top + view) / rowHeight) + 6);
    if (!force && a === from && b === to && ratio === 1) return;
    from = a;
    to = b;
    const rows = [];
    for (let i = a; i < b; i++) {
      const el = render(i);
      el.style.position = 'absolute';
      el.style.top = `${i * rowHeight - top + root.scrollTop}px`;
      el.style.left = '0';
      el.style.right = '0';
      el.style.height = `${rowHeight}px`;
      rows.push(el);
    }
    pad.replaceChildren(...rows);
  };
  const queue = (force) => {
    if (!frame) frame = requestAnimationFrame(() => draw(force === true));
  };
  root.addEventListener('scroll', () => queue());
  new ResizeObserver(() => queue(true)).observe(root);
  return {
    setCount(n, keep) {
      count = n;
      pad.style.height = `${Math.min(n * rowHeight, MAX)}px`;
      if (!keep) root.scrollTop = 0;
      draw(true);
    },
    refresh: () => draw(true),
    scrollTo(i) {
      const full = count * rowHeight;
      const target = Math.max(0, i * rowHeight - root.clientHeight / 2);
      root.scrollTop = full > MAX ? (target * (MAX - root.clientHeight)) / (full - root.clientHeight) : target;
      draw(true);
    },
  };
}

/** Drag and drop plus file picker wiring, including folders. */
export function dropFiles(zone, onFiles) {
  let depth = 0;
  zone.addEventListener('dragenter', (e) => {
    e.preventDefault();
    depth++;
    zone.classList.add('over');
  });
  zone.addEventListener('dragover', (e) => e.preventDefault());
  zone.addEventListener('dragleave', () => {
    if (--depth <= 0) {
      depth = 0;
      zone.classList.remove('over');
    }
  });
  zone.addEventListener('drop', async (e) => {
    e.preventDefault();
    depth = 0;
    zone.classList.remove('over');
    const entries = [...e.dataTransfer.items].map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
    const plain = [...e.dataTransfer.files];
    const out = [];
    const walk = async (entry, prefix) => {
      if (entry.isFile) {
        const file = await new Promise((ok, no) => entry.file(ok, no));
        out.push(Object.assign(file, { relPath: prefix + file.name }));
      } else if (entry.isDirectory) {
        const reader = entry.createReader();
        for (;;) {
          const batch = await new Promise((ok, no) => reader.readEntries(ok, no));
          if (!batch.length) break;
          for (const child of batch) await walk(child, `${prefix}${entry.name}/`);
        }
      }
    };
    if (entries.length) {
      for (const entry of entries) await walk(entry, '').catch(() => {});
    } else out.push(...plain);
    if (out.length) onFiles(out);
  });
}

hydrate();
wireTips();
