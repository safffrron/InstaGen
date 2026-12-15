// Figure 4: synchronized videos for one prompt, every method against full attention.

import { $, h, clear, segmented, whenNear, watchVisible, reducedMotion } from './lib.js';
import { createCompare, compareMarkup } from './compare.js';

const SHORT = {
  'd22-13': 'Waterfall',
  'd22-02': 'Couple in the rain',
  'd22-07': 'Cat and dog',
  'd22-12': 'Water balloon',
  'd22-01': 'Shark, Hokusai style',
  'd22-18': 'Bear and salmon',
  'd22-22': 'Panda in a café',
};

const DEFAULT_ON = ['svg2', 'ear', 'svoo', 'rect', 'instagen'];
const OURS = new Set(['instagen', 'instagen_svoo']);

function subline(m) {
  if (m.key === 'dense') return 'Reference: 100% of attention';
  const dens = `${Math.round(m.density * 100)}% attention`;
  const warm = m.dense_call_share > 0 ? `${Math.round(m.dense_call_share * 100)}% of calls dense` : 'no dense calls';
  return `${dens}, ${warm}`;
}

export async function initGallery(fig, data) {
  const gallery = await data.gallery;
  const prompts = gallery.prompts;
  const thumbsRoot = $('[data-role=prompts]', fig);
  const promptText = $('[data-role=prompt-text]', fig);
  const methodsRoot = $('[data-role=methods]', fig);
  const tilesRoot = $('[data-role=tiles]', fig);
  const playBtn = $('[data-role=play]', fig);
  const scrub = $('[data-role=scrub]', fig);
  const speedRoot = $('[data-role=speed]', fig);

  const state = {
    prompt: prompts[0].id,
    on: new Set(DEFAULT_ON),
    playing: !reducedMotion.matches,
    rate: 1,
    focus: null,           // method key shown side by side with full attention
    loaded: false,
  };
  let videos = [];         // [{key, el}] in tile order; videos[0] is full attention (the clock)
  let raf = 0;
  let focusCmp = null;

  // ---------------------------------------------------------------- prompt thumbnails
  for (const p of prompts) {
    thumbsRoot.appendChild(h('button', { type: 'button', class: 'thumb', 'data-value': p.id, 'aria-label': p.prompt },
      h('img', { src: p.thumb, alt: '', loading: 'lazy', width: 132, height: 74 }),
      h('span', { text: SHORT[p.id] || p.id })));
  }
  segmented(thumbsRoot, { value: state.prompt, onChange: (v) => { state.prompt = v; render(); } });

  // ---------------------------------------------------------------- method chips
  const methodList = prompts[0].methods.filter((m) => m.key !== 'dense');
  for (const m of methodList) {
    const chip = h('button', { type: 'button', class: 'chip', 'aria-pressed': state.on.has(m.key) ? 'true' : 'false', title: m.description },
      h('span', { class: 'swatch', style: { background: OURS.has(m.key) ? 'var(--sampled)' : 'var(--base)' } }),
      m.label);
    chip.addEventListener('click', () => {
      if (state.on.has(m.key)) state.on.delete(m.key); else state.on.add(m.key);
      chip.setAttribute('aria-pressed', state.on.has(m.key) ? 'true' : 'false');
      if (state.focus && !state.on.has(state.focus)) state.focus = null;
      render();
    });
    methodsRoot.appendChild(chip);
  }

  playBtn.textContent = state.playing ? 'Pause' : 'Play';
  playBtn.setAttribute('aria-label', state.playing ? 'Pause' : 'Play');
  segmented(speedRoot, { value: '1', onChange: (v) => { state.rate = +v; for (const v2 of allVideos()) v2.playbackRate = state.rate; } });

  // ---------------------------------------------------------------- playback
  function allVideos() {
    const list = videos.map((v) => v.el);
    if (focusCmp) list.push(focusCmp.a, focusCmp.b);
    return list;
  }
  function clock() { return focusCmp ? focusCmp.a : videos[0] && videos[0].el; }

  function tick() {
    const c = clock();
    if (c && c.duration) {
      if (!focusCmp) {
        for (let i = 1; i < videos.length; i++) {
          const v = videos[i].el;
          if (Math.abs(v.currentTime - c.currentTime) > 0.07) v.currentTime = c.currentTime;
        }
      }
      if (document.activeElement !== scrub) scrub.value = String(Math.round((c.currentTime / c.duration) * 1000));
    }
    raf = state.playing ? requestAnimationFrame(tick) : 0;
  }

  function play() {
    state.playing = true;
    for (const v of allVideos()) v.play().catch(() => {});
    playBtn.textContent = 'Pause';
    playBtn.setAttribute('aria-label', 'Pause');
    if (!raf) raf = requestAnimationFrame(tick);
  }
  function pause() {
    state.playing = false;
    for (const v of allVideos()) v.pause();
    playBtn.textContent = 'Play';
    playBtn.setAttribute('aria-label', 'Play');
    const c = clock();
    if (c && !focusCmp) for (const v of videos) v.el.currentTime = c.currentTime;
  }
  playBtn.addEventListener('click', () => (state.playing ? pause() : play()));
  scrub.addEventListener('input', () => {
    const c = clock();
    if (!c || !c.duration) return;
    const t = (+scrub.value / 1000) * c.duration;
    for (const v of allVideos()) v.currentTime = t;
  });

  // ---------------------------------------------------------------- rendering
  function makeVideo(m) {
    const v = h('video', { muted: true, playsinline: true, loop: true, preload: state.loaded ? 'auto' : 'none', poster: m.poster, 'aria-label': `${m.label} video` });
    v.muted = true;
    v.playbackRate = state.rate;
    if (state.loaded) v.src = m.video;
    else v.dataset.src = m.video;
    return v;
  }

  function tile(m) {
    const isRef = m.key === 'dense';
    const v = makeVideo(m);
    const name = h('span', { class: 'tile-name' },
      h('span', { class: 'swatch', style: { background: isRef ? 'var(--ink)' : OURS.has(m.key) ? 'var(--sampled)' : 'var(--base)' } }),
      isRef ? 'Full attention' : m.label);
    const num = h('span', { class: 'tile-num', text: isRef ? '' : `PSNR ${m.psnr.toFixed(2)} dB` });
    const el = h(isRef ? 'div' : 'button', { class: `tile${isRef ? ' is-ref' : ''}`, type: isRef ? undefined : 'button', 'aria-label': isRef ? undefined : `Compare ${m.label} with full attention` },
      v,
      h('div', { class: 'tile-meta' }, name, num),
      h('div', { class: 'tile-sub', text: subline(m) }));
    if (!isRef) el.addEventListener('click', () => { state.focus = m.key; render(); });
    return { key: m.key, el: v, tile: el };
  }

  function renderPromptText(p) {
    clear(promptText);
    promptText.append(`“${p.prompt}”`, h('span', { class: 'dim', text: `VBench: ${p.dimension}` }));
  }

  async function render() {
    const p = prompts.find((x) => x.id === state.prompt);
    renderPromptText(p);
    const t = clock() && clock().currentTime ? clock().currentTime : 0;
    for (const v of allVideos()) { v.pause(); v.removeAttribute('src'); v.load(); }
    videos = [];
    focusCmp = null;
    clear(tilesRoot);

    if (state.focus) {
      const m = p.methods.find((x) => x.key === state.focus);
      const dense = p.methods.find((x) => x.key === 'dense');
      const block = compareMarkup(h);
      const back = h('button', { type: 'button', class: 'btn-quiet', text: 'Back to all videos' });
      back.addEventListener('click', () => { state.focus = null; render(); });
      tilesRoot.style.display = 'block';
      tilesRoot.append(h('div', { class: 'focus-view' },
        h('div', { class: 'focus-head' },
          h('span', { text: `Full attention (left) and ${m.label} (right): PSNR ${m.psnr.toFixed(2)} dB, SSIM ${m.ssim.toFixed(3)}, LPIPS ${m.lpips.toFixed(3)}. Drag the seam.` }),
          back),
        block));
      focusCmp = createCompare(block);
      focusCmp.a.muted = true;
      focusCmp.b.muted = true;
      focusCmp.a.playbackRate = state.rate;
      focusCmp.b.playbackRate = state.rate;
      await focusCmp.load({
        srcA: dense.video, srcB: m.video, posterA: dense.poster, posterB: m.poster,
        tagA: [h('span', { text: 'Full attention' })],
        tagB: [h('span', { text: m.label }), h('small', { text: subline(m) })],
      });
      if (t) focusCmp.a.currentTime = t;
      if (state.playing) play(); else pause();
      back.focus({ preventScroll: true });
      return;
    }

    tilesRoot.style.display = '';
    const shown = p.methods.filter((m) => m.key === 'dense' || state.on.has(m.key));
    for (const m of shown) {
      const tl = tile(m);
      videos.push(tl);
      tilesRoot.appendChild(tl.tile);
    }
    if (!state.loaded) return;
    // Start at once; each video joins the reference clock as soon as its first frame arrives,
    // so one slow download never holds back the others.
    for (const v of videos) {
      const join = () => {
        const c = clock();
        const at = c && c !== v.el && c.readyState >= 1 ? c.currentTime : t;
        try { v.el.currentTime = at; } catch (e) { /* not seekable yet */ }
        if (state.playing) v.el.play().catch(() => {});
      };
      if (v.el.readyState >= 1) join(); else v.el.addEventListener('loadedmetadata', join, { once: true });
    }
    if (state.playing) play(); else pause();
  }

  // Load the videos only when the figure is close to the screen.
  render();
  whenNear(fig, () => {
    state.loaded = true;
    render();
  }, '200px');
  let wasPlaying = state.playing;
  watchVisible(fig, (visible) => {
    if (!state.loaded) return;
    if (!visible) { wasPlaying = state.playing; if (state.playing) pause(); state.playing = false; }
    else if (wasPlaying) play();
  }, 0.05);
}
