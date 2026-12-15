// Figure 3: per-query, 2D-block and per-group sampling on a toy attention matrix.

import { $, h, segmented, observeWidth, fitCanvas, cssVar, onTheme, rng, easeInOut, reducedMotion } from './lib.js';

const G = 4;            // query groups
const QPG = 12;         // queries per group
const KC = 6;           // key clusters
const KPC = 12;         // keys per cluster
const ROWS = G * QPG;
const COLS = KC * KPC;
const BUDGET = 12;      // sampled keys per query
const EXACT = [[2], [0], [4], [1]];                       // exact key cluster(s) per group
const WEIGHT = [                                          // importance of each cluster, per group
  [0.6, 1.4, 3.0, 0.5, 1.0, 0.3],
  [3.0, 1.0, 0.4, 1.2, 0.3, 0.8],
  [0.4, 0.9, 1.1, 0.3, 3.0, 1.5],
  [0.8, 3.0, 0.3, 1.3, 0.5, 1.2],
];

const EXACT_KEYS = EXACT.map((cl) => {
  const keys = [];
  for (const c of cl) for (let i = 0; i < KPC; i++) keys.push(c * KPC + i);
  return keys;
});

function weightedPick(r, cands, wts, n) {
  // n distinct picks without replacement, probability proportional to weight
  const pool = cands.slice();
  const w = wts.slice();
  const out = [];
  for (let t = 0; t < n && pool.length; t++) {
    const tot = w.reduce((a, b) => a + b, 0);
    let u = r() * tot;
    let k = 0;
    while (k < pool.length - 1 && u > w[k]) { u -= w[k]; k++; }
    out.push(pool[k]);
    pool.splice(k, 1);
    w.splice(k, 1);
  }
  return out;
}

/** cell state per row: 0 skipped, 1 exact, 2 sampled */
function buildPattern(mode, seed) {
  const r = rng(seed);
  const grid = Array.from({ length: ROWS }, () => new Uint8Array(COLS));
  const shared = [];
  for (let g = 0; g < G; g++) {
    const exact = new Set(EXACT_KEYS[g]);
    const residual = [];
    for (let k = 0; k < COLS; k++) if (!exact.has(k)) residual.push(k);
    const wts = residual.map((k) => WEIGHT[g][Math.floor(k / KPC)]);
    for (let q = 0; q < QPG; q++) for (const k of exact) grid[g * QPG + q][k] = 1;
    if (mode === 'group') {
      const pick = weightedPick(r, residual, wts, BUDGET).sort((a, b) => a - b);
      shared[g] = pick;
      for (let q = 0; q < QPG; q++) for (const k of pick) grid[g * QPG + q][k] = 2;
    } else if (mode === 'query') {
      for (let q = 0; q < QPG; q++) {
        for (const k of weightedPick(r, residual, wts, BUDGET)) grid[g * QPG + q][k] = 2;
      }
    } else {
      // 2D blocks of 4 queries x 4 keys; each block-row takes 3 blocks
      const B = 4;
      const blocks = [];
      for (let k0 = 0; k0 < COLS; k0 += B) if (!exact.has(k0)) blocks.push(k0);
      const bw = blocks.map((k0) => WEIGHT[g][Math.floor(k0 / KPC)]);
      for (let q0 = 0; q0 < QPG; q0 += B) {
        for (const k0 of weightedPick(r, blocks, bw, BUDGET / B)) {
          for (let dq = 0; dq < B; dq++) for (let dk = 0; dk < B; dk++) grid[g * QPG + q0 + dq][k0 + dk] = 2;
        }
      }
    }
  }
  return { grid, shared };
}

function gatherOrder(g, shared) {
  // per group: exact keys, then the shared sample, then everything else
  const first = [...EXACT_KEYS[g], ...shared[g]];
  const set = new Set(first);
  const rest = [];
  for (let k = 0; k < COLS; k++) if (!set.has(k)) rest.push(k);
  const order = [...first, ...rest];
  const pos = new Array(COLS);
  order.forEach((k, i) => { pos[k] = i; });
  return pos;
}

// ------------------------------------------------------------------ drawing

function drawMatrix(canvas, width, pattern, mode, t) {
  const gapC = 3;     // gap between key clusters
  const gapG = 5;     // gap between query groups
  const cell = Math.max(3, Math.min(9, Math.floor((width - (KC - 1) * gapC) / COLS)));
  const gridW = COLS * cell + (KC - 1) * gapC;
  const height = ROWS * cell + (G - 1) * gapG + 22;
  const ctx = fitCanvas(canvas, width, height);
  const col = {
    exact: cssVar('--exact'), sampled: cssVar('--sampled'), skipped: cssVar('--skipped'),
    ink: cssVar('--ink'), ink3: cssVar('--ink-3'), panel: cssVar('--panel'),
  };
  ctx.clearRect(0, 0, width, height);
  const x0 = 0;
  const colX = (k) => x0 + k * cell + Math.floor(k / KPC) * gapC;
  const packedX = (i) => x0 + i * cell;
  const inner = Math.max(1, cell - 1);

  for (let g = 0; g < G; g++) {
    const pos = mode === 'group' && t > 0 ? gatherOrder(g, pattern.shared) : null;
    for (let q = 0; q < QPG; q++) {
      const row = g * QPG + q;
      const y = row * cell + g * gapG + 18;
      for (let k = 0; k < COLS; k++) {
        const st = pattern.grid[row][k];
        let x = colX(k);
        if (pos) x = x + (packedX(pos[k]) - x) * t;
        ctx.fillStyle = st === 1 ? col.exact : st === 2 ? col.sampled : col.skipped;
        ctx.fillRect(x, y, inner, inner);
      }
    }
    if (pos && t >= 1) {
      // outline the dense tile this group became
      const tileW = (EXACT_KEYS[g].length + BUDGET) * cell;
      const y = g * QPG * cell + g * gapG + 18;
      ctx.strokeStyle = col.ink;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(packedX(0) - 2, y - 2, tileW + 3, QPG * cell + 3);
      ctx.setLineDash([]);
    }
  }
  ctx.fillStyle = col.ink3;
  ctx.font = '11px "IBM Plex Sans", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(mode === 'group' && t >= 1 ? 'keys, gathered per group' : 'keys (grouped into 6 clusters)', x0, 11);
  ctx.textAlign = 'right';
  ctx.fillText('queries in 4 groups', x0 + gridW, 11);
}

const NOTES = {
  query: 'Every query reads its own random set of keys, so no two queries share a tile: the kernel has to treat each query as a separate row, and every query needs its own sample list.',
  block: 'Blocks of neighbouring queries and keys are sampled together. The tiles are shared, but neighbouring keys are now kept or dropped as a unit, so a few blocks carry the whole estimate.',
  group: 'Every query in a group reads the same sampled keys, so each group and its exact and sampled keys gather into one dense tile. Press "Gather into tiles" to see it.',
};

// ------------------------------------------------------------------ figure

export function initSharing(fig) {
  const canvas = $('[data-role=matrix]', fig);
  const note = $('[data-role=note]', fig);
  const gatherBtn = $('[data-role=gather]', fig);
  const legend = $('[data-role=legend]', fig);
  legend.append(
    h('span', { class: 'lk' }, h('span', { class: 'lk-box', style: { background: 'var(--exact)' } }), 'computed exactly'),
    h('span', { class: 'lk' }, h('span', { class: 'lk-box', style: { background: 'var(--sampled)' } }), 'sampled, weighted by 1/π'),
    h('span', { class: 'lk' }, h('span', { class: 'lk-box', style: { background: 'var(--skipped)', boxShadow: 'inset 0 0 0 1px var(--axis)' } }), 'skipped'),
  );

  const state = { mode: 'group', t: 0 };
  const patterns = { query: buildPattern('query', 11), block: buildPattern('block', 12), group: buildPattern('group', 13) };
  let mw = 0;
  let anim = 0;

  const paint = () => { if (mw) drawMatrix(canvas, mw, patterns[state.mode], state.mode, state.t); };
  const renderNote = () => {
    note.textContent = state.mode === 'group' && state.t > 0
      ? 'Each group is now one dense tile (dashed outline): its exact keys and its shared sample, read once for all of its queries.'
      : NOTES[state.mode];
    gatherBtn.disabled = state.mode !== 'group';
    gatherBtn.textContent = state.t > 0 ? 'Back to the original order' : 'Gather into tiles';
    gatherBtn.title = state.mode === 'group' ? '' : 'Only a shared sample can be gathered into tiles';
  };

  segmented($('[data-role=mode]', fig), {
    value: state.mode,
    onChange: (v) => { state.mode = v; state.t = 0; cancelAnimationFrame(anim); paint(); renderNote(); },
  });

  gatherBtn.addEventListener('click', () => {
    if (state.mode !== 'group') return;
    const from = state.t;
    const to = from > 0 ? 0 : 1;
    cancelAnimationFrame(anim);
    if (reducedMotion.matches) { state.t = to; paint(); renderNote(); return; }
    const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / 900);
      state.t = from + (to - from) * easeInOut(k);
      paint();
      if (k < 1) anim = requestAnimationFrame(step);
      else { state.t = to; paint(); renderNote(); }
    };
    anim = requestAnimationFrame(step);
    gatherBtn.textContent = to > 0 ? 'Back to the original order' : 'Gather into tiles';
  });

  observeWidth(canvas.parentElement, (w) => { mw = w; paint(); });
  onTheme(paint);
  renderNote();
}
