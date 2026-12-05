(() => {
  'use strict';
  const present = window.GlassWaveLyricPresentation;
  const RESUME_FOLLOW_DELAY = 5000;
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
      this.followTimer = null;
      this.autoScrolling = false;
      this.lastPanEnd = -Infinity;
      this.rows = [];
      this.words = [];
      this.follow.onclick = () => this.resumeFollowing();
      const stopFollowing = () => this.stopFollowing();
      this.bindPan(stopFollowing);
      this.scroll.addEventListener('wheel', stopFollowing, { passive: true });
      this.scroll.addEventListener('touchstart', stopFollowing, { passive: true });
      this.scroll.addEventListener('scroll', () => this.onScroll(), { passive: true });
      this.scroll.addEventListener('scrollend', () => {
        this.autoScrolling = false;
        this.onScroll();
      });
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
          pan.started = true;
          scroll.setPointerCapture(event.pointerId);
          scroll.classList.add('is-panning');
          stopFollowing();
        }
        scroll.scrollTop = pan.top - dy;
      });
      const finish = event => {
        if (pan?.pointer !== event.pointerId) return;
        if (pan.started) {
          this.lastPanEnd = performance.now();
          scroll.classList.remove('is-panning');
          this.queueFollow();
        }
        pan = null;
      };
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) scroll.addEventListener(type, finish);
      scroll.addEventListener('pointerleave', event => { if (!pan?.started) finish(event); });
    }

    stopFollowing() {
      if (!this.document?.timed) return;
      if (this.follow.hidden) {
        this.follow.hidden = false;
        this.followTarget = null;
        this.autoScrolling = false;
        this.scroll.scrollTo({ top: this.scroll.scrollTop, behavior: 'instant' });
      }
      this.queueFollow();
    }

    onScroll() {
      // Scroll events also follow layout changes and programmatic scrolling.
      // Only a user's scroll input can enter manual browsing.
      if (!this.follow.hidden) this.queueFollow();
      else if (!this.autoScrolling) this.center();
    }

    queueFollow() {
      clearTimeout(this.followTimer);
      this.followTimer = null;
      if (!this.follow.hidden && !this.scroll.classList.contains('is-panning')) {
        this.followTimer = setTimeout(() => this.resumeFollowing(), RESUME_FOLLOW_DELAY);
      }
    }

    resumeFollowing() {
      clearTimeout(this.followTimer);
      this.followTimer = null;
      this.follow.hidden = true;
      this.center(true);
    }

    setDocument(doc, settings, message) {
      if (doc === this.document && this.showTranslation === settings.translation && this.message === message) return;
      const sameDocument = !!doc && doc === this.document;
      const preserveBrowsing = sameDocument && !this.follow.hidden;
      const scrollTop = preserveBrowsing ? this.scroll.scrollTop : 0;
      this.document = doc;
      this.showTranslation = settings.translation;
      this.message = message;
      this.index = -1;
      this.followTarget = null;
      this.autoScrolling = false;
      this.words = [];
      if (!preserveBrowsing) {
        clearTimeout(this.followTimer);
        this.followTimer = null;
        this.follow.hidden = true;
      }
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
      this.scroll.scrollTo({ top: scrollTop, behavior: 'instant' });
    }

    canAnimate() {
      return this.element.dataset.animation !== 'none' && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    center(smooth = false) {
      if (!this.document?.timed || !this.rows.length || this.element.hidden || !this.follow.hidden) return;
      const row = this.rows[this.index];
      const { clientHeight, scrollHeight, scrollTop } = this.scroll;
      if (!clientHeight) return;
      // Keep the first lyric in view while its timestamp is still ahead of playback.
      const centered = row ? row.offsetTop + row.offsetHeight / 2 - clientHeight / 2 : 0;
      const target = Math.round(Math.max(0, Math.min(scrollHeight - clientHeight, centered)));
      const displaced = Math.abs(scrollTop - target) > 1;
      // Preserve an existing animation, but restore a displaced viewport once it settles.
      if (target === this.followTarget && (this.autoScrolling || !displaced)) return;
      this.followTarget = target;
      this.autoScrolling = displaced && smooth && this.canAnimate();
      this.scroll.scrollTo({ top: target, behavior: this.autoScrolling ? 'smooth' : 'instant' });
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
