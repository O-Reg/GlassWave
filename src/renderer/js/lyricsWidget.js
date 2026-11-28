(() => {
  'use strict';
  const api = window.lyricsWidgetAPI;
  const timing = window.GlassWaveLyricTiming;
  const present = window.GlassWaveLyricPresentation;
  const surface = document.getElementById('desktop-lyrics');
  const current = document.getElementById('desktop-current');
  const translation = document.getElementById('desktop-translation');
  const pin = document.querySelector('[data-action="pin"]');
  const fillClock = new present.FillClock();
  let lyrics = null, playback = null, lineIndex = null, words = [], frame = null, lastFrame = null;
  let lastMs = null;

  function render(now) {
    const elapsed = playback?.playing ? Math.min(320, Math.max(0, Date.now() - playback.stamp)) * playback.rate : 0;
    const ms = Math.max(0, (playback?.ms || 0) + elapsed - (playback?.offset || 0));
    const lines = lyrics?.document?.lines;
    const index = !lines?.length ? -1 : lyrics.document.timed ? timing.locate(lines, ms) : 0;
    if (index !== lineIndex) {
      lineIndex = index;
      const line = lines?.[index];
      words = line ? present.mountLine(current, line, lyrics.karaoke) : [];
      if (!line) current.textContent = lines?.length ? '♪' : (lyrics?.message || '等待播放');
      translation.textContent = lyrics?.translation && line?.translation || '';
      translation.hidden = !translation.textContent;
    }
    if (words.length && (ms !== lastMs || playback?.playing)) {
      present.paintWords(words, ms, fillClock.sample(ms, now, playback?.playing ? playback.rate : 0, lyrics.damping), timing.wordProgress);
    }
    lastMs = ms;
  }
  function schedule() {
    if (document.hidden || !playback?.playing || !lyrics?.document?.timed || !lyrics.document.lines.length) {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = lastFrame = null;
      return;
    }
    if (frame !== null) return;
    frame = requestAnimationFrame(now => {
      frame = null;
      const next = present.frameDeadline(lastFrame, now, lyrics?.document?.wordTimed && lyrics.karaoke ? 120 : 60);
      if (next !== null) { lastFrame = next; render(now); }
      schedule();
    });
  }
  api.onOptions(value => {
    const opts = present.widgetSettings(value);
    surface.style.setProperty('--lyric-normal', opts.normal);
    surface.style.setProperty('--lyric-highlight', opts.highlight);
    surface.style.setProperty('--widget-background', opts.background / 100);
    surface.style.setProperty('--widget-size', opts.size + 'px');
    pin.setAttribute('aria-pressed', String(opts.pinned));
    pin.title = opts.pinned ? '取消置顶' : '保持置顶';
    pin.setAttribute('aria-label', pin.title);
  });
  api.onLyrics(value => {
    lyrics = value;
    lineIndex = lastMs = null;
    fillClock.reset();
    render(performance.now());
    schedule();
  });
  api.onPlayback(value => {
    playback = value;
    if (value?.reset) fillClock.reset();
    render(performance.now());
    schedule();
  });
  document.addEventListener('visibilitychange', schedule);
  for (const button of document.querySelectorAll('[data-action]')) {
    button.addEventListener('click', () => api.action(button.dataset.action));
  }
})();
