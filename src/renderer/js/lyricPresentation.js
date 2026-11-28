(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GlassWaveLyricPresentation = api;
})(typeof window === 'object' ? window : globalThis, () => {
  'use strict';

  const palettes = {
    ice: { normal: '#eff7ff', highlight: '#64eaff' },
    purple: { normal: '#fff3ff', highlight: '#dc86ff' },
    gold: { normal: '#fff4d9', highlight: '#ffd04b' }
  };
  function widgetSettings(value = {}) {
    if (!value || typeof value !== 'object') value = {};
    const color = (key, fallback) => /^#[a-f0-9]{6}$/i.test(value[key] || '') ? value[key] : fallback;
    const number = (key, min, max, fallback) => typeof value[key] === 'number' && Number.isFinite(value[key]) ? Math.max(min, Math.min(max, value[key])) : fallback;
    return {
      enabled: value.enabled === true, pinned: value.pinned !== false,
      normal: color('normal', palettes.ice.normal), highlight: color('highlight', palettes.ice.highlight),
      background: number('background', 0, 85, 0), size: number('size', 18, 42, 28),
      x: number('x', -32000, 32000, null), y: number('y', -32000, 32000, null)
    };
  }

  // Advance against the frame clock and correct against the media clock every frame.
  // Only word fill uses this estimate; line selection always uses the source position.
  class FillClock {
    reset() { this.time = null; }
    sample(ms, now, rate, damping) {
      const elapsed = now - this.stamp;
      const previous = this.time;
      this.stamp = now;
      if (previous == null || !damping || !(rate > 0) || !(elapsed > 0 && elapsed < 160) ||
          Math.abs(ms - previous - elapsed * rate) > 120) {
        this.time = ms;
      } else {
        const predicted = previous + elapsed * rate;
        const corrected = predicted + (ms - predicted) * -Math.expm1(-elapsed / damping);
        this.time = Math.min(ms + 12, Math.max(ms - 18, previous, corrected));
      }
      return this.time;
    }
  }

  // Carry residual frame time so floating-point and refresh-rate differences cannot halve cadence.
  function frameDeadline(previous, now, fps = 120) {
    const step = 1000 / fps;
    if (previous == null || now - previous > 160) return now;
    const steps = Math.floor((now - previous + .6) / step);
    return steps > 0 ? previous + steps * step : null;
  }

  function mountWordText(target, words) {
    const doc = target.ownerDocument || document;
    return words.map(word => {
      const node = doc.createElement('span');
      node.className = 'lyric-word';
      node.textContent = word.text;
      target.appendChild(node);
      return node;
    });
  }

  function addWordFill(node, word) {
    const doc = node.ownerDocument || document;
    const fill = doc.createElement('span');
    fill.className = 'lyric-word-fill';
    fill.textContent = word.text;
    fill.setAttribute('aria-hidden', 'true');
    node.appendChild(fill);
    return { word, fill, progress: -1 };
  }

  function mountLine(target, line, karaoke) {
    target.replaceChildren();
    if (!karaoke || !line.words?.length) {
      target.textContent = line.text;
      return [];
    }
    return mountWordText(target, line.words).map((node, i) => addWordFill(node, line.words[i]));
  }

  function paintWords(items, actual, smooth, progressAt) {
    for (const item of items) {
      // Preserve exact starts and completions, including short syllables.
      const progress = actual < item.word.start ? 0 : actual >= item.word.end ? 1 :
        Math.round(progressAt(item.word, smooth) * 1000) / 1000;
      if (progress === item.progress) continue;
      item.fill.style.clipPath = `inset(0 ${(1 - progress) * 100}% 0 0)`;
      item.progress = progress;
    }
  }
  return { palettes, widgetSettings, FillClock, frameDeadline, mountWordText, addWordFill, mountLine, paintWords };
});
