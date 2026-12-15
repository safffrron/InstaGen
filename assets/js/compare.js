// Two synchronized videos with a draggable seam: video A on the left, video B on the right.

import { easeOutCubic, reducedMotion } from './lib.js';

export function createCompare(root) {
  const a = root.querySelector('.compare-a');
  const b = root.querySelector('.compare-b');
  const seam = root.querySelector('.seam');
  const tagA = root.querySelector('.compare-tag.is-a');
  const tagB = root.querySelector('.compare-tag.is-b');
  let pos = 50;
  let touched = false;
  let dragging = false;
  let syncing = 0;

  const setPos = (p) => {
    pos = Math.max(0, Math.min(100, p));
    root.style.setProperty('--seam', `${pos}%`);
    seam.setAttribute('aria-valuenow', String(Math.round(pos)));
    seam.setAttribute('aria-valuetext', `${Math.round(pos)}% full attention on the left`);
  };

  const fromEvent = (e) => {
    const r = root.getBoundingClientRect();
    setPos(((e.clientX - r.left) / r.width) * 100);
  };

  root.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    dragging = true;
    touched = true;
    root.setPointerCapture(e.pointerId);
    fromEvent(e);
  });
  root.addEventListener('pointermove', (e) => { if (dragging) fromEvent(e); });
  const end = () => { dragging = false; };
  root.addEventListener('pointerup', end);
  root.addEventListener('pointercancel', end);

  seam.addEventListener('keydown', (e) => {
    const step = e.shiftKey ? 10 : 2;
    let p = null;
    if (e.key === 'ArrowLeft') p = pos - step;
    if (e.key === 'ArrowRight') p = pos + step;
    if (e.key === 'Home') p = 0;
    if (e.key === 'End') p = 100;
    if (p !== null) { e.preventDefault(); touched = true; setPos(p); }
  });

  // Keep B on A's clock. Small drifts are left alone; seeking every frame would stutter.
  const follow = () => {
    if (Math.abs(b.currentTime - a.currentTime) > 0.07) b.currentTime = a.currentTime;
  };
  const loop = () => {
    follow();
    syncing = a.paused ? 0 : requestAnimationFrame(loop);
  };
  a.addEventListener('play', () => { b.play().catch(() => {}); if (!syncing) syncing = requestAnimationFrame(loop); });
  a.addEventListener('pause', () => { b.pause(); follow(); });
  a.addEventListener('seeked', follow);
  a.addEventListener('ratechange', () => { b.playbackRate = a.playbackRate; });

  async function load({ srcA, srcB, posterA, posterB, tagA: ta, tagB: tb }) {
    const t = a.currentTime || 0;
    const wasPlaying = !a.paused;
    a.poster = posterA || '';
    b.poster = posterB || '';
    if (a.getAttribute('src') !== srcA) a.src = srcA;
    if (b.getAttribute('src') !== srcB) b.src = srcB;
    if (tagA && ta) { tagA.replaceChildren(...ta); }
    if (tagB && tb) { tagB.replaceChildren(...tb); }
    await Promise.all([ready(a), ready(b)]);
    if (a.duration && t < a.duration) a.currentTime = t;
    b.currentTime = a.currentTime;
    return wasPlaying;
  }

  function play() { return a.play().catch(() => {}); }
  function pause() { a.pause(); }

  /** One sweep of the seam, used once when the hero first plays. */
  function intro(from = 84, to = 50, ms = 1300) {
    if (reducedMotion.matches || touched) { setPos(to); return; }
    setPos(from);
    const t0 = performance.now();
    const step = (now) => {
      if (touched) return;
      const k = Math.min(1, (now - t0) / ms);
      setPos(from + (to - from) * easeOutCubic(k));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  setPos(50);
  return { load, play, pause, setPos, intro, a, b, get pos() { return pos; } };
}

function ready(video) {
  return new Promise((resolve) => {
    if (video.readyState >= 2) { resolve(); return; }
    const done = () => { video.removeEventListener('loadeddata', done); video.removeEventListener('error', done); resolve(); };
    video.addEventListener('loadeddata', done);
    video.addEventListener('error', done);
  });
}

/** Builds the markup for a comparison block (used by the gallery's side-by-side view). */
export function compareMarkup(h) {
  return h('div', { class: 'compare' },
    h('video', { class: 'compare-a', muted: true, playsinline: true, loop: true, preload: 'auto' }),
    h('video', { class: 'compare-b', muted: true, playsinline: true, loop: true, preload: 'auto' }),
    h('span', { class: 'compare-tag is-a' }),
    h('span', { class: 'compare-tag is-b' }),
    h('div', { class: 'seam', role: 'slider', tabindex: 0, 'aria-label': 'Move the comparison seam', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': 50 },
      h('span', { class: 'seam-grip', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'))));
}
