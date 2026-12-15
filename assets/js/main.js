// Page setup: theme, math, citation copy, and the interactive figures.

import { $, $$, h } from './lib.js';
import { initHero } from './fig-hero.js';
import { initEstimator } from './fig-estimator.js';
import { initErrorDensity } from './fig-error.js';
import { initSharing } from './fig-sharing.js';
import { initGallery } from './fig-gallery.js';
import { initFrontier } from './fig-frontier.js';
import { initPlugin } from './fig-plugin.js';
import { initWarmup } from './fig-warmup.js';

// ------------------------------------------------------------------ theme

function setupTheme() {
  const btn = $('.theme-toggle');
  const root = document.documentElement;
  const render = () => {
    const dark = root.getAttribute('data-theme') === 'dark';
    btn.textContent = dark ? 'Light' : 'Dark';
    btn.setAttribute('aria-pressed', dark ? 'true' : 'false');
    btn.setAttribute('aria-label', dark ? 'Switch to the light theme' : 'Switch to the dark theme');
  };
  btn.addEventListener('click', () => {
    const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    try { localStorage.setItem('instagen-theme', next); } catch (e) { /* private mode */ }
    render();
    document.dispatchEvent(new CustomEvent('themechange'));
  });
  render();
}

// ------------------------------------------------------------------ math

function renderMath() {
  const k = window.katex;
  if (!k) return false;
  for (const el of $$('.m')) {
    const tex = el.dataset.tex || el.textContent;
    el.dataset.tex = tex;
    try { k.render(tex, el, { throwOnError: false, displayMode: false }); } catch (e) { /* keep the TeX text */ }
  }
  for (const el of $$('.eq')) {
    try { k.render(el.dataset.tex, el, { throwOnError: false, displayMode: true }); } catch (e) { /* fallback below */ }
  }
  return true;
}

function setupMath() {
  for (const el of $$('.eq')) {
    // Shown only if KaTeX never loads (offline, blocked CDN).
    el.appendChild(h('span', { class: 'eq-fallback', text: el.dataset.tex }));
  }
  if (!renderMath()) window.addEventListener('load', renderMath, { once: true });
}

// ------------------------------------------------------------------ citation

function setupCopy() {
  for (const btn of $$('[data-copy]')) {
    btn.addEventListener('click', async () => {
      const text = $(btn.dataset.copy).textContent;
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = 'Copied';
      } catch (e) {
        btn.textContent = 'Select and copy';
      }
      setTimeout(() => { btn.textContent = 'Copy'; }, 1600);
    });
  }
}

// ------------------------------------------------------------------ figures

const FIGURES = {
  hero: initHero,
  estimator: initEstimator,
  'error-density': initErrorDensity,
  sharing: initSharing,
  gallery: initGallery,
  frontier: initFrontier,
  plugin: initPlugin,
  warmup: initWarmup,
};

async function loadJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json();
}

function figureError(fig, err) {
  console.error(err);
  const body = fig.querySelector('.fig-body') || fig;
  body.appendChild(h('p', { class: 'placeholder', text: 'This figure could not load. Reload the page to try again.' }));
}

function setupFigures() {
  const data = {
    gallery: loadJSON('assets/data/gallery.json'),
    results: loadJSON('assets/data/results.json'),
  };
  // Avoid unhandled-rejection noise; each figure reports its own failure.
  data.gallery.catch(() => {});
  data.results.catch(() => {});
  for (const fig of $$('[data-figure]')) {
    const init = FIGURES[fig.dataset.figure];
    if (!init) continue;
    Promise.resolve().then(() => init(fig, data)).catch((err) => figureError(fig, err));
  }
}

setupTheme();
setupMath();
setupCopy();
setupFigures();
