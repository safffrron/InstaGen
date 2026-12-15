// Figure 7: the speedup ceiling that dense warm-up imposes, and measured long-video speedups.

import { $, h, s, observeWidth, linear, renderTable, showTip, hideTip, fmt } from './lib.js';
import { frame, yAxis, xAxis, hitLayer, pointerLeaveHides } from './charts.js';

const overall = (w, sp) => 1 / (w + (1 - w) / sp);

function drawCeiling(container, width, w) {
  const height = Math.round(Math.min(250, Math.max(220, width * 0.5)));
  const margin = { top: 26, right: 18, bottom: 46, left: 40 };
  const { svg, g, w: iw, h: ih } = frame(container, width, height, margin);
  svg.setAttribute('aria-label', `End-to-end speedup against sparse-step speedup, with ${Math.round(w * 100)}% of steps dense and with none.`);
  const x = linear(1, 10, 0, iw);
  const y = linear(1, 10, ih, 0);
  yAxis(g, y, iw, { ticks: [1, 4, 7, 10], format: (v) => `${v}×`, label: 'Speedup of the whole generation' });
  xAxis(g, x, ih, { ticks: [1, 4, 7, 10], format: (v) => `${v}×`, label: 'Speedup of each sparse step' });

  const curve = (ww) => {
    const pts = [];
    for (let k = 0; k <= 90; k++) {
      const sp = 1 + (9 * k) / 90;
      pts.push(`${x(sp).toFixed(1)},${y(overall(ww, sp)).toFixed(1)}`);
    }
    return `M${pts.join('L')}`;
  };
  if (w > 0) {
    const cap = 1 / w;
    if (cap <= 10) {
      g.appendChild(s('line', { class: 'ref', x1: 0, x2: iw, y1: y(cap), y2: y(cap) }));
      g.appendChild(s('text', { x: iw, y: y(cap) - 7, 'text-anchor': 'end', class: 't-small', text: `ceiling 1/w = ${cap.toFixed(1)}×` }));
    }
    g.appendChild(s('path', { class: 'line s-base', d: curve(w) }));
    g.appendChild(s('text', { x: x(10) - 2, y: y(overall(w, 10)) + 16, 'text-anchor': 'end', text: `${Math.round(w * 100)}% of steps dense` }));
  }
  g.appendChild(s('path', { class: 'line s-sampled', d: curve(0) }));
  g.appendChild(s('text', { x: x(6.2) - 8, y: y(6.2) - 8, 'text-anchor': 'end', class: 't-strong', text: 'no dense steps' }));

  // crosshair readout
  const cross = s('line', { class: 'crosshair', y1: 0, y2: ih, opacity: 0 });
  g.appendChild(cross);
  const overlay = s('rect', { x: 0, y: 0, width: iw, height: ih, fill: 'transparent' });
  overlay.addEventListener('pointermove', (e) => {
    const r = overlay.getBoundingClientRect();
    const sp = Math.max(1, Math.min(10, x.invert(((e.clientX - r.left) / r.width) * iw)));
    cross.setAttribute('x1', x(sp));
    cross.setAttribute('x2', x(sp));
    cross.setAttribute('opacity', 1);
    showTip({
      title: `Sparse steps ${sp.toFixed(1)}× faster`,
      rows: [['No dense steps', fmt.x(overall(0, sp))], [`${Math.round(w * 100)}% dense steps`, fmt.x(overall(w, sp))]],
    }, { x: e.clientX, y: e.clientY });
  });
  overlay.addEventListener('pointerleave', () => { cross.setAttribute('opacity', 0); hideTip(); });
  g.appendChild(overlay);
}

const STYLE = {
  svg2: { cls: 's-base', label: 'SVG2, 30% dense steps' },
  instagen_warm: { cls: 's-exact', label: 'InstaGen 4+4, 30% dense steps' },
  instagen_nowarm: { cls: 's-sampled', label: 'InstaGen 14+14, no dense steps' },
};

function drawFrames(container, width, series) {
  const height = Math.round(Math.min(300, Math.max(240, width * 0.5)));
  const margin = { top: 26, right: width < 480 ? 16 : 150, bottom: 46, left: 40 };
  const { svg, g, w: iw, h: ih } = frame(container, width, height, margin);
  svg.setAttribute('aria-label', 'Denoising speedup over full attention against video length for SVG2 and two InstaGen settings.');
  const x = linear(81, 561, 0, iw);
  const y = linear(1, 3.6, ih, 0);
  yAxis(g, y, iw, { ticks: [1, 1.5, 2, 2.5, 3, 3.5], format: (v) => `${v}×`, label: 'Speedup over full attention' });
  xAxis(g, x, ih, { ticks: [81, 161, 241, 321, 401, 481, 561], format: String, label: 'Frames (81 frames = 5 seconds)' });
  g.appendChild(s('line', { class: 'ref', x1: 0, x2: iw, y1: y(1 / 0.3), y2: y(1 / 0.3) }));
  g.appendChild(s('text', { x: 4, y: y(1 / 0.3) - 7, class: 't-small', text: 'ceiling with 30% dense steps, 3.3×' }));

  const hits = [];
  const ends = [];
  for (const key of ['svg2', 'instagen_warm', 'instagen_nowarm']) {
    const ser = series.find((d) => d.key === key);
    const st = STYLE[key];
    const pts = ser.points.map((p) => [x(p.frames), y(p.speedup)]);
    g.appendChild(s('path', { class: `line ${st.cls}`, d: `M${pts.map((p) => p.join(',')).join('L')}` }));
    ser.points.forEach((p, i) => {
      g.appendChild(s('circle', { class: `dot ${st.cls}`, cx: pts[i][0], cy: pts[i][1], r: 4 }));
      hits.push({
        x: pts[i][0], y: pts[i][1], r: 4,
        tip: {
          title: `${st.label}, ${p.frames} frames`,
          rows: [['Speedup', fmt.x(p.speedup)], ['Denoising time', `${(p.seconds / 60).toFixed(1)} min`], ['Full attention', `${(p.dense_seconds / 60).toFixed(1)} min`]],
        },
      });
    });
    ends.push({ y: pts[pts.length - 1][1], text: st.label.replace(', 30% dense steps', '').replace(', no dense steps', ''), sub: key === 'svg2' ? '30% dense steps' : key === 'instagen_warm' ? '30% dense steps' : 'no dense steps', cls: st.cls, val: ser.points[ser.points.length - 1].speedup });
  }
  if (width >= 480) {
    ends.sort((a, b) => a.y - b.y);
    for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 30) ends[i].y = ends[i - 1].y + 30;
    for (const e of ends) {
      g.appendChild(s('text', { x: iw + 10, y: e.y - 2, class: e.cls === 's-sampled' ? 't-strong' : '', text: `${e.text} ${fmt.x(e.val)}` }));
      g.appendChild(s('text', { x: iw + 10, y: e.y + 12, class: 't-small', text: e.sub }));
    }
  }
  hitLayer(g, hits, { radius: 11 });
  pointerLeaveHides(svg);
}

export async function initWarmup(fig, data) {
  const results = await data.results;
  const frames = results.frames;
  const ceiling = $('[data-role=ceiling]', fig);
  const framesEl = $('[data-role=frames]', fig);
  const slider = $('[data-role=warm]', fig);
  const out = $('[data-role=warm-out]', fig);
  let cw = 0;
  let fw = 0;
  const state = { w: +slider.value / 100 };

  const legend = h('div', { class: 'legend-row' },
    h('span', { class: 'lk' }, h('span', { class: 'lk-line', style: { background: 'var(--sampled)' } }), 'InstaGen, no dense steps'),
    h('span', { class: 'lk' }, h('span', { class: 'lk-line', style: { background: 'var(--exact)' } }), 'InstaGen with SVG2’s warm-up'),
    h('span', { class: 'lk' }, h('span', { class: 'lk-line', style: { background: 'var(--base)' } }), 'SVG2'));
  framesEl.parentElement.insertBefore(legend, framesEl);

  const renderOut = () => { out.textContent = `${Math.round(state.w * 100)}%`; };
  slider.addEventListener('input', () => { state.w = +slider.value / 100; renderOut(); if (cw) drawCeiling(ceiling, cw, state.w); });
  renderOut();
  observeWidth(ceiling, (w) => { cw = w; drawCeiling(ceiling, cw, state.w); });
  observeWidth(framesEl, (w) => { fw = w; drawFrames(framesEl, fw, frames.series); });

  const rows = [];
  const dense = frames.series.find((d) => d.key === 'dense');
  dense.points.forEach((p, i) => {
    const row = [String(p.frames), `${(p.seconds / 60).toFixed(1)} min`];
    for (const key of ['svg2', 'instagen_warm', 'instagen_nowarm']) {
      const q = frames.series.find((d) => d.key === key).points[i];
      row.push(`${(q.seconds / 60).toFixed(1)} min (${fmt.x(q.speedup)})`);
    }
    rows.push(row);
  });
  renderTable($('[data-role=table]', fig), ['Frames', 'Full attention', 'SVG2', 'InstaGen 4+4, warm-up', 'InstaGen 14+14, no warm-up'], rows, 'Denoising time');
  fig.querySelector('.data-table').classList.add('panel-end');
}
