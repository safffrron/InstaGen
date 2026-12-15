// Small shared helpers for the figures: DOM building, controls, tooltips, scales, tables.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const SVG_NS = 'http://www.w3.org/2000/svg';

function applyAttrs(node, attrs) {
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.setAttribute('class', v);
    else if (k === 'text') node.textContent = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(node.style, v);
    else if (k.startsWith('on') && typeof v === 'function') node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  return node;
}

function append(node, children) {
  for (const c of children.flat()) {
    if (c === undefined || c === null || c === false) continue;
    node.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  return node;
}

/** HTML element. Text children become text nodes, never markup. */
export function h(tag, attrs, ...children) {
  return append(applyAttrs(document.createElement(tag), attrs), children);
}

/** SVG element. */
export function s(tag, attrs, ...children) {
  return append(applyAttrs(document.createElementNS(SVG_NS, tag), attrs), children);
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
  return node;
}

export const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

export function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export function onTheme(cb) {
  document.addEventListener('themechange', cb);
}

/** Calls cb(width) now and whenever the element's width changes. */
export function observeWidth(el, cb) {
  let last = -1;
  let raf = 0;
  const run = () => {
    raf = 0;
    const w = Math.round(el.clientWidth);
    if (w > 0 && w !== last) { last = w; cb(w); }
  };
  const ro = new ResizeObserver(() => { if (!raf) raf = requestAnimationFrame(run); });
  ro.observe(el);
  run();
  return () => ro.disconnect();
}

/** Calls cb once, the first time the element comes near the viewport. */
export function whenNear(el, cb, margin = '300px') {
  if (!('IntersectionObserver' in window)) { cb(); return; }
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) { io.disconnect(); cb(); }
  }, { rootMargin: margin });
  io.observe(el);
}

/** Calls cb(isVisible) whenever visibility changes. */
export function watchVisible(el, cb, threshold = 0.15) {
  if (!('IntersectionObserver' in window)) { cb(true); return; }
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) cb(e.isIntersecting);
  }, { threshold });
  io.observe(el);
}

/** A radio group made of buttons with data-value. Arrow keys move the selection. */
export function segmented(root, { value, onChange }) {
  const buttons = $$('button', root);
  let current = value;
  const set = (v, fire) => {
    current = v;
    for (const b of buttons) {
      const on = b.dataset.value === String(v);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    }
    if (fire) onChange(v);
  };
  for (const b of buttons) {
    b.setAttribute('role', 'radio');
    b.addEventListener('click', () => { if (b.dataset.value !== String(current)) set(b.dataset.value, true); });
    b.addEventListener('keydown', (e) => {
      const i = buttons.indexOf(b);
      let j = -1;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') j = (i + 1) % buttons.length;
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') j = (i - 1 + buttons.length) % buttons.length;
      if (j >= 0) { e.preventDefault(); buttons[j].focus(); set(buttons[j].dataset.value, true); }
    });
  }
  set(value, false);
  return { set: (v) => set(v, false), get: () => current };
}

// ------------------------------------------------------------------ number formats

export const fmt = {
  fixed: (v, d = 2) => (v === null || v === undefined ? '–' : Number(v).toFixed(d)),
  pct: (v, d = 1) => `${(v * 100).toFixed(d)}%`,
  pctRaw: (v, d = 1) => `${Number(v).toFixed(d)}%`,
  int: (v) => Math.round(v).toLocaleString('en-US'),
  signed: (v, d = 2) => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(d)}`,
  x: (v, d = 2) => `${Number(v).toFixed(d)}×`,
};

// ------------------------------------------------------------------ tooltip

let tipEl = null;
function tip() {
  if (!tipEl) tipEl = document.querySelector('.tooltip');
  return tipEl;
}

/**
 * Shows the shared tooltip. content = { title, rows: [[label, value], ...], note }.
 * at = {x, y} in client coordinates.
 */
export function showTip(content, at) {
  const el = tip();
  if (!el) return;
  clear(el);
  if (content.title) el.appendChild(h('div', { class: 'tt-title', text: content.title }));
  for (const [label, value] of content.rows || []) {
    el.appendChild(h('div', { class: 'tt-row' }, h('span', { text: label }), h('b', { text: value })));
  }
  if (content.note) el.appendChild(h('div', { class: 'tt-note', text: content.note }));
  el.hidden = false;
  const r = el.getBoundingClientRect();
  let x = at.x + 14;
  let y = at.y + 14;
  if (x + r.width > window.innerWidth - 8) x = at.x - r.width - 14;
  if (y + r.height > window.innerHeight - 8) y = at.y - r.height - 14;
  el.style.left = `${Math.max(8, x)}px`;
  el.style.top = `${Math.max(8, y)}px`;
}

export function hideTip() {
  const el = tip();
  if (el) el.hidden = true;
}

/** Tooltip position for keyboard focus: just right of the element's box. */
export function anchorOf(node) {
  const r = node.getBoundingClientRect();
  return { x: r.right, y: r.top };
}

// ------------------------------------------------------------------ scales

export function niceStep(span, count) {
  const raw = span / Math.max(1, count);
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  const nice = f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10;
  return nice * pow;
}

export function linearTicks(min, max, count = 5) {
  const step = niceStep(max - min, count);
  const out = [];
  const start = Math.ceil(min / step - 1e-9) * step;
  for (let v = start; v <= max + step * 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}

export function linear(d0, d1, r0, r1) {
  const f = (v) => r0 + ((v - d0) / (d1 - d0)) * (r1 - r0);
  f.invert = (p) => d0 + ((p - r0) / (r1 - r0)) * (d1 - d0);
  f.ticks = (n = 5) => linearTicks(d0, d1, n);
  f.domain = [d0, d1];
  f.range = [r0, r1];
  return f;
}

export function log10(d0, d1, r0, r1) {
  const l0 = Math.log10(d0);
  const l1 = Math.log10(d1);
  const f = (v) => r0 + ((Math.log10(v) - l0) / (l1 - l0)) * (r1 - r0);
  f.invert = (p) => 10 ** (l0 + ((p - r0) / (r1 - r0)) * (l1 - l0));
  f.ticks = () => {
    const out = [];
    for (let e = Math.floor(l0); e <= Math.ceil(l1); e++) {
      for (const m of [1, 2, 5]) {
        const v = m * 10 ** e;
        if (v >= d0 * 0.999 && v <= d1 * 1.001) out.push(v);
      }
    }
    return out;
  };
  f.domain = [d0, d1];
  f.range = [r0, r1];
  return f;
}

// ------------------------------------------------------------------ tables

/** Renders a plain data table: headers = [..], rows = [[..], ..]. */
export function renderTable(container, headers, rows, caption) {
  clear(container);
  const table = h('table', {},
    caption ? h('caption', { class: 'visually-hidden', text: caption }) : null,
    h('thead', {}, h('tr', {}, headers.map((c) => h('th', { scope: 'col', text: c })))),
    h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c, i) => (i === 0 ? h('th', { scope: 'row', text: String(c) }) : h('td', { text: String(c) })))))),
  );
  container.appendChild(h('div', { class: 'tw' }, table));
}

// ------------------------------------------------------------------ canvas

/** Sizes a canvas for the device pixel ratio and returns its 2D context in CSS pixels. */
export function fitCanvas(canvas, width, height) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

// ------------------------------------------------------------------ random numbers

/** Small seeded generator (mulberry32), so the toy figures are reproducible. */
export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.normal = () => {
    let u = 0;
    while (u === 0) u = next();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * next());
  };
  return next;
}

export function easeOutCubic(t) { return 1 - (1 - t) ** 3; }
export function easeInOut(t) { return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2; }
