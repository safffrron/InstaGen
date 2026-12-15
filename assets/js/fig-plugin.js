// Figure 6: each base method against InstaGen run on that method's own grouping.

import { $, h, s, segmented, observeWidth, linear, renderTable, fmt } from './lib.js';
import { frame, hitLayer, pointerLeaveHides } from './charts.js';

function igLabel(pair) {
  if (pair.model === 'HunyuanVideo') return pair.with_warmup_label;
  return pair.base === 'SVG2' ? 'InstaGen' : `InstaGen + ${pair.base === 'Rectified SpaAttn' ? 'Rectified' : pair.base}`;
}

export async function initPlugin(fig, data) {
  const results = await data.results;
  const pairs = results.plugin.pairs;
  const chart = $('[data-role=chart]', fig);
  const state = { variant: 'with_warmup' };
  let width = 0;

  const legend = h('div', { class: 'legend-row' },
    h('span', { class: 'lk' }, h('span', { class: 'lk-dot', style: { background: 'var(--base)' } }), 'base method'),
    h('span', { class: 'lk' }, h('span', { class: 'lk-dot', style: { background: 'var(--sampled)' } }), 'InstaGen on the same base'));
  chart.parentElement.insertBefore(legend, chart);

  function rowsFor() {
    const out = [];
    let lastModel = null;
    for (const p of pairs) {
      const ig = p.model === 'HunyuanVideo' ? p.with_warmup : p[state.variant];
      if (!ig) continue;
      if (p.model !== lastModel) {
        const hy = state.variant === 'no_warmup' ? 'HunyuanVideo, at similar density (with warm-up)' : 'HunyuanVideo, at similar density';
        out.push({ header: p.model === 'HunyuanVideo' ? hy : p.model });
        lastModel = p.model;
      }
      const igText = p.model === 'HunyuanVideo' ? p.with_warmup_label : p[`${state.variant}_label`];
      out.push({ pair: p, base: p.base_row, ig, igText });
    }
    return out;
  }

  function draw() {
    if (!width) return;
    const rows = rowsFor();
    const narrow = width < 600;
    const labelW = narrow ? 112 : 160;
    const rowH = 34;
    const headH = 30;
    const height = rows.reduce((a, r) => a + (r.header ? headH : rowH), 0) + 46;
    const margin = { top: 8, right: narrow ? 52 : 70, bottom: 38, left: labelW };
    const { svg, g, w, h: ih } = frame(chart, width, height, margin);
    svg.setAttribute('aria-label', 'PSNR of each base method and of InstaGen on the same base.');
    const x = linear(15, 40, 0, w);
    // vertical gridlines
    for (const t of [15, 20, 25, 30, 35, 40]) {
      g.appendChild(s('line', { x1: x(t), x2: x(t), y1: 0, y2: ih, stroke: 'var(--grid)' }));
      g.appendChild(s('text', { x: x(t), y: ih + 17, 'text-anchor': 'middle', text: String(t) }));
    }
    g.appendChild(s('text', { x: w / 2, y: ih + 34, 'text-anchor': 'middle', class: 't-small', text: 'PSNR against the dense video (dB)' }));

    let y = 0;
    const hits = [];
    for (const r of rows) {
      if (r.header) {
        g.appendChild(s('text', { x: -labelW, y: y + 20, class: 't-strong', text: r.header }));
        y += headH;
        continue;
      }
      const cy = y + rowH / 2;
      const xb = x(r.base.psnr);
      const xi = x(r.ig.psnr);
      const delta = r.ig.psnr - r.base.psnr;
      g.appendChild(s('text', { x: -12, y: cy, 'text-anchor': 'end', 'dominant-baseline': 'middle', text: r.pair.base }));
      g.appendChild(s('line', { class: 'connector', x1: xb, x2: xi, y1: cy, y2: cy }));
      g.appendChild(s('circle', { class: 'dot s-base', cx: xb, cy, r: 5.5 }));
      g.appendChild(s('circle', { class: 'dot s-sampled', cx: xi, cy, r: 6 }));
      const right = delta >= 0;
      g.appendChild(s('text', {
        x: right ? xi + 11 : xi - 11, y: cy, 'text-anchor': right ? 'start' : 'end', 'dominant-baseline': 'middle',
        class: 't-strong', text: `${fmt.signed(delta, 2)} dB`,
      }));
      const tip = {
        title: `${r.pair.base} → ${igLabel(r.pair)}`,
        rows: [
          [r.pair.base, `${r.base.psnr.toFixed(2)} dB at ${r.base.density.toFixed(1)}%`],
          ['InstaGen', `${r.ig.psnr.toFixed(2)} dB at ${r.ig.density.toFixed(1)}%`],
          ['SSIM', `${r.base.ssim.toFixed(3)} → ${r.ig.ssim.toFixed(3)}`],
          ['LPIPS', `${r.base.lpips.toFixed(3)} → ${r.ig.lpips.toFixed(3)}`],
        ],
        note: `${r.igText}. ${r.pair.source}.`,
      };
      hits.push({ x: xb, y: cy, r: 5.5, tip, label: `${r.pair.base}, ${r.base.psnr.toFixed(2)} dB` });
      hits.push({ x: xi, y: cy, r: 6, tip, label: `InstaGen on ${r.pair.base}, ${r.ig.psnr.toFixed(2)} dB` });
      y += rowH;
    }
    hitLayer(g, hits, { radius: 12 });
    pointerLeaveHides(svg);
  }

  segmented($('[data-role=variant]', fig), { value: state.variant, onChange: (v) => { state.variant = v; draw(); } });
  observeWidth(chart, (w) => { width = w; draw(); });

  const table = [];
  for (const p of pairs) {
    table.push([`${p.model}: ${p.base}`, '', `${p.base_row.psnr.toFixed(2)}`, p.base_row.ssim.toFixed(3), p.base_row.lpips.toFixed(3), `${p.base_row.density.toFixed(1)}%`, p.source]);
    table.push([`${p.model}: InstaGen on ${p.base}`, p.with_warmup_label, p.with_warmup.psnr.toFixed(2), p.with_warmup.ssim.toFixed(3), p.with_warmup.lpips.toFixed(3), `${p.with_warmup.density.toFixed(1)}%`, p.source]);
    if (p.no_warmup) table.push([`${p.model}: InstaGen on ${p.base}`, p.no_warmup_label, p.no_warmup.psnr.toFixed(2), p.no_warmup.ssim.toFixed(3), p.no_warmup.lpips.toFixed(3), `${p.no_warmup.density.toFixed(1)}%`, p.source]);
  }
  for (const r of results.plugin.hunyuan_no_warmup) {
    table.push([`HunyuanVideo: ${r.label}`, '', r.psnr.toFixed(2), r.ssim.toFixed(3), r.lpips.toFixed(3), `${r.density.toFixed(1)}%`, 'team run, Hopper GPU']);
  }
  renderTable($('[data-role=table]', fig), ['Method', 'Setting', 'PSNR', 'SSIM', 'LPIPS', 'Density', 'Where'], table, 'Plug-in results');
  fig.querySelector('.data-table').classList.add('panel-end');
}
