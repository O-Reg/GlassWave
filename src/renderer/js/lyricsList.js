(() => {
  'use strict';
  const present = window.GlassWaveLyricPresentation;
  class LyricsList {
    constructor(player, seek) {
      this.element = document.createElement('section');
      this.element.className = 'lyrics-list';
      this.element.setAttribute('aria-label', '滚动歌词');
      this.element.hidden = true;
      this.element.innerHTML = '<div class="lyrics-scroll-container lyrics-list-scroll" tabindex="0"></div><button type="button" class="lyrics-list-follow" hidden>回到当前句</button>';
      this.scroll = this.element.firstElementChild;
      this.follow = this.element.lastElementChild;
      this.index = -1;
      this.followTarget = null;
      this.lastPanEnd = -Infinity;
      this.rows = [];
      this.words = [];
      this.follow.onclick = () => { this.follow.hidden = true; this.center(true); };
      const stopFollowing = () => {
        if (!this.document?.timed || !this.follow.hidden) return;
        this.follow.hidden = false;
        this.followTarget = null;
        this.scroll.scrollTo({ top: this.scroll.scrollTop, behavior: 'instant' });
      };
      this.bindPan(stopFollowing);
      this.scroll.addEventListener('wheel', stopFollowing, { passive: true });
      this.scroll.addEventListener('touchstart', stopFollowing, { passive: true });
      this.scroll.addEventListener('keydown', event => {
        if (['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown'].includes(event.key)) stopFollowing();
      });
      this.scroll.addEventListener('dblclick', event => {
        event.stopPropagation();
        const row = event.target.closest('[data-line]');
        if (this.document?.timed && row && performance.now() - this.lastPanEnd >= 400) {
          seek(this.document.lines[Number(row.dataset.line)].start);
        }
      });
      player.appendChild(this.element);
    }

    bindPan(stopFollowing) {
      const scroll = this.scroll;
      let pan = null;
      scroll.addEventListener('pointerdown', event => {
        if (event.pointerType !== 'mouse' || event.button !== 0 || !this.rows.length) return;
        if (event.clientX - scroll.getBoundingClientRect().left >= scroll.clientWidth) {
          stopFollowing();
          return;
        }
        pan = { pointer: event.pointerId, y: event.clientY, top: scroll.scrollTop, started: false };
      });
      scroll.addEventListener('pointermove', event => {
        if (pan?.pointer !== event.pointerId) return;
        const dy = event.clientY - pan.y;
        if (!pan.started) {
          if (Math.abs(dy) < 5) return;
          stopFollowing();
          pan.started = true;
          scroll.setPointerCapture(event.pointerId);
          scroll.classList.add('is-panning');
        }
        scroll.scrollTop = pan.top - dy;
      });
      const finish = event => {
        if (pan?.pointer !== event.pointerId) return;
        if (pan.started) this.lastPanEnd = performance.now();
        pan = null;
        scroll.classList.remove('is-panning');
      };
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) scroll.addEventListener(type, finish);
      scroll.addEventListener('pointerleave', event => { if (!pan?.started) finish(event); });
    }

    setDocument(doc, settings, message) {
      if (doc === this.document && this.showTranslation === settings.translation && this.message === message) return;
      this.document = doc;
      this.showTranslation = settings.translation;
      this.message = message;
      this.index = -1;
      this.followTarget = null;
      this.words = [];
      this.follow.hidden = true;
      const rows = document.createDocumentFragment();
      this.rows = (doc?.lines || []).map((line, index) => {
        const row = document.createElement('div');
        row.className = 'lyrics-list-row';
        row.dataset.line = index;
        const original = document.createElement('div');
        original.className = 'lyric-original';
        if (line.words?.length) present.mountWordText(original, line.words);
        else original.textContent = line.text;
        row.appendChild(original);
        if (this.showTranslation && line.translation) {
          const translation = document.createElement('div');
          translation.className = 'lyric-translation';
          translation.textContent = line.translation;
          row.appendChild(translation);
        }
        rows.appendChild(row);
        return row;
      });
      this.scroll.replaceChildren(rows);
      if (!this.rows.length) this.scroll.textContent = message;
      this.scroll.scrollTop = 0;
    }

    canAnimate() {
      return this.element.dataset.animation !== 'none' && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    center(smooth = false) {
      const row = this.rows[this.index];
      if (!row || this.element.hidden || !this.follow.hidden) return;
      const { clientHeight, scrollHeight } = this.scroll;
      if (!clientHeight) return;
      const centered = row.offsetTop + row.offsetHeight / 2 - clientHeight / 2;
      const target = Math.round(Math.max(0, Math.min(scrollHeight - clientHeight, centered)));
      // Ignore unchanged targets from unrelated UI or layout notifications.
      if (target === this.followTarget) return;
      this.followTarget = target;
      this.scroll.scrollTo({ top: target, behavior: smooth && this.canAnimate() ? 'smooth' : 'instant' });
    }

    render(index, actual, smooth, karaoke, immediate) {
      if (index !== this.index || karaoke !== this.karaoke) {
        const previous = this.rows[this.index];
        const current = this.rows[index];
        if (previous) {
          previous.classList.remove('is-current');
          previous.removeAttribute('aria-current');
        }
        const outgoing = this.words;
        if (outgoing.length) {
          const removeFills = () => { for (const { fill } of outgoing) fill.remove(); };
          if (immediate || previous === current || !this.canAnimate()) removeFills();
          else setTimeout(removeFills, 180);
        }
        this.index = index;
        this.karaoke = karaoke;
        this.words = [];
        if (current) {
          current.classList.add('is-current');
          current.setAttribute('aria-current', 'true');
          const original = current.firstElementChild;
          if (karaoke) {
            this.words = this.document.lines[index].words.map((word, i) => {
              const node = original.children[i];
              // A rapid seek back may return before the old highlight has faded.
              node.firstElementChild?.remove();
              return present.addWordFill(node, word);
            });
          }
        }
        this.center(!immediate);
      } else if (immediate) {
        this.center();
      }
      present.paintWords(this.words, actual, smooth, window.GlassWaveLyricTiming.wordProgress);
    }
  }
  window.GlassWaveLyricsList = LyricsList;
})();
