// Figure 5: Table 1 of the paper as a scatter of quality against density.

import { $, h, s, segmented, observeWidth, linear, renderTable, fmt } from './lib.js';
import { frame, yAxis, xAxis, hitLayer, pointerLeaveHides } from './charts.js';

const METRIC = {
  psnr: { label: 'PSNR (dB), higher is better', fmt: (v) => v.toFixed(2), tick: (v) => String(v), pad: 1.0 },
  ssim: { label: 'SSIM, higher is better', fmt: (v) => v.toFixed(3), tick: (v) => v.toFixed(2), pad: 0.03 },
  lpips: { label: 'LPIPS, lower is better', fmt: (v) => v.toFixed(3), tick: (v) => v.toFixed(2), pad: 0.02 },
};

function kind(row) {
  if (row.method !== 'InstaGen') return 's-base';
  return row.sampler === 'importance' ? 's-sampled' : 's-exact';
}

function name(row) {
  if (row.method !== 'InstaGen') return row.method;
  return `InstaGen (${row.sampler}) ${row.budget}`;
}

export async function initFrontier(fig, data) {
  const results = await data.results;
  const models = results.table1.models;
  const chart = $('[data-role=chart]', fig);
  const state = { model: 'wan-1.3b', metric: 'psnr' };
  let width = 0;

  const legend = h('div', { class: 'legend-row' },
    h('span', { class: 'lk' }, h('span', { class: 'lk-dot', style: { background: 'var(--sampled)' } }), 'InstaGen, importance'),
    h('span', { class: 'lk' }, h('span', { class: 'lk-dot', style: { background: 'var(--exact)' } }), 'InstaGen, uniform'),
    h('span', { class: 'lk' }, h('span', { class: 'lk-dot', style: { background: 'var(--base)' } }), 'Baselines'),
    h('span', { class: 'lk' }, h('span', { class: 'lk-dot hollow' }), 'no dense warm-up'));
  chart.parentElement.insertBefore(legend, chart);

  function draw() {
    if (!width) return;
    const rows = models[state.model];
    const M = METRIC[state.metric];
    const height = Math.round(Math.min(360, Math.max(260, width * 0.5)));
    const margin = { top: 28, right: 24, bottom: 46, left: 54 };
    const { svg, g, w, h: ih } = frame(chart, width, height, margin);
    svg.setAttribute('aria-label', `Scatter of ${state.metric.toUpperCase()} against density for ${state.model}.`);
    const vals = rows.map((r) => r[state.metric]);
    const lo = Math.min(...vals) - M.pad;
    const hi = Math.max(...vals) + M.pad;
    const x = linear(28, 56, 0, w);
    const y = linear(lo, hi, ih, 0);
    yAxis(g, y, w, { ticks: y.ticks(5), format: M.tick, label: M.label });
    xAxis(g, x, ih, { ticks: [30, 35, 40, 45, 50, 55], format: (v) => `${v}%`, label: 'Density: share of attention computed over the whole generation' });

    // which corner is better: less attention computed, closer to the dense video
    const upGood = state.metric !== 'lpips';
    g.appendChild(s('text', { x: 8, y: upGood ? 14 : ih - 8, class: 'better', text: upGood ? '↖ better: higher quality, less attention' : '↙ better: lower LPIPS, less attention' }));

    const hits = [];
    const labels = [];
    for (const r of rows) {
      const px = x(r.density);
      const py = y(r[state.metric]);
      const cls = kind(r);
      const hollow = !r.warmup;
      g.appendChild(s('circle', { class: `dot ${cls}${hollow ? ' hollow' : ''}`, cx: px, cy: py, r: r.method === 'InstaGen' ? 5.5 : 5 }));
      hits.push({
        x: px, y: py, r: 5.5,
        label: name(r),
        tip: {
          title: name(r),
          rows: [
            ['PSNR', `${r.psnr.toFixed(2)} dB`], ['SSIM', r.ssim.toFixed(3)], ['LPIPS', r.lpips.toFixed(3)],
            ['Density', fmt.pctRaw(r.density, 2)], ['Speedup (H100)', fmt.x(r.speedup)],
            ['Dense warm-up', r.warmup ? (r.method === 'InstaGen' ? "SVG2's (30% of steps)" : 'yes, its own') : 'none'],
          ],
        },
      });
      if (r.method !== 'InstaGen') labels.push({ px, py, text: r.method, cls: '', below: false });
      else if (r.sampler === 'importance') labels.push({ px, py, text: `${r.budget}${r.warmup ? '' : ', no warm-up'}`, cls: 't-strong', below: !r.warmup });
    }
    for (const L of labels) {
      const right = L.px < w - 110;
      g.appendChild(s('text', {
        x: right ? L.px + 9 : L.px - 9, y: L.below ? L.py + 17 : L.py - 9,
        'text-anchor': right ? 'start' : 'end', class: `t-small ${L.cls}`, text: L.text,
      }));
    }
    hitLayer(g, hits, { radius: 13 });
    pointerLeaveHides(svg);
  }

  segmented($('[data-role=model]', fig), { value: state.model, onChange: (v) => { state.model = v; draw(); } });
  segmented($('[data-role=metric]', fig), { value: state.metric, onChange: (v) => { state.metric = v; draw(); } });
  observeWidth(chart, (w) => { width = w; draw(); });

  const rows = [];
  for (const [model, list] of Object.entries(models)) {
    for (const r of list) {
      rows.push([`${model === 'wan-1.3b' ? '1.3B' : '14B'}: ${name(r)}`, r.warmup ? 'yes' : 'no', r.psnr.toFixed(2), r.ssim.toFixed(3), r.lpips.toFixed(3), `${r.density.toFixed(2)}%`, fmt.x(r.speedup)]);
    }
  }
  renderTable($('[data-role=table]', fig), ['Method', 'Warm-up', 'PSNR', 'SSIM', 'LPIPS', 'Density', 'Speedup'], rows, 'Table 1');
  fig.querySelector('.data-table').classList.add('panel-end');
}
