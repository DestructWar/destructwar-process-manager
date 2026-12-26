// Canvas charts for the DestructWar design system. One y axis, hairline grid, crosshair readout.
import { h, showTip, hideTip } from './ds.js';

const INK = {
  text: '#ffffff',
  muted: '#999999',
  grid: '#1f1f1f',
  base: '#333333',
  surface: '#111111',
  accent: '#eab308',
  error: '#ef4444',
};
const FONT = "11px 'Onest', 'Segoe UI', sans-serif";

/** Round a maximum up to a readable axis limit. */
export function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}

function surface(host, label) {
  const canvas = h('canvas', { role: 'img', tabindex: '0', 'aria-label': label });
  host.classList.add('chart');
  host.append(canvas);
  const ctx = canvas.getContext('2d');
  const size = { w: 0, h: 0 };
  const fit = () => {
    const r = host.getBoundingClientRect();
    const d = Math.min(3, devicePixelRatio || 1);
    size.w = r.width;
    size.h = r.height;
    canvas.width = Math.round(r.width * d);
    canvas.height = Math.round(r.height * d);
    ctx.setTransform(d, 0, 0, d, 0, 0);
  };
  return { canvas, ctx, size, fit };
}

/**
 * Time or index based line chart.
 * @param {HTMLElement} host
 * @param {{label:string, format:(v:number)=>string, xFormat:(x:number)=>string, min?:number, max?:number, floorMax?:number, area?:boolean, binary?:boolean, axis?:boolean, slots?:number, threshold?:{value:number,label:string}}} opt
 */
export function lineChart(host, opt) {
  const { canvas, ctx, size, fit } = surface(host, opt.label);
  /** @type {{label:string,color:string,values:(number|null)[]}[]} */
  let series = [];
  let xs = [];
  let marks = [];
  let hover = -1;
  let frame = 0;
  const axis = opt.axis !== false;
  let area = { l: 0, r: 0, t: 0, b: 0 };
  const slots = () => Math.max(opt.slots || 0, xs.length, 2);
  // Newest sample sits on the right edge; a partly filled window grows from the right.
  const xAt = (i) => area.r - ((xs.length - 1 - i) / (slots() - 1)) * (area.r - area.l);

  function draw() {
    frame = 0;
    if (!size.w) return;
    ctx.clearRect(0, 0, size.w, size.h);
    let top = opt.max ?? 0;
    if (opt.max == null) {
      for (const s of series) for (const v of s.values) if (v != null && v > top) top = v;
      top = Math.max(top * 1.08, opt.floorMax || 0);
      // Byte values get limits that are round in KB, MB and GB.
      const unit = opt.binary ? 1024 ** Math.max(0, Math.floor(Math.log(top) / Math.log(1024))) : 1;
      top = niceMax(top / unit) * unit;
    }
    ctx.font = FONT;
    ctx.textBaseline = 'middle';
    const ticks = size.h > 150 ? 4 : 2;
    let gutter = 0;
    if (axis)
      for (let i = 0; i <= ticks; i++)
        gutter = Math.max(gutter, ctx.measureText(opt.format((top * i) / ticks)).width);
    area = { l: axis ? gutter + 10 : 1, r: size.w - 6, t: 8, b: size.h - (axis ? 22 : 4) };
    const yAt = (v) => area.b - (Math.min(v, top) / top) * (area.b - area.t);
    if (axis) {
      for (let i = 0; i <= ticks; i++) {
        const y = Math.round(yAt((top * i) / ticks)) + 0.5;
        ctx.strokeStyle = i ? INK.grid : INK.base;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(area.l, y);
        ctx.lineTo(area.r, y);
        ctx.stroke();
        ctx.fillStyle = INK.muted;
        ctx.textAlign = 'right';
        ctx.fillText(opt.format((top * i) / ticks), area.l - 8, y);
      }
      if (xs.length > 1) {
        const y = size.h - 7;
        ctx.textAlign = 'right';
        ctx.fillText(opt.xFormat(xs[xs.length - 1]), area.r, y);
        const first = xAt(0);
        const w = ctx.measureText(opt.xFormat(xs[0])).width;
        if (first + w + 90 < area.r) {
          ctx.textAlign = 'left';
          ctx.fillText(opt.xFormat(xs[0]), first, y);
        }
        const mid = xs.length >> 1;
        const mx = xAt(mid);
        if (mx - first > w * 1.8 && area.r - mx > w * 1.8) {
          ctx.textAlign = 'center';
          ctx.fillText(opt.xFormat(xs[mid]), mx, y);
        }
      }
    }
    if (opt.threshold && opt.threshold.value < top) {
      const y = yAt(opt.threshold.value);
      ctx.save();
      ctx.strokeStyle = INK.muted;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(area.l, y);
      ctx.lineTo(area.r, y);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = INK.muted;
      ctx.textAlign = 'left';
      ctx.fillText(opt.threshold.label, area.l + 6, y - 9);
    }
    // Marks are failures or events: a short tick on the baseline, never an invented value.
    ctx.strokeStyle = INK.error;
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    for (const i of marks) {
      const x = xAt(i);
      if (x < area.l) continue;
      ctx.beginPath();
      ctx.moveTo(x, area.b - 2);
      ctx.lineTo(x, area.b - 11);
      ctx.stroke();
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(area.l, 0, area.r - area.l + 6, size.h);
    ctx.clip();
    for (const s of series) {
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = s.color;
      let start = -1;
      const flush = (end) => {
        if (start < 0) return;
        if (opt.area && series.length === 1 && end > start) {
          ctx.lineTo(xAt(end), area.b);
          ctx.lineTo(xAt(start), area.b);
          ctx.closePath();
          ctx.globalAlpha = 0.09;
          ctx.fillStyle = s.color;
          ctx.fill();
          ctx.globalAlpha = 1;
        }
        start = -1;
      };
      const trace = (stroke) => {
        for (let i = 0; i < s.values.length; i++) {
          const v = s.values[i];
          if (v == null) {
            if (start >= 0) {
              if (stroke) {
                ctx.stroke();
                start = -1;
              } else flush(i - 1);
            }
            continue;
          }
          if (start < 0) {
            ctx.beginPath();
            ctx.moveTo(xAt(i), yAt(v));
            start = i;
            if (stroke && s.values[i + 1] == null) ctx.lineTo(xAt(i) + 0.01, yAt(v));
          } else ctx.lineTo(xAt(i), yAt(v));
        }
        if (start >= 0) {
          if (stroke) {
            ctx.stroke();
            start = -1;
          } else flush(s.values.length - 1);
        }
      };
      if (opt.area && series.length === 1) trace(false);
      trace(true);
    }
    ctx.restore();
    if (hover >= 0 && hover < xs.length) {
      const x = Math.round(xAt(hover)) + 0.5;
      ctx.strokeStyle = '#666';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, area.t);
      ctx.lineTo(x, area.b);
      ctx.stroke();
      for (const s of series) {
        const v = s.values[hover];
        if (v == null) continue;
        ctx.beginPath();
        ctx.arc(x, yAt(v), 6, 0, 7);
        ctx.fillStyle = INK.surface;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x, yAt(v), 4, 0, 7);
        ctx.fillStyle = s.color;
        ctx.fill();
      }
    }
  }
  const queue = () => {
    if (!frame) frame = requestAnimationFrame(draw);
  };
  let spot = [0, 0];
  const tip = (cx, cy) => {
    spot = [cx, cy];
    if (hover < 0 || hover >= xs.length) return hideTip();
    showTip(
      [
        h('div.t', null, opt.xFormat(xs[hover])),
        series.map((s) =>
          h(
            'div.k',
            null,
            h('i', { style: { background: s.color } }),
            h('b', null, s.values[hover] == null ? 'No reply' : opt.format(s.values[hover])),
            h('span', null, s.label),
          ),
        ),
      ],
      cx,
      cy,
    );
  };
  canvas.addEventListener('pointermove', (e) => {
    if (!xs.length) return;
    const x = e.clientX - canvas.getBoundingClientRect().left;
    const step = (area.r - area.l) / (slots() - 1);
    hover = Math.max(0, Math.min(xs.length - 1, Math.round(xs.length - 1 - (area.r - x) / step)));
    queue();
    tip(e.clientX, e.clientY);
  });
  const leave = () => {
    hover = -1;
    hideTip();
    queue();
  };
  canvas.addEventListener('pointerleave', leave);
  canvas.addEventListener('blur', leave);
  canvas.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!d || !xs.length) return;
    e.preventDefault();
    hover = hover < 0 ? xs.length - 1 : Math.max(0, Math.min(xs.length - 1, hover + d));
    queue();
    const r = canvas.getBoundingClientRect();
    tip(r.left + xAt(hover), r.top + area.t);
  });
  new ResizeObserver(() => {
    fit();
    draw();
  }).observe(host);
  fit();
  return {
    /** @param {number[]} x @param {{label:string,color:string,values:(number|null)[]}[]} s @param {number[]} [m] */
    set(x, s, m = []) {
      xs = x;
      series = s;
      marks = m;
      queue();
      if (hover >= 0) tip(spot[0], spot[1]);
    },
    /** Paint synchronously; used when capturing. */
    flush: draw,
  };
}

/**
 * Column chart for counts per bin. Supports stacked parts and range selection by dragging.
 * @param {HTMLElement} host
 * @param {{label:string, describe:(i:number)=>any, onSelect?:(range:[number,number]|null)=>void, xFormat?:(i:number)=>string}} opt
 */
export function columnChart(host, opt) {
  const { canvas, ctx, size, fit } = surface(host, opt.label);
  /** @type {{parts:{value:number,color:string}[]}[]} */
  let bins = [];
  let hover = -1;
  let range = null;
  let anchor = -1;
  let frame = 0;
  const base = () => size.h - (opt.xFormat ? 20 : 2);
  function draw() {
    frame = 0;
    if (!size.w) return;
    ctx.clearRect(0, 0, size.w, size.h);
    const n = bins.length;
    if (!n) return;
    const top = Math.max(1, ...bins.map((b) => b.parts.reduce((a, p) => a + p.value, 0)));
    const slot = size.w / n;
    const width = Math.max(1, Math.min(24, slot - (slot > 5 ? 2 : slot > 2.5 ? 1 : 0)));
    const b0 = base();
    ctx.strokeStyle = INK.base;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, b0 + 0.5);
    ctx.lineTo(size.w, b0 + 0.5);
    ctx.stroke();
    if (range) {
      ctx.fillStyle = 'rgb(234 179 8 / 12%)';
      ctx.fillRect(range[0] * slot, 0, (range[1] - range[0] + 1) * slot, b0);
    }
    if (hover >= 0) {
      ctx.fillStyle = 'rgb(255 255 255 / 6%)';
      ctx.fillRect(hover * slot, 0, slot, b0);
    }
    for (let i = 0; i < n; i++) {
      let y = b0;
      const x = i * slot + (slot - width) / 2;
      const parts = bins[i].parts.filter((p) => p.value > 0);
      parts.forEach((p, k) => {
        const hgt = Math.max(1.5, (p.value / top) * (b0 - 6));
        const last = k === parts.length - 1;
        ctx.globalAlpha = range && (i < range[0] || i > range[1]) ? 0.35 : 1;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.roundRect(
          x,
          y - hgt,
          width,
          Math.max(1, hgt - (last || hgt < 4 ? 0 : 1)),
          last ? [Math.min(4, width / 2, hgt), Math.min(4, width / 2, hgt), 0, 0] : 0,
        );
        ctx.fill();
        y -= hgt;
      });
    }
    ctx.globalAlpha = 1;
    if (opt.xFormat) {
      ctx.font = FONT;
      ctx.fillStyle = INK.muted;
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      ctx.fillText(opt.xFormat(0), 0, size.h - 4);
      if (n > 2) {
        ctx.textAlign = 'center';
        ctx.fillText(opt.xFormat(n >> 1), size.w / 2, size.h - 4);
      }
      ctx.textAlign = 'right';
      ctx.fillText(opt.xFormat(n - 1), size.w, size.h - 4);
    }
  }
  const queue = () => {
    if (!frame) frame = requestAnimationFrame(draw);
  };
  const at = (e) =>
    Math.max(
      0,
      Math.min(
        bins.length - 1,
        Math.floor(((e.clientX - canvas.getBoundingClientRect().left) / size.w) * bins.length),
      ),
    );
  canvas.addEventListener('pointermove', (e) => {
    if (!bins.length) return;
    hover = at(e);
    if (anchor >= 0) range = [Math.min(anchor, hover), Math.max(anchor, hover)];
    queue();
    showTip(opt.describe(hover), e.clientX, e.clientY);
  });
  canvas.addEventListener('pointerleave', () => {
    hover = -1;
    hideTip();
    queue();
  });
  if (opt.onSelect) {
    canvas.style.cursor = 'crosshair';
    canvas.addEventListener('pointerdown', (e) => {
      if (!bins.length) return;
      anchor = at(e);
      range = [anchor, anchor];
      canvas.setPointerCapture(e.pointerId);
      queue();
    });
    canvas.addEventListener('pointerup', () => {
      if (anchor < 0) return;
      anchor = -1;
      opt.onSelect?.(range);
    });
    canvas.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        range = null;
        opt.onSelect?.(null);
        queue();
      }
    });
  }
  canvas.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!d || !bins.length) return;
    e.preventDefault();
    hover = Math.max(0, Math.min(bins.length - 1, hover + d));
    queue();
    const r = canvas.getBoundingClientRect();
    showTip(opt.describe(hover), r.left + ((hover + 0.5) * size.w) / bins.length, r.top);
  });
  new ResizeObserver(() => {
    fit();
    draw();
  }).observe(host);
  fit();
  return {
    set(b) {
      bins = b;
      queue();
    },
    clear() {
      range = null;
      queue();
    },
    flush: draw,
  };
}
