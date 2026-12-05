// Share a compositor-synchronised configurable clock; never use timers to present frames.
(() => {
  const requestNative=window.requestAnimationFrame.bind(window),cancelNative=window.cancelAnimationFrame.bind(window);
  const callbacks=new Map();let nextId=1,scheduled=0,last=null,delivering=false;
  let period=1000/90, paused=false, background=false, moving=false;
  const preferenceKey = 'glasswave_background_playback_animation';
  let backgroundPlaybackAnimation = true;
  try { backgroundPlaybackAnimation = localStorage.getItem(preferenceKey) !== 'false'; } catch {}
  window.glasswaveFrameClock={requestNativeFrame:requestNative,cancelNativeFrame:cancelNative,setPaused(value){paused=!!value;last=null;if(paused&&scheduled){cancelNative(scheduled);scheduled=0;}if(!paused)schedule();},get paused(){return paused;},get background(){return background;},get moving(){return moving;},setRate(fps){
    const n=Number(fps),next=fps==='native'?0:1000/(Number.isFinite(n)&&n>=30?Math.min(360,n):90);
    if(next!==period){period=next;last=null;}
  },
  get backgroundPlaybackAnimation() { return backgroundPlaybackAnimation; },
  setBackgroundPlaybackAnimation(enabled) {
    backgroundPlaybackAnimation = !!enabled;
    try { localStorage.setItem(preferenceKey, String(backgroundPlaybackAnimation)); } catch {}
    last = null;
    window.dispatchEvent(new Event('glasswave-background-playback-animation-change'));
  }};
  function schedule(){if(!paused&&!scheduled&&!delivering&&callbacks.size)scheduled=requestNative(tick);}
  function tick(now){
    scheduled=0;
    if(paused)return;
    const backgroundFps = backgroundPlaybackAnimation && window.audioEngine?.isPlaying && window.visualizer?.isEnabled ? 60 : 15;
    const interval = background ? Math.max(period, 1000 / backgroundFps) : period;
    if(interval>0&&last!==null&&now-last<interval-.5){schedule();return;}
    last=interval===0||last===null?now:last+Math.max(1,Math.floor((now-last+.5)/interval))*interval;
    delivering=true;
    const pending=[...callbacks.keys()];
    for(const id of pending){const fn=callbacks.get(id);if(!fn)continue;callbacks.delete(id);try{fn(now);}catch(e){setTimeout(()=>{throw e;},0);}}
    delivering=false;schedule();
  }
  window.requestAnimationFrame=fn=>{if(typeof fn!=='function')throw new TypeError('Animation callback required');const id=nextId++;callbacks.set(id,fn);schedule();return id;};
  window.cancelAnimationFrame=id=>{callbacks.delete(id);if(!callbacks.size&&scheduled){cancelNative(scheduled);scheduled=0;}};
  let nativePaused = false;
  const syncPause = () => {
    const hidden = nativePaused || document.hidden;
    const pauseFrames = hidden || moving;
    if (window.glasswaveFrameClock.paused !== pauseFrames) window.glasswaveFrameClock.setPaused(pauseFrames);
    document.documentElement.classList.toggle('window-animation-paused', pauseFrames || background);
  };
  window.glasswaveAPI?.onAnimationPaused?.(value => { nativePaused = !!value; syncPause(); });
  window.glasswaveAPI?.onAnimationBackground?.(value => {
    if (background !== !!value) last = null;
    background = !!value;
    syncPause();
  });
  let moveAnimations = [];
  window.glasswaveAPI?.onWindowMoving?.(value => {
    if (moving === !!value) return;
    moving = !!value;
    if (moving) {
      // CSS keyframes follow the shared pause class. Track only active transitions and Web Animations.
      moveAnimations = (document.getAnimations?.() || []).filter(animation =>
        animation.playState === 'running' && !(window.CSSAnimation && animation instanceof window.CSSAnimation));
      for (const animation of moveAnimations) animation.pause();
    }
    syncPause();
    if (!moving) {
      for (const animation of moveAnimations) {
        if (animation.playState === 'paused') animation.play();
      }
      moveAnimations = [];
    }
  });
  document.addEventListener('visibilitychange', syncPause);
})();
