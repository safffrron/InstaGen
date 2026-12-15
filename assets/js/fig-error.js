// Figure 2: relative error of one real Wan2.1-1.3B attention call against density.

import { $, h, s, observeWidth, linear, log10, renderTable, fmt } from './lib.js';
import { frame, yAxis, xAxis, hitLayer, placeLabels, pointerLeaveHides } from './charts.js';

const STYLE = {
  'svg': { cls: 's-base', short: 'SVG' },
  'svg2': { cls: 's-base', short: 'SVG2' },
  'svg-ear': { cls: 's-base', short: 'SVG-EAR' },
  'instagen-uniform': { cls: 's-exact', short: 'InstaGen, uniform' },
  'instagen-importance': { cls: 's-sampled', short: 'InstaGen, importance' },
};

export async function initErrorDensity(fig, data) {
  const results = await data.results;
  const { series } = results.error_density;
  const chart = $('[data-role=chart]', fig);
  const legendWrap = h('div', { class: 'legend-row' },
    h('span', { class: 'lk' }, h('span', { class: 'lk-line', style: { background: 'var(--sampled)' } }), 'InstaGen, importance sampling'),
    h('span', { class: 'lk' }, h('span', { class: 'lk-line', style: { background: 'var(--exact)' } }), 'InstaGen, uniform sampling'),
    h('span', { class: 'lk' }, h('span', { class: 'lk-line', style: { background: 'var(--base)' } }), 'Baselines, named at the line ends'));
  chart.parentElement.insertBefore(legendWrap, chart);

  const draw = (width) => {
    const height = Math.round(Math.min(360, Math.max(260, width * 0.5)));
    const margin = { top: 26, right: width < 520 ? 88 : 132, bottom: 46, left: 52 };
    const { svg, g, w, h: ih } = frame(chart, width, height, margin);
    svg.setAttribute('aria-label', 'Line chart of relative error against density for five methods. Importance sampling is lowest at every density.');
    const x = linear(0, 66, 0, w);
    const y = log10(0.002, 0.4, ih, 0);
    yAxis(g, y, w, { ticks: [0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2], format: (v) => String(v), label: 'Relative error (log scale)' });
    xAxis(g, x, ih, { ticks: [0, 10, 20, 30, 40, 50, 60], format: (v) => `${v}%`, label: 'Share of the attention computed (density)' });

    const order = ['svg', 'svg2', 'svg-ear', 'instagen-uniform', 'instagen-importance'];
    const ends = [];
    const hits = [];
    for (const key of order) {
      const ser = series.find((d) => d.key === key);
      if (!ser) continue;
      const st = STYLE[key];
      const pts = ser.points.map((p) => [x(p.density), y(p.error)]);
      g.appendChild(s('path', { class: `line ${st.cls}`, d: `M${pts.map((p) => p.join(',')).join('L')}` }));
      for (const [i, p] of ser.points.entries()) {
        g.appendChild(s('circle', { class: `dot ${st.cls}`, cx: pts[i][0], cy: pts[i][1], r: 4 }));
        hits.push({
          x: pts[i][0], y: pts[i][1], r: 4,
          tip: {
            title: ser.label,
            rows: [['Relative error', p.error.toFixed(4)], ['Density', fmt.pctRaw(p.density, 1)],
              [key.startsWith('instagen') ? 'Exact + sampled keys' : 'Setting', key.startsWith('instagen') ? p.setting.split('+').map((x) => `${x}%`).join(' + ') : String(p.setting)]],
          },
        });
      }
      const last = pts[pts.length - 1];
      ends.push({ x: last[0], y: last[1], text: st.short, cls: st.cls });
    }
    // End labels with leader lines when they had to move.
    const placed = placeLabels(ends, 15, 6, ih - 4);
    for (const it of placed) {
      const lx = w + 10;
      if (Math.abs(it.ly - it.y) > 2 || it.x < w - 4) {
        g.appendChild(s('path', { d: `M${it.x + 6},${it.y}L${lx - 3},${it.ly}`, stroke: 'var(--axis)', 'stroke-width': 1, fill: 'none' }));
      }
      g.appendChild(s('text', { x: lx, y: it.ly, 'dominant-baseline': 'middle', class: it.cls.includes('base') ? '' : 't-strong', text: it.text }));
    }
    hitLayer(g, hits, { radius: 11 });
    pointerLeaveHides(svg);
  };
  observeWidth(chart, draw);

  // table view
  const rows = [];
  for (const ser of series) {
    for (const p of ser.points) rows.push([ser.label, String(p.setting), `${p.density.toFixed(1)}%`, p.error.toFixed(4)]);
  }
  renderTable($('[data-role=table]', fig), ['Method', 'Setting', 'Density', 'Relative error'], rows, 'Error against density');
  fig.querySelector('.data-table').classList.add('panel-end');
}
