/**
 * GlassWave App Bootstrap
 * Integrates AudioEngine, ColorEngine, Visualizer, Parallax, UI, and Native Library Watcher
 * Implements "Launch & Play Immediately" and state restoration
 */

document.addEventListener('DOMContentLoaded', async () => {
  console.log('✨ GlassWave initializing...');

  const api = window.glasswaveAPI;

  // 1. Initialize Engines
  const colorEngine = new ColorEngine('ambient-canvas');
  const audioEngine = new AudioEngine('audio-player');
  const visualizer = new Visualizer('visualizer-canvas', audioEngine, colorEngine);
  const parallax = new MouseParallax('parallax-deck', 'album-wrap');
  const ui = new UIController(audioEngine, visualizer, colorEngine, parallax);
  const systemMedia = window.GlassWaveSystemMedia.bind(audioEngine, api);
  window.ui = ui;
  window.appUI = ui;
  window.audioEngine = audioEngine;
  window.visualizer = visualizer;
  window.colorEngine = colorEngine;
  // A skin can reload the renderer; restore its visual tuning and current
  // window layout before asynchronous library loading yields the first frame.
  window.GlassWaveSkin?.restore(ui);
  const lyrics = new window.GlassWaveLyrics.LyricsController(audioEngine, ui);
  window.lyricsController = lyrics;

  // Sync Audio Bass Energy to Ambient Color Engine
  const syncLoop = frame => {
    const body = document.body.classList;
    if (audioEngine.isPlaying && !window.glasswaveFrameClock?.background &&
        !body.contains('direct-interaction') && !body.contains('mini-bar-mode')) {
      const data = audioEngine.getAudioData(frame);
      colorEngine.audioBassEnergy = data.bassEnergy;
    } else {
      colorEngine.audioBassEnergy = 0;
    }
    requestAnimationFrame(syncLoop);
  };
  requestAnimationFrame(syncLoop);

  // 2. Track Change Sync & Persistence
  audioEngine.onTrackChange = (track) => {
    systemMedia.sync();
    ui.updateTrackView(track);
    lyrics.setTrack(track);
    saveState();
  };

  const origOnQueueChange = audioEngine.onQueueChange;
  audioEngine.onQueueChange = () => {
    if (typeof origOnQueueChange === 'function') origOnQueueChange();
    saveState();
  };

  function saveState() {
    try {
      const state = {
        lastTrackPath: audioEngine.currentTrack ? audioEngine.currentTrack.path : null,
        currentTime: audioEngine.audio ? audioEngine.audio.currentTime : 0,
        volume: audioEngine.volume,
        isMuted: audioEngine.isMuted,
        isShuffle: audioEngine.isShuffle,
        repeatMode: audioEngine.repeatMode,
        eq: audioEngine.getEQState(),
        playbackScope: audioEngine.playbackScope || { type: 'library' }
      };
      localStorage.setItem('glasswave_state', JSON.stringify(state));
    } catch (e) {
      console.warn('Failed to save state:', e);
    }
  }
  window.glasswaveSaveState = saveState;
  let saveTimer;
  const scheduleStateSave = () => { clearTimeout(saveTimer);saveTimer=setTimeout(saveState,150); };
  const previousEQChange = audioEngine.onEQChange;
  audioEngine.onEQChange = value => { previousEQChange?.(value);scheduleStateSave(); };
  audioEngine.onVolumeChange = scheduleStateSave;
  window.addEventListener('beforeunload', () => { clearTimeout(saveTimer);saveState(); });
  audioEngine.onPlaybackError = message => ui.showToast(message, 5000);
  audioEngine.onPlaybackStatus = message => ui.showToast(message, 4000);

  setInterval(() => {
    if (audioEngine.isPlaying) saveState();
  }, 2500);

  // 3. Connect Native Library
  let libraryTracks = [];
  if (api) {
    try {
      libraryTracks = await api.getTracks();
      console.log('Loaded library tracks into UI:', libraryTracks.length);
      ui.setTracks(libraryTracks);
    } catch (e) {
      console.warn('Failed to fetch initial library tracks:', e);
    }

    try {
      if (api && typeof api.getCustomTags === 'function') {
        const cTags = await api.getCustomTags();
        if (Array.isArray(cTags) && cTags.length > 0) {
          ui.customTags = cTags;
          ui.renderTagPillBar();
          ui.renderSearchMoreTags();
          ui.renderModalCustomTags();
        }
      }
    } catch (e) {}

    try {
      const cfg = await api.getConfig();
      if (cfg) {
        if (localStorage.getItem('glasswave_autoplay') === null && cfg.autoplayOnLaunch !== undefined) {
          localStorage.setItem('glasswave_autoplay', cfg.autoplayOnLaunch !== false ? 'true' : 'false');
        }
        if (localStorage.getItem('glasswave_launch_shuffle') === null && cfg.launchShuffle !== undefined) {
          localStorage.setItem('glasswave_launch_shuffle', !!cfg.launchShuffle ? 'true' : 'false');
        }
        if (cfg.rememberProgress !== undefined) localStorage.setItem('glasswave_remember_progress', cfg.rememberProgress === true ? 'true' : 'false');
      }
    } catch (e) {}

    // Subscribe to live background file system changes (add/modify/delete)
    let pendingLibraryUpdate = null, libraryUpdateTimer = null;
    const browsingLibrary = () => ui.currentView === 'library' && (ui.isLibraryScrolling || ui.isDraggingScrollbar);
    const scheduleLibraryUpdate = () => {
      if (libraryUpdateTimer !== null) return;
      libraryUpdateTimer = setTimeout(async () => {
        libraryUpdateTimer = null;
        const update = pendingLibraryUpdate;
        if (!update) return;
        if (browsingLibrary()) { scheduleLibraryUpdate(); return; }
        let tracks = update.tracks;
        if (ui.allTracks !== update.previous) {
          // A manual edit may have refreshed the library while the watcher update was queued.
          const current = ui.allTracks;
          try { tracks = await api.getTracks(); } catch { return; }
          if (pendingLibraryUpdate !== update) return;
          if (ui.allTracks !== current || browsingLibrary()) { scheduleLibraryUpdate(); return; }
        }
        pendingLibraryUpdate = null;
        libraryTracks = tracks;
        const started = performance.now();
        ui.setTracks(tracks);
        if (!audioEngine.playbackQueue || audioEngine.playbackQueue.length === 0) {
          audioEngine.playbackQueue = [...ui.getAllSongsTracks(tracks)];ui.renderQueue();
        }
        const duration = performance.now() - started;
        if (duration > 100) console.warn('[Performance] library-update', {tracks:tracks.length, durationMs:Math.round(duration)});
      }, 120);
    };
    api.onLibraryUpdated((tracks) => {
      pendingLibraryUpdate = { tracks, previous: ui.allTracks };
      scheduleLibraryUpdate();
    });

    // Media callbacks are bound before asynchronous library initialization.
  }

  // 4. "双击即播放" Launch Logic
  function autoPlayOnStartup() {
    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem('glasswave_state'));
    } catch (e) {}

    // Restore volume and mode
    if (saved) {
      if (saved.volume !== undefined) {
        audioEngine.setVolume(saved.volume);
        const slider = document.getElementById('volume-slider');
        if (slider) slider.value = saved.volume;
        if (ui && ui.updateVolumeSliderFill) {
          ui.updateVolumeSliderFill(saved.volume);
        }
      }
      if (saved.isShuffle !== undefined) {
        if (typeof audioEngine.setShuffle === 'function') {
          audioEngine.setShuffle(!!saved.isShuffle);
        } else {
          audioEngine.isShuffle = !!saved.isShuffle;
        }
        const btnShuffle = document.getElementById('btn-shuffle');
        if (btnShuffle) {
          btnShuffle.classList.toggle('active', audioEngine.isShuffle);
          btnShuffle.title = audioEngine.isShuffle ? '随机播放: 已开启 (向前记录历史，向后随机探索)' : '随机播放: 已关闭 (顺序播放)';
        }
      }
      if (saved.repeatMode) {
        audioEngine.repeatMode = saved.repeatMode;
        if (ui && ui.updateRepeatUI) {
          ui.updateRepeatUI();
        } else {
          const btnRepeat = document.getElementById('btn-repeat');
          if (btnRepeat) {
            btnRepeat.className = 'ctrl-btn mode-' + audioEngine.repeatMode + (audioEngine.repeatMode !== 'none' ? ' active' : '');
            if (audioEngine.repeatMode === 'all') btnRepeat.title = '循环模式: 全部循环 (列表循环)';
            else if (audioEngine.repeatMode === 'one') btnRepeat.title = '循环模式: 单曲循环 (当前歌曲无限循环)';
            else btnRepeat.title = '循环模式: 已关闭 (顺序播放 / 播放完停止)';
          }
        }
      }
      if (saved.isMuted === true && !audioEngine.isMuted) audioEngine.toggleMute();
      if (saved.eq) {
        if (saved.eq.enabled !== undefined) audioEngine.setEQEnabled(saved.eq.enabled);
        if (saved.eq.gains && Array.isArray(saved.eq.gains)) {
          saved.eq.gains.forEach((g, i) => audioEngine.setEQBand(i, g));
        }
        if (saved.eq.preset) audioEngine.eqPreset = saved.eq.preset;
      }
    }

    // A) If real library tracks exist
    if (libraryTracks && libraryTracks.length > 0) {
      audioEngine.restoreStartupQueue(libraryTracks, saved, ui.categories || [], ui.getAllSongsTracks(libraryTracks));
      if (!audioEngine.playbackQueue.length) { ui.renderQueue(); return; }

      // Check settings for autoplay, launch shuffle, and remember progress
      let isAutoplay = true;
      let isLaunchShuffle = false;
      let isRememberProgress = false;

      try {
        const localAutoplay = localStorage.getItem('glasswave_autoplay');
        if (localAutoplay !== null) isAutoplay = localAutoplay === 'true';
        const localShuffle = localStorage.getItem('glasswave_launch_shuffle');
        if (localShuffle !== null) isLaunchShuffle = localShuffle === 'true';
        const localRemember = localStorage.getItem('glasswave_remember_progress');
        if (localRemember !== null) isRememberProgress = localRemember === 'true';
      } catch (e) {}

      // Mutual exclusion linkage: if launch shuffle is active, progress memory is strictly disabled
      if (isLaunchShuffle) {
        isRememberProgress = false;
      }

      let targetIndex = -1;
      if (isLaunchShuffle) {
        // Pick a random track from the current playback queue
        targetIndex = Math.floor(Math.random() * audioEngine.playbackQueue.length);
      } else {
        // Try restoring last played track
        if (saved && saved.lastTrackPath) {
          targetIndex = audioEngine.playbackQueue.findIndex(t => t.path === saved.lastTrackPath);
        }
        // If not found, fallback to 0 or random
        if (targetIndex === -1) {
          targetIndex = Math.floor(Math.random() * audioEngine.playbackQueue.length);
        }
      }

      audioEngine.queueIndex = targetIndex;
      const trackToPlay = audioEngine.playbackQueue[targetIndex];
      audioEngine.loadTrack(trackToPlay, isAutoplay);
      ui.renderQueue();

      // Restore seek position ONLY if NOT launchShuffle, rememberProgress is enabled, and saved.currentTime > 0
      if (!isLaunchShuffle && isRememberProgress && saved?.lastTrackPath === trackToPlay.path && saved.currentTime > 0) {
        if (audioEngine.audio.readyState >= 1) audioEngine.seek(saved.currentTime);
        else audioEngine.audio.addEventListener('loadedmetadata', () => { if (audioEngine.currentTrack?.path === trackToPlay.path) audioEngine.seek(saved.currentTime); }, { once: true });
      }
      return;
    }

    // B) If library is fresh and empty: Fallback to ambient experience
    loadDemoAmbientTrack().catch(console.error);
  }

  async function loadDemoAmbientTrack() {
    let isAutoplay = true;
    try {
      const localAutoplay = localStorage.getItem('glasswave_autoplay');
      if (localAutoplay !== null) isAutoplay = localAutoplay === 'true';
    } catch (e) {}

    const demoTrack = await window.glasswaveAPI.getDemoTrack();
    if(!demoTrack) return;
    ui.setTracks(await window.glasswaveAPI.getTracks());

    audioEngine.playbackQueue = [demoTrack];
    audioEngine.queueIndex = 0;
    audioEngine.loadTrack(demoTrack, isAutoplay);
  }

  document.body.style.opacity = '1';
  try {
    // Category loading in UI initialization is asynchronous; do not restore
    // playback until the current category memberships are available.
    await ui.loadCategories();
  } catch (err) {
    console.warn('Could not restore playback category:', err);
  }
  try {
    autoPlayOnStartup();
  } catch (err) {
    console.error('autoPlayOnStartup error:', err);
  }
});
