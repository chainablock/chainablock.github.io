/*
 * Shared UI layer: the few things every screen outside the board needs.
 *
 * Loads after game.js and before the screen files. Everything here hangs off
 * window.UI, so a screen file can be read on its own and you can still tell
 * where each call goes.
 */
(function(){

  const SOUND_KEY = 'cabSound';
  const HAPTICS_KEY = 'cabHaptics';
  const GEMS_KEY = 'cabGems';

  function $(id){ return document.getElementById(id); }

  /*
   * A flag that has never been written reads as absent, and absent has to
   * mean "on" for sound and haptics - defaulting them off would make a first
   * run silent and look like broken audio.
   */
  function flagOr(key, fallback){
    try{
      const v = localStorage.getItem(key);
      return v === null ? fallback : v === '1';
    }catch(e){ return fallback; }
  }

  function save(key, value){
    try{ localStorage.setItem(key, value); }catch(e){}
  }

  let soundOn = flagOr(SOUND_KEY, true);
  let hapticsOn = flagOr(HAPTICS_KEY, true);

  // Gems are displayed but nothing grants them yet - there is no source. The
  // Starter Bundle can spend them (shop.js); until a source exists the chip
  // honestly reads zero and that button stays grey.
  let gems = Number(localStorage.getItem(GEMS_KEY)) || 0;

  function buzz(ms){
    if(!hapticsOn) return;
    try{
      const haptics = window.Capacitor?.Plugins?.Haptics;
      if(typeof haptics?.impact === 'function'){
        const style = ms < 20 ? 'LIGHT' : ms < 40 ? 'MEDIUM' : 'HEAVY';
        Promise.resolve(haptics.impact({ style })).catch(() => {});
        return;
      }
      if(typeof navigator.vibrate === 'function') navigator.vibrate(ms);
    }catch(e){}
  }

  /*
   * The game asks before every sound rather than the shell reaching in and
   * replacing the game's audio function, so one switch covers every sound in
   * the game and each call site stays readable.
   */
  Game.hooks.soundEnabled = () => soundOn;
  Game.hooks.onHaptic = buzz;

  // Delegation also covers claim buttons rebuilt when the Events tab updates.
  document.addEventListener('click', e => {
    const button = e.target.closest('button, #castleCard');
    if(!button || button.disabled || button.closest('[inert]')) return;
    if(button.id === 'freezeBtn' || button.id === 'bombBtn') return; // buzz only on successful use
    buzz(/claim/i.test(button.id) ? 22 : 12);
  }, true);

  function toast(message, kind){
    const host = $('toastHost');
    if(!host) return;
    const el = document.createElement('div');
    el.className = 'toast' + (kind ? ' ' + kind : '');
    el.textContent = message;
    host.appendChild(el);
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 240);
    }, 2000);
  }

  /*
   * Destructive actions confirm by arming rather than by confirm(). A native
   * dialog in a webview looks like a browser rather than a game, and it
   * blocks the page - which also makes the app untestable from a script.
   */
  function armed(button, prompt, run){
    if(!button) return;
    const original = button.textContent;
    let isArmed = false, timer = null;

    function disarm(){
      isArmed = false;
      button.textContent = original;
      button.classList.remove('armed');
    }

    button.addEventListener('click', () => {
      if(!isArmed){
        isArmed = true;
        button.textContent = prompt;
        button.classList.add('armed');
        timer = setTimeout(disarm, 3000);
        return;
      }
      clearTimeout(timer);
      disarm();
      run();
    });
  }

  /*
   * Coins, charges and gems are shown in several places at once, so anything
   * that changes them announces it and every screen re-reads. The screens do
   * not call each other: the shop does not know the home screen exists, which
   * is what lets a new screen be added without editing the old ones.
   */
  const listeners = [];
  function onChange(fn){ listeners.push(fn); }
  function changed(){ listeners.forEach(fn => fn()); }

  /*
   * The score and best numbers sit inside a painted panel, so a long number
   * has to shrink to fit it. CSS cannot count characters, so this tags each
   * with its digit count (data-len) whenever game.js rewrites the text.
   */
  ['scoreVal', 'bestVal', 'finalScore', 'pauseScore', 'pauseBest', 'continueScore'].forEach(id => {
    const el = $(id);
    if(!el) return;
    const tag = () => { el.dataset.len = String(el.textContent.length); };
    tag();
    new MutationObserver(tag).observe(el, { childList: true, characterData: true, subtree: true });
  });

  // Every .gbtn (css/popups.css) bounces once when let go, after sinking on press.
  document.addEventListener('pointerup', e => {
    const b = e.target.closest && e.target.closest('.gbtn:not(:disabled)');
    if(!b) return;
    b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop');
  });

  window.UI = {
    $, toast, buzz, armed, onChange, changed,
    get canVibrate(){ return typeof window.Capacitor?.Plugins?.Haptics?.impact === 'function' || typeof navigator.vibrate === 'function'; },

    get soundOn(){ return soundOn; },
    set soundOn(v){ soundOn = v; save(SOUND_KEY, v ? '1' : '0'); },

    get hapticsOn(){ return hapticsOn; },
    set hapticsOn(v){ hapticsOn = v; save(HAPTICS_KEY, v ? '1' : '0'); },

    get gems(){ return gems; },
    set gems(v){ gems = Math.max(0, v); save(GEMS_KEY, gems); },
  };

})();
