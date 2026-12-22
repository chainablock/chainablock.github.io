/*
 * Home screen: the castle art, the wordmark, the currency chips, and PLAY,
 * which opens the mode picker. Styling lives in css/home.css (the picker's
 * in css/app.css, next to the daily panel it shares a backdrop with).
 *
 * The numbers here are read straight off Game and UI rather than kept as
 * copies, so there is nothing to keep in sync by hand - a run that awards
 * coins shows up here for free.
 */
(function(){

  const $ = UI.$;

  /* ---------- mode picker ---------- */

  const modal = $('modeModal');

  // Each card shows your best for its mode; the Dash card shows whether
  // today's one try is left (round 6 picker).
  const BEST_KEYS = { scroll: 'cascadeConnectBest', classic: 'cascadeClassicBest', dash: 'cascadeDashBest' };
  const dashBtn = modal.querySelector('[data-mode="dash"]');
  function paintPicker(){
    modal.querySelectorAll('.mp-mode').forEach(btn => {
      let best = 0; try{ best = Number(localStorage.getItem(BEST_KEYS[btn.dataset.mode])) || 0; }catch(e){}
      const pill = btn.querySelector('.mp-best');
      pill.hidden = !best;
      pill.querySelector('b').textContent = best.toLocaleString();
    });
    const open = Game.hooks.canPlay('dash');
    dashBtn.classList.toggle('used', !open);
    const dash = window.Events && Events.dash ? Events.dash() : null;
    $('mpDashRule').textContent = open ? 'One minute, one go a day. Big score, big bonus coins!'
      : 'Today: ' + (dash ? dash.score.toLocaleString() : 0) + '. Come back tomorrow for another go!';
    $('mpDashBack').textContent = window.Events ? 'Back in ' + Events.status().tomorrow : '';
    dashBtn.setAttribute('aria-label', open ? 'Daily Dash' : 'Daily Dash - played today, open its popup');
  }
  UI.onChange(paintPicker);

  function openPicker(){ paintPicker(); modal.classList.remove('closing'); modal.hidden = false; }
  function closePicker(){
    if(modal.hidden || modal.classList.contains('closing')) return;
    modal.classList.add('closing');
    setTimeout(() => { modal.hidden = true; modal.classList.remove('closing'); }, 180);
  }

  $('playToggleBtn').addEventListener('click', openPicker);
  $('modeCloseBtn').addEventListener('click', closePicker);

  // Like the daily panel: the backdrop closes, the panel itself never does.
  modal.addEventListener('click', e => { if(e.target === modal) closePicker(); });
  document.addEventListener('keydown', e => {
    if(e.key === 'Escape' && !modal.hidden) closePicker();
  });

  modal.querySelectorAll('.mp-mode').forEach(btn => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.mode;
      // a used Dash opens its popup instead (today's score, the bonus)
      if(mode === 'dash' && !Game.hooks.canPlay('dash')){ modal.hidden = true; Events.openDash(); return; }
      modal.hidden = true;
      Game.play(mode);
    });
  });

  function sync(){
    const coins = $('homeCoins'); if(coins) coins.textContent = Game.fmtCoins(Game.coins);
  }

  // Coming back from a run is the moment these numbers are stale. That
  // arrives as a UI.changed() from nav.js rather than by claiming the
  // onHome hook, which holds only one function and belongs to nav.
  UI.onChange(sync);
  sync();

  /* ---------- the side rails ---------- */

  // events.js and castle.js load after this file, so the rails are painted
  // from a timeout (by then every script has run) and on every change.
  function paintRails(){
    if(!window.Events || !window.Castle) return;
    const st = Events.status();
    const set = (id, tag, dot, label) => {
      const b = $(id);
      b.querySelector('.rail-tag').textContent = tag;
      const d = b.querySelector('.rail-dot'); if(d) d.hidden = !dot;
      b.setAttribute('aria-label', label);
    };
    set('railDaily', st.dailyReady ? 'Claim!' : st.tomorrow, st.dailyReady,
        st.dailyReady ? 'Daily reward - ready to claim' : 'Daily reward - next in ' + st.tomorrow);
    set('railDash', st.dashOpen ? 'Play!' : st.dashPay ? 'Collect' : st.tomorrow,
        st.dashOpen || st.dashPay,
        st.dashOpen ? 'Daily Dash - play today\'s run' : 'Daily Dash - today\'s score and best');
    set('railCastle', Castle.count + '/' + Castle.total, false,
        'Build the Castle - ' + Castle.count + ' of ' + Castle.total + ' squares');
    set('railWeekly', st.weeklyPct + '%', st.weeklyReady,
        'Weekly challenge - ' + st.weeklyPct + ' percent');
  }
  UI.onChange(paintRails);
  setTimeout(paintRails);
  setInterval(paintRails, 60000);

  $('railDaily').addEventListener('click', () => Events.openDaily());
  // Opens the Daily Dash popup: today's score, best, and PLAY NOW / COLLECT.
  $('railDash').addEventListener('click', () => Events.openDash());
  $('railCastle').addEventListener('click', () => Nav.go('castleScreen'));
  $('railWeekly').addEventListener('click', () => Nav.go('eventsScreen'));


})();
