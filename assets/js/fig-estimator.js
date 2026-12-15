// Figure 1: one query, 256 keys. Top-k drops the tail; a weighted sample estimates it.

import { $, h, clear, segmented, observeWidth, fitCanvas, cssVar, onTheme, rng, reducedMotion } from './lib.js';

const N = 2048;         // keys
const C = 64;           // key clusters (32 keys each)
const BIN = 8;          // keys per bar in the drawing (256 bars)
const DRAWS = 200;      // random draws shown in the output plot

// ------------------------------------------------------------------ the toy model

function buildModel() {
  const r = rng(20261215);
  // Cluster scores: a few strong clusters and a long tail, like a real attention row.
  const cs = Array.from({ length: C }, () => r.normal());
  cs.sort((a, b) => b - a);
  // Cluster value directions spread over the plane; each key jitters around its cluster.
  const angles = Array.from({ length: C }, (_, c) => (c * 2.39996) % (2 * Math.PI));
  const keys = [];
  for (let c = 0; c < C; c++) {
    for (let i = 0; i < N / C; i++) {
      keys.push({
        c,
        proxy: cs[c],                        // what the centroid "knows"
        score: cs[c] + 0.5 * r.normal(),     // the key's true logit (before temperature)
        v: [Math.cos(angles[c]) + 0.4 * r.normal(), Math.sin(angles[c]) + 0.4 * r.normal()],
      });
    }
  }
  // Rank by the proxy, as a block-sparse method would; ties broken by the true score so the
  // picture is readable (within a cluster the order does not change any result).
  keys.sort((a, b) => b.proxy - a.proxy || b.score - a.score);
  return keys;
}

function temperatureOf(spread) {
  // 0 = focused (sharp softmax), 100 = spread out (flat).
  return 0.22 * 12 ** (spread / 100);
}

function weightsOf(keys, tau) {
  const logits = keys.map((k) => k.score / tau);
  const mx = Math.max(...logits);
  const w = logits.map((l) => Math.exp(l - mx));
  const z = w.reduce((a, b) => a + b, 0);
  return { w, alpha: w.map((x) => x / z), z };
}

function exactOutput(keys, w) {
  let n0 = 0, n1 = 0, z = 0;
  for (let j = 0; j < keys.length; j++) {
    n0 += w[j] * keys[j].v[0];
    n1 += w[j] * keys[j].v[1];
    z += w[j];
  }
  return [n0 / z, n1 / z];
}

/** Inclusion probabilities over the residual: min(1, lambda * p_j) summing to m. */
function waterfill(p, m) {
  const n = p.length;
  if (m >= n) return p.map(() => 1);
  const order = p.map((v, i) => i).sort((a, b) => p[b] - p[a]);
  const pi = new Array(n).fill(0);
  let capped = 0;
  let rest = p.reduce((a, b) => a + b, 0);
  for (let t = 0; t < n; t++) {
    const lambda = (m - capped) / rest;
    const j = order[t];
    if (lambda * p[j] >= 1) {
      pi[j] = 1;
      capped += 1;
      rest -= p[j];
    } else {
      for (let u = t; u < n; u++) pi[order[u]] = Math.min(1, lambda * p[order[u]]);
      break;
    }
  }
  return pi;
}

/** Systematic sampling with probabilities pi (sum m): exactly m keys, in index order. */
function systematic(pi, u) {
  const picked = [];
  let cum = 0;
  let next = u;
  for (let j = 0; j < pi.length; j++) {
    const lo = cum;
    cum += pi[j];
    while (next < cum - 1e-12) {
      if (next >= lo) picked.push(j);
      next += 1;
    }
  }
  return [...new Set(picked)];
}

function estimate(keys, w, exactIdx, sampled, pi) {
  let n0 = 0, n1 = 0, z = 0;
  for (const j of exactIdx) { n0 += w[j] * keys[j].v[0]; n1 += w[j] * keys[j].v[1]; z += w[j]; }
  for (const [j, p] of sampled) { const ww = w[j] / p; n0 += ww * keys[j].v[0]; n1 += ww * keys[j].v[1]; z += ww; }
  return [n0 / z, n1 / z];
}

function runAll(model, method, budgetPct, spread, seed) {
  const tau = temperatureOf(spread);
  const { w, alpha } = weightsOf(model, tau);
  const o = exactOutput(model, w);
  const m = Math.max(2, Math.round((budgetPct / 100) * N));
  const all = model.map((_, j) => j);

  // Top-k with the whole budget.
  const topIdx = all.slice(0, m);
  const topOut = estimate(model, w, topIdx, [], null);

  // Half exact, half sampled.
  const mE = Math.round(m / 2);
  const mS = m - mE;
  const exactIdx = all.slice(0, mE);
  const residual = all.slice(mE);
  let pi;
  if (method === 'importance') {
    const p = residual.map((j) => Math.exp(model[j].proxy / tau));
    pi = waterfill(p, mS);
  } else {
    pi = residual.map(() => mS / residual.length);
  }
  const r = rng(seed);
  const draws = [];
  let last = null;
  for (let d = 0; d < DRAWS; d++) {
    let chosen;
    if (method === 'importance') {
      chosen = systematic(pi, r()).map((t) => [residual[t], pi[t]]);
    } else {
      // simple random sample without replacement
      const idx = residual.slice();
      for (let t = 0; t < mS; t++) {
        const k = t + Math.floor(r() * (idx.length - t));
        [idx[t], idx[k]] = [idx[k], idx[t]];
      }
      chosen = idx.slice(0, mS).map((j) => [j, mS / residual.length]);
    }
    draws.push(estimate(model, w, exactIdx, chosen, null));
    last = chosen;
  }
  const dist = (p) => Math.hypot(p[0] - o[0], p[1] - o[1]);
  const errs = draws.map(dist).sort((a, b) => a - b);
  const mean = draws.reduce((acc, p) => [acc[0] + p[0] / DRAWS, acc[1] + p[1] / DRAWS], [0, 0]);
  const massExactTop = topIdx.reduce((a, j) => a + alpha[j], 0);
  const massExactHalf = exactIdx.reduce((a, j) => a + alpha[j], 0);
  const entropy = -alpha.reduce((a, x) => a + (x > 0 ? x * Math.log(x) : 0), 0);
  return {
    tau, alpha, o, m, mE, mS, topIdx, exactIdx, residual, pi,
    topOut, topErr: dist(topOut),
    draws, mean, last,
    medErr: errs[Math.floor(errs.length / 2)],
    meanErr: errs.reduce((a, b) => a + b, 0) / errs.length,
    massExactTop, massExactHalf,
    effKeys: Math.exp(entropy),
  };
}

// ------------------------------------------------------------------ drawing

function colors() {
  return {
    ink: cssVar('--ink'), ink2: cssVar('--ink-2'), ink3: cssVar('--ink-3'),
    exact: cssVar('--exact'), sampled: cssVar('--sampled'), skipped: cssVar('--skipped'),
    base2: cssVar('--base-2'), grid: cssVar('--grid'), axis: cssVar('--axis'), panel: cssVar('--panel'),
  };
}

function drawRow(canvas, width, res, method) {
  const height = 170;
  const ctx = fitCanvas(canvas, width, height);
  const col = colors();
  ctx.clearRect(0, 0, width, height);
  const top = 14, bottom = 22, left = 2, right = 2;
  const ph = height - top - bottom;
  let amax = 0;
  for (let b = 0; b < N / BIN; b++) {
    let a = 0;
    for (let j = b * BIN; j < (b + 1) * BIN; j++) a += res.alpha[j];
    amax = Math.max(amax, a / BIN);
  }
  const ysc = (a) => Math.sqrt(a / amax) * ph;        // square-root scale so the tail stays visible
  const sampledSet = new Set((res.last || []).map((x) => x[0]));
  const exactSet = new Set(method === 'topk' ? res.topIdx : res.exactIdx);

  // baseline
  ctx.fillStyle = col.axis;
  ctx.fillRect(left, top + ph, width - left - right, 1);

  const bins = N / BIN;
  const bw = (width - left - right) / bins;
  for (let b = 0; b < bins; b++) {
    let a = 0, nExact = 0, nSampled = 0;
    for (let j = b * BIN; j < (b + 1) * BIN; j++) {
      a += res.alpha[j];
      if (exactSet.has(j)) nExact++;
      else if (method !== 'topk' && sampledSet.has(j)) nSampled++;
    }
    a /= BIN;
    const x = left + b * bw + 0.15 * bw;
    const barW = Math.max(0.8, bw * 0.7);
    const bh = Math.max(1, ysc(a));
    if (nExact === BIN) {
      ctx.fillStyle = col.exact;
      ctx.fillRect(x, top + ph - bh, barW, bh);
      continue;
    }
    // skipped part in gray, sampled share of the bar's keys in saffron from the baseline up
    ctx.globalAlpha = 0.5;
    ctx.fillStyle = col.base2;
    ctx.fillRect(x, top + ph - bh, barW, bh);
    ctx.globalAlpha = 1;
    const share = (nSampled + nExact) / BIN;
    if (share > 0) {
      const sh = Math.max(1, bh * share);
      ctx.fillStyle = nExact > 0 && nSampled === 0 ? col.exact : col.sampled;
      ctx.fillRect(x, top + ph - sh, barW, sh);
    }
  }
  ctx.globalAlpha = 1;

  // inclusion probability of each remaining key (sampling methods)
  if (method !== 'topk') {
    ctx.strokeStyle = col.ink3;
    ctx.lineWidth = 1.25;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    const bwp = (width - left - right) / (N / BIN);
    let started = false;
    for (let b = 0; b < N / BIN; b++) {
      let sum = 0, cnt = 0;
      for (let j = b * BIN; j < (b + 1) * BIN; j++) {
        const t = j - res.mE;
        if (t >= 0) { sum += res.pi[t]; cnt++; }
      }
      if (!cnt) continue;
      const x = left + (b + 0.5) * bwp;
      const y = top + ph - (sum / cnt) * ph;
      if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = col.ink3;
    ctx.font = '11px "IBM Plex Sans", sans-serif';
    ctx.textAlign = 'right';
    const lastY = top + ph - res.pi[res.pi.length - 1] * ph;
    const firstY = top + ph - res.pi[0] * ph;
    ctx.fillText('chance of being sampled', width - right - 2, Math.max(top + 10, Math.min(firstY, lastY) - 6));
  }

  // axis labels
  ctx.fillStyle = col.ink3;
  ctx.font = '11px "IBM Plex Sans", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('highest score', left, height - 6);
  ctx.textAlign = 'right';
  ctx.fillText('lowest score', width - right, height - 6);
  ctx.textAlign = 'left';
  ctx.fillText('attention weight (square-root scale)', left, 10);
}

function drawOut(canvas, width, res, method, progress) {
  const height = Math.round(width * 0.9);
  const ctx = fitCanvas(canvas, width, height);
  const col = colors();
  ctx.clearRect(0, 0, width, height);
  const cx = width / 2, cy = height / 2;
  // View radius: big enough for top-k's miss and most of the cloud.
  const errs = res.draws.map((p) => Math.hypot(p[0] - res.o[0], p[1] - res.o[1])).sort((a, b) => a - b);
  const p95 = errs[Math.floor(errs.length * 0.95)];
  const span = Math.max(res.topErr * 1.25, p95 * 1.15, 0.02);
  const scale = (Math.min(width, height) / 2 - 18) / span;
  const X = (p) => cx + (p[0] - res.o[0]) * scale;
  const Y = (p) => cy - (p[1] - res.o[1]) * scale;

  // distance rings
  const step = niceRing(span);
  ctx.strokeStyle = col.grid;
  ctx.lineWidth = 1;
  ctx.fillStyle = col.ink3;
  ctx.font = '10.5px "IBM Plex Sans", sans-serif';
  ctx.textAlign = 'left';
  for (let r = step; r <= span * 1.05; r += step) {
    ctx.beginPath();
    ctx.arc(cx, cy, r * scale, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.fillText(fmtNum(r), cx + r * scale * 0.7071 + 3, cy - r * scale * 0.7071 - 3);
  }

  // sampled estimates
  if (method !== 'topk') {
    const n = Math.round(res.draws.length * progress);
    ctx.fillStyle = col.sampled;
    ctx.globalAlpha = 0.5;
    for (let i = 0; i < n; i++) {
      ctx.beginPath();
      ctx.arc(X(res.draws[i]), Y(res.draws[i]), 2.6, 0, 2 * Math.PI);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (progress >= 1) {
      // average of the draws: a small saffron cross
      const mx = X(res.mean), my = Y(res.mean);
      ctx.strokeStyle = col.sampled;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(mx - 6, my); ctx.lineTo(mx + 6, my);
      ctx.moveTo(mx, my - 6); ctx.lineTo(mx, my + 6);
      ctx.stroke();
    }
  }

  // top-k: a diamond with a surface ring
  const tx = X(res.topOut), ty = Y(res.topOut);
  ctx.save();
  ctx.translate(tx, ty);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = col.panel;
  ctx.fillRect(-7, -7, 14, 14);
  ctx.fillStyle = col.exact;
  ctx.fillRect(-5, -5, 10, 10);
  ctx.restore();

  // exact output: ring and dot
  ctx.strokeStyle = col.ink;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, 8, 0, 2 * Math.PI);
  ctx.stroke();
  ctx.fillStyle = col.ink;
  ctx.beginPath();
  ctx.arc(cx, cy, 2.2, 0, 2 * Math.PI);
  ctx.fill();
}

function niceRing(span) {
  const raw = span / 3;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * pow;
}

function fmtNum(v) {
  if (v >= 0.1) return v.toFixed(2);
  if (v >= 0.01) return v.toFixed(3);
  return v.toFixed(4);
}

// ------------------------------------------------------------------ figure

export function initEstimator(fig) {
  const model = buildModel();
  const rowCanvas = $('[data-role=row]', fig);
  const outCanvas = $('[data-role=out]', fig);
  const massEl = $('[data-role=mass]', fig);
  const readout = $('[data-role=readout]', fig);
  const legend = $('[data-role=out-legend]', fig);
  const budget = $('[data-role=budget]', fig);
  const spread = $('[data-role=spread]', fig);
  const budgetOut = $('[data-role=budget-out]', fig);
  const spreadOut = $('[data-role=spread-out]', fig);
  const redraw = $('[data-role=redraw]', fig);

  const state = { method: 'importance', budget: +budget.value, spread: +spread.value, seed: 7 };
  let res = null;
  let rowW = 0;
  let outW = 0;
  let anim = 0;

  segmented($('[data-role=method]', fig), { value: state.method, onChange: (v) => { state.method = v; update(true); } });

  const spreadWord = (v) => (v < 25 ? 'focused' : v < 55 ? 'moderate' : v < 80 ? 'spread out' : 'very spread out');

  function renderText() {
    budgetOut.textContent = `${state.budget}% (${res.m.toLocaleString('en-US')})`;
    spreadOut.textContent = spreadWord(state.spread);
    const missTop = 1 - res.massExactTop;
    const missHalf = 1 - res.massExactHalf;
    clear(massEl);
    const share = state.method === 'topk' ? res.massExactTop : res.massExactHalf;
    const nExact = state.method === 'topk' ? res.m : res.mE;
    const bar = h('div', { class: 'mass-bar', role: 'img', 'aria-label': `Exact keys hold ${(share * 100).toFixed(0)}% of the attention` },
      h('span', { class: 'm-exact', style: { width: `${share * 100}%` } }),
      h('span', { class: 'm-rest', style: { width: `${(1 - share) * 100}%` } }));
    massEl.append(
      bar,
      h('div', { class: 'mass-line' },
        h('span', { text: `${nExact} exact keys hold ${(share * 100).toFixed(0)}% of the attention` }),
        h('span', { text: state.method === 'topk'
          ? `${((missTop) * 100).toFixed(0)}% is dropped`
          : `${((missHalf) * 100).toFixed(0)}% is estimated from ${res.mS} sampled keys` })),
    );
    clear(readout);
    if (state.method === 'topk') {
      readout.append(
        'Top-k misses the exact output by ', h('b', { text: fmtNum(res.topErr) }),
        `, the same way every time. This query spreads its attention over about ${Math.round(res.effKeys)} keys.`,
      );
    } else if (state.spread < 25) {
      readout.append(
        'Top-k misses by ', h('b', { text: fmtNum(res.topErr) }), ' and a sampled estimate by ', h('b', { text: fmtNum(res.medErr) }),
        `. Attention this focused is easy: the top keys already hold almost all of it, so every method is close.`,
      );
    } else {
      const better = res.medErr < 0.85 * res.topErr;
      readout.append(
        'Top-k misses by ', h('b', { text: fmtNum(res.topErr) }),
        `. With the same ${res.m.toLocaleString('en-US')} keys, half exact and half ${state.method === 'importance' ? 'importance' : 'uniformly'} sampled, the median miss is `,
        h('b', { text: fmtNum(res.medErr) }),
        better ? ', and the misses point in every direction.'
          : state.method === 'uniform' ? '. Uniform sampling scatters about as far as top-k misses here; importance sampling, which favours the heavier keys, does better.'
            : '. With this few keys the sample is still too small to beat top-k.',
      );
    }
    clear(legend);
    legend.append(h('div', { class: 'legend-row' },
      h('span', { class: 'lk' }, h('span', { class: 'lk-dot', style: { background: 'transparent', boxShadow: 'inset 0 0 0 2px var(--ink)' } }), 'exact output'),
      h('span', { class: 'lk' }, h('span', { class: 'lk-box', style: { background: 'var(--exact)', transform: 'rotate(45deg) scale(.8)' } }), 'top-k'),
      state.method === 'topk' ? null : h('span', { class: 'lk' }, h('span', { class: 'lk-dot', style: { background: 'var(--sampled)' } }), 'one draw each'),
    ));
  }

  function paint(progress = 1) {
    if (rowW) drawRow(rowCanvas, rowW, res, state.method);
    if (outW) drawOut(outCanvas, outW, res, state.method, progress);
  }

  function update(animate) {
    res = runAll(model, state.method, state.budget, state.spread, state.seed);
    renderText();
    redraw.disabled = state.method === 'topk';
    redraw.title = state.method === 'topk' ? 'Top-k has no randomness: every draw is the same' : '';
    cancelAnimationFrame(anim);
    if (!animate || reducedMotion.matches || state.method === 'topk') { paint(1); return; }
    const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / 650);
      paint(k);
      if (k < 1) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }

  budget.addEventListener('input', () => { state.budget = +budget.value; update(false); });
  spread.addEventListener('input', () => { state.spread = +spread.value; update(false); });
  redraw.addEventListener('click', () => { state.seed += 1; update(true); });

  observeWidth(rowCanvas.parentElement, (w) => { rowW = w; if (res) paint(1); });
  observeWidth(outCanvas.parentElement, (w) => { outW = Math.min(w, 360); if (res) paint(1); });
  onTheme(() => paint(1));
  update(false);
}
