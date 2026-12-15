// SVG chart scaffolding shared by the result figures: frame, axes, gridlines, hover layer.

import { s, clear, showTip, hideTip, anchorOf } from './lib.js';

/** Creates an SVG sized to the container and an inner group offset by the margins. */
export function frame(container, width, height, margin) {
  clear(container);
  const svg = s('svg', { viewBox: `0 0 ${width} ${height}`, width, height, role: 'img' });
  container.appendChild(svg);
  const g = s('g', { transform: `translate(${margin.left},${margin.top})` });
  svg.appendChild(g);
  return { svg, g, w: width - margin.left - margin.right, h: height - margin.top - margin.bottom };
}

/** Horizontal gridlines plus left tick labels. */
export function yAxis(g, y, w, { ticks, format = String, label, labelOffset = 0 } = {}) {
  const grid = s('g', { class: 'grid' });
  const axis = s('g', { class: 'axis' });
  for (const t of ticks || y.ticks()) {
    const py = y(t);
    grid.appendChild(s('line', { x1: 0, x2: w, y1: py, y2: py }));
    axis.appendChild(s('text', { x: -8, y: py, 'text-anchor': 'end', 'dominant-baseline': 'middle', text: format(t) }));
  }
  g.appendChild(grid);
  g.appendChild(axis);
  if (label) {
    g.appendChild(s('text', { x: -8 + labelOffset, y: -14, 'text-anchor': 'start', class: 't-small', text: label }));
  }
}

/** Baseline plus bottom tick labels. */
export function xAxis(g, x, h, { ticks, format = String, label, grid = false } = {}) {
  const axis = s('g', { class: 'axis' });
  axis.appendChild(s('line', { x1: x.range[0], x2: x.range[1], y1: h, y2: h }));
  for (const t of ticks || x.ticks()) {
    const px = x(t);
    if (grid) g.insertBefore(s('line', { class: 'grid-v', x1: px, x2: px, y1: 0, y2: h, stroke: 'var(--grid)' }), g.firstChild);
    axis.appendChild(s('line', { x1: px, x2: px, y1: h, y2: h + 4 }));
    axis.appendChild(s('text', { x: px, y: h + 17, 'text-anchor': 'middle', text: format(t) }));
  }
  g.appendChild(axis);
  if (label) {
    g.appendChild(s('text', { x: (x.range[0] + x.range[1]) / 2, y: h + 36, 'text-anchor': 'middle', class: 't-small', text: label }));
  }
}

/**
 * Adds an invisible, focusable hit circle for each point. Hover or focus shows its tooltip and
 * rings the point. points: [{ x, y, r, tip: {title, rows, note} }].
 */
export function hitLayer(g, points, { radius = 13 } = {}) {
  const layer = s('g', { class: 'hits' });
  for (const p of points) {
    const grp = s('g', {});
    const hit = s('circle', { class: 'hit', cx: p.x, cy: p.y, r: radius, tabindex: 0, 'aria-label': p.label || (p.tip && p.tip.title) || '' });
    const ring = s('circle', { class: 'focus-ring', cx: p.x, cy: p.y, r: (p.r || 5) + 4 });
    const show = (e) => {
      grp.classList.add('is-hot');
      const at = e && e.clientX !== undefined ? { x: e.clientX, y: e.clientY } : anchorOf(hit);
      showTip(p.tip, at);
      if (p.onHot) p.onHot(true);
    };
    const hide = () => { grp.classList.remove('is-hot'); hideTip(); if (p.onHot) p.onHot(false); };
    hit.addEventListener('pointerenter', show);
    hit.addEventListener('pointermove', show);
    hit.addEventListener('pointerleave', hide);
    hit.addEventListener('focus', () => show());
    hit.addEventListener('blur', hide);
    grp.appendChild(hit);
    grp.appendChild(ring);
    layer.appendChild(grp);
  }
  g.appendChild(layer);
  return layer;
}

/**
 * Places end labels so they don't overlap: each label wants y = target; labels are pushed
 * apart by at least `gap` and a leader line is drawn when a label moved.
 */
export function placeLabels(items, gap = 14, minY = -Infinity, maxY = Infinity) {
  const sorted = [...items].sort((a, b) => a.y - b.y);
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].ly === undefined) sorted[i].ly = sorted[i].y;
    if (sorted[i - 1].ly === undefined) sorted[i - 1].ly = sorted[i - 1].y;
    if (sorted[i].ly - sorted[i - 1].ly < gap) sorted[i].ly = sorted[i - 1].ly + gap;
  }
  if (sorted.length) {
    if (sorted[0].ly === undefined) sorted[0].ly = sorted[0].y;
    const overflow = sorted[sorted.length - 1].ly - maxY;
    if (overflow > 0) for (const it of sorted) it.ly -= overflow;
    const under = minY - sorted[0].ly;
    if (under > 0) for (const it of sorted) it.ly += under;
  }
  return sorted;
}

export function seriesClass(kind) {
  return kind === 'sampled' ? 's-sampled' : kind === 'exact' ? 's-exact' : 's-base';
}

export function pointerLeaveHides(svg) {
  svg.addEventListener('pointerleave', hideTip);
}
