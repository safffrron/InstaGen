// The opening comparison: full attention against InstaGen on the same seed.

import { $, h, clear, segmented, reducedMotion, watchVisible } from './lib.js';
import { createCompare } from './compare.js';

const PICKS = [
  { id: 'd22-13', name: 'Waterfall' },
  { id: 'd22-02', name: 'A couple in the rain' },
  { id: 'd22-07', name: 'A cat and a dog' },
];

export async function initHero(fig, data) {
  const gallery = await data.gallery;
  const byId = Object.fromEntries(gallery.prompts.map((p) => [p.id, p]));
  const cmp = createCompare($('[data-role=compare]', fig));
  cmp.a.muted = true;
  cmp.b.muted = true;
  const stats = $('[data-role=stats]', fig);
  const chipsRoot = $('[data-role=prompts]', fig);

  clear(chipsRoot);
  for (const p of PICKS) {
    chipsRoot.appendChild(h('button', { type: 'button', class: 'chip', 'data-value': p.id, text: p.name }));
  }
  const playBtn = h('button', { type: 'button', class: 'chip', 'aria-label': 'Pause the videos', text: 'Pause' });
  chipsRoot.parentElement.insertBefore(h('div', { class: 'chips' }, playBtn), stats);

  let first = true;

  async function show(id) {
    const p = byId[id];
    const dense = p.methods.find((m) => m.key === 'dense');
    const ig = p.methods.find((m) => m.key === 'instagen');
    const density = Math.round(ig.density * 100);
    await cmp.load({
      srcA: dense.video,
      srcB: ig.video,
      posterA: dense.poster,
      posterB: ig.poster,
      tagA: [h('span', { text: 'Full attention' }), h('small', { text: '100% of attention, every step' })],
      tagB: [h('span', { text: 'InstaGen' }), h('small', { text: `${density}% of attention, no dense steps` })],
    });
    clear(stats);
    stats.append(
      'PSNR ', h('strong', { text: `${ig.psnr.toFixed(1)} dB` }),
      h('span', { class: 'sep', 'aria-hidden': 'true', text: '   ' }),
      'SSIM ', h('strong', { text: ig.ssim.toFixed(3) }),
      h('span', { class: 'sep', 'aria-hidden': 'true', text: '   ' }),
      'LPIPS ', h('strong', { text: ig.lpips.toFixed(3) }),
      h('span', { class: 'quiet', text: '  against full attention' }),
    );
    if (!reducedMotion.matches || !first) cmp.play();
    if (first) {
      first = false;
      if (reducedMotion.matches) {
        playBtn.textContent = 'Play';
      } else {
        cmp.a.addEventListener('playing', () => cmp.intro(), { once: true });
      }
    }
  }

  const seg = segmented(chipsRoot, { value: PICKS[0].id, onChange: (v) => show(v) });
  seg.set(PICKS[0].id);

  let userPaused = reducedMotion.matches;
  playBtn.addEventListener('click', () => {
    if (cmp.a.paused) { userPaused = false; cmp.play(); } else { userPaused = true; cmp.pause(); }
  });
  const syncLabel = () => {
    const paused = cmp.a.paused;
    playBtn.textContent = paused ? 'Play' : 'Pause';
    playBtn.setAttribute('aria-label', paused ? 'Play the videos' : 'Pause the videos');
  };
  cmp.a.addEventListener('play', syncLabel);
  cmp.a.addEventListener('pause', syncLabel);

  // Don't decode video nobody is looking at.
  watchVisible(fig, (visible) => {
    if (!visible && !cmp.a.paused) cmp.pause();
    else if (visible && cmp.a.paused && !userPaused && !reducedMotion.matches && !first) cmp.play();
  });

  await show(PICKS[0].id);
}
