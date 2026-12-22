/*
 * Settings tab: switches that actually change something, and two ways to
 * throw progress away.
 *
 * Getting to the tab belongs to nav.js (the bar, and the gear in the purse);
 * this file owns what the controls on it do.
 */
(function(){

  const $ = UI.$;

  const soundToggle = $('soundToggle');
  const hapticsToggle = $('hapticsToggle');
  const reduceMotionToggle = $('reduceMotionToggle');

  soundToggle.checked = UI.soundOn;
  hapticsToggle.checked = UI.hapticsOn;
  reduceMotionToggle.checked = Game.reduceMotion;

  UI.onChange(() => {
    soundToggle.checked = UI.soundOn;
    hapticsToggle.checked = !hapticsToggle.disabled && UI.hapticsOn;
  });

  // Reduce motion belongs to the game - the particle code reads it every
  // frame - so this only flips it and the game persists it.
  reduceMotionToggle.addEventListener('change', () => {
    Game.reduceMotion = reduceMotionToggle.checked;
  });

  soundToggle.addEventListener('change', () => {
    UI.soundOn = soundToggle.checked;
    UI.changed();
  });

  hapticsToggle.addEventListener('change', () => {
    UI.hapticsOn = hapticsToggle.checked;
    UI.changed();
    UI.buzz(20);
  });

  // iOS uses the injected native plugin; Safari still has no haptics API.
  if(typeof window.Capacitor?.Plugins?.Haptics?.impact !== 'function' &&
     typeof navigator.vibrate !== 'function'){
    hapticsToggle.checked = false;
    hapticsToggle.disabled = true;
    $('hapticsNote').hidden = false;
  }

  UI.armed($('resetBestBtn'), 'Sure?', () => {
    Game.best = 0;
    UI.changed();
    UI.toast('Best score reset.', 'good');
  });

  UI.armed($('resetAllBtn'), 'Erase all?', () => {
    Game.best = 0;
    Game.coins = 0;
    Game.freezeCharges = 0;
    Game.bombCharges = 0;
    UI.gems = 0;
    Castle.reset();
    // Progress only: retain sound/vibration preferences and unrelated origin storage.
    ['cabDailyClaim', 'cabDailyStreak', 'cabWeekId', 'cabWeekScore', 'cabWeekClaimed',
     'cabDashDay', 'cabDashPlayed', 'cabDashDayBest', 'cabDashClaimed', 'cabTutorialDone', 'cabPinkIntroDone', 'cabObstacleTipDone',
     'cabRuns', 'cabReviewAskedAt']
      .forEach(key => { try{ localStorage.removeItem(key); }catch(e){} });
    UI.changed();
    UI.toast('Everything erased.', 'good');
  });

})();
