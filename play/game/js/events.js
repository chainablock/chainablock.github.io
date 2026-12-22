/*
 * Events tab: a daily reward and a weekly score challenge.
 *
 * Both are real - they track what you actually did and pay coins you can
 * actually spend in the shop. That matters more than it sounds: until now
 * coins only came out of a run, so the shop had nothing pulling players back
 * day to day.
 *
 * The two event cards above them are live too: Build the Castle opens its
 * picture board (castle.js owns it), and Daily Dash - one one-minute run a day
 * (Game.play('dash')), then coins by score collected from its card.
 */
(function(){

  const $ = UI.$;
  const body = $('eventsBody');

  const DAILY_KEY   = 'cabDailyClaim';   // the day last claimed, as YYYY-MM-DD
  const STREAK_KEY  = 'cabDailyStreak';
  const DOUBLED_KEY = 'cabDailyDoubled'; // the day today's reward was doubled by a video
  const WEEK_KEY    = 'cabWeekId';       // the Monday of the week being tracked
  const WEEK_SCORE  = 'cabWeekScore';
  const WEEK_DONE   = 'cabWeekClaimed';

  const DASH_DAY      = 'cabDashDay';      // the day the three below belong to
  const DASH_PLAYED   = 'cabDashPlayed';   // '1' once today's dash has started
  const DASH_SCORE    = 'cabDashDayBest';  // today's dash score (key kept from when it was a best)
  const DASH_CLAIMED  = 'cabDashClaimed';  // '1' once today's coins are collected

  /*
   * What a Daily Dash pays, by score - highest bar first. Paid once, from the
   * card on this tab, on top of the run's ordinary coins. A dash that scored
   * nothing (quit at once) pays nothing.
   */
  const DASH_TIERS = [
    { score: 50000, coins: 400 },
    { score: 30000, coins: 250 },
    { score: 20000, coins: 150 },
    { score: 10000, coins: 100 },
    { score:  5000, coins:  50 },
    { score:     1, coins:  25 },
  ];

  let dashRunDay = null; // a run belongs to its start day, even if it ends after midnight

  const WEEKLY_GOAL   = 250000;
  const WEEKLY_REWARD = 500;

  /*
   * The daily ladder, a week long and then round again. The panel art draws
   * seven cells, so seven is not a number to change here on its own - the
   * picture would have to be redrawn with it.
   */
  const DAILY_LADDER = [100, 150, 200, 300, 400, 600, 1000];

  /*
   * Dates are formatted from local parts rather than toISOString(), which is
   * UTC - east of Greenwich that rolls the day over before local midnight
   * and the daily reward would unlock early.
   */
  function ymd(d){
    return d.getFullYear() + '-' +
           String(d.getMonth() + 1).padStart(2, '0') + '-' +
           String(d.getDate()).padStart(2, '0');
  }

  function startOfWeek(d){
    const monday = new Date(d);
    monday.setHours(0, 0, 0, 0);
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    return monday;
  }

  function read(key){ try{ return localStorage.getItem(key); }catch(e){ return null; } }
  function write(key, v){ try{ localStorage.setItem(key, v); }catch(e){} }

  // "2d 14h" / "6h 12m" / "48m" - enough precision to feel live without
  // needing a per-second timer.
  function countdown(ms){
    const m = Math.max(0, Math.floor(ms / 60000));
    const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
    if(d) return d + 'd ' + h + 'h';
    if(h) return h + 'h ' + (m % 60) + 'm';
    return m + 'm';
  }

  /* ---------- daily reward ---------- */

  // A streak that is one day old continues; anything older has been missed
  // and starts again at one.
  function dailyState(){
    const today = ymd(new Date());
    const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
    const last = read(DAILY_KEY);
    const streak = Number(read(STREAK_KEY)) || 0;

    const claimedToday = last === today;
    const continues = last === ymd(yesterday);
    const nextStreak = continues ? streak + 1 : 1;
    const current = claimedToday ? streak : nextStreak;

    // Which cell of the seven this is. A streak longer than a week starts
    // the ladder again rather than running off the end of the panel.
    const day = ((current - 1) % 7) + 1;

    return { claimedToday, streak: current, day, reward: DAILY_LADDER[day - 1] };
  }

  /*
   * Banks the reward and returns what it paid, or 0. It does not call
   * UI.changed(): Reward.show repaints the purse as the coins land on it.
   */
  function claimDaily(){
    const state = dailyState();
    if(state.claimedToday) return 0;
    Game.coins = Game.coins + state.reward;
    write(DAILY_KEY, ymd(new Date()));
    write(STREAK_KEY, state.streak);
    return state.reward;
  }


  /* ---------- the daily panel ---------- */

  const modal = $('dailyModal');
  const cells = $('drCells');
  const claimBtn = $('drClaimBtn');

  const TICK = '<svg class="dr-tick" viewBox="0 0 24 24" aria-hidden="true">' +
               '<path d="M9.2 16.2 5 12l-1.4 1.4 5.6 5.6L20.4 7.8 19 6.4z"/></svg>';

  function paintPanel(){
    const daily = dailyState();

    /*
     * Cells before today's are collected. Today's own cell is only one of
     * them once it has actually been claimed - before that it is the one
     * lit up, which is the whole point of the panel.
     */
    const collected = daily.claimedToday ? daily.day : daily.day - 1;

    cells.innerHTML = DAILY_LADDER.map((amount, i) => {
      const done  = i < collected;
      const today = !daily.claimedToday && i === daily.day - 1;
      return '<div class="dr-cell' + (done ? ' is-done' : '') +
             (today ? ' is-today' : '') + '" style="--i:' + i + '">' +
             (done ? TICK : '') +
             '<span class="dr-amt">' + amount.toLocaleString() + '</span></div>';
    }).join('');

    // Once claimed, the same button offers one optional video to double it.
    const canDouble = daily.claimedToday && read(DOUBLED_KEY) !== ymd(new Date()) &&
      !!(window.Ads && Ads.isReady('double_daily'));
    claimBtn.disabled = daily.claimedToday && !canDouble;
    claimBtn.classList.toggle('is-ad', canDouble);
    claimBtn.innerHTML = canDouble
      ? '<span class="play-tri"></span>Watch ad: +' + daily.reward.toLocaleString()  // AdMob: name the action and the reward
      : daily.claimedToday ? 'Come back tomorrow' : 'Claim ' + daily.reward.toLocaleString();
  }

  function openPanel(){
    paintPanel();
    modal.hidden = false;
  }
  function closePanel(){ modal.hidden = true; }

  $('drCloseBtn').addEventListener('click', closePanel);

  // The backdrop closes, the panel itself does not - a tap that lands on the
  // art should never be a miss that throws the panel away.
  modal.addEventListener('click', e => { if(e.target === modal) closePanel(); });

  document.addEventListener('keydown', e => {
    if(e.key === 'Escape' && !modal.hidden) closePanel();
  });

  claimBtn.addEventListener('click', () => {
    if(claimBtn.classList.contains('is-ad')){
      claimBtn.disabled = true;
      // fixed at the tap, so an ad that runs past midnight pays what it offered
      const day = ymd(new Date()), extra = dailyState().reward;
      Promise.resolve(Ads.show('double_daily')).catch(() => false).then(ok => {
        if(ok && read(DOUBLED_KEY) !== day){
          write(DOUBLED_KEY, day);
          Game.coins = Game.coins + extra;
          Reward.show([{ kind: 'coins', qty: extra }]);
        }
        paintPanel();
      });
      return;
    }
    const paid = claimDaily();
    if(!paid) return;

    Reward.show([{ kind: 'coins', qty: paid }]);

    // Stays open: the tick landing on today's cell is the confirmation.
    paintPanel();
  });

  /* ---------- weekly challenge ---------- */

  // Reading rolls the week over, so a stale total from last week can never be
  // shown or claimed.
  function weeklyState(){
    const id = ymd(startOfWeek(new Date()));
    if(read(WEEK_KEY) !== id){
      write(WEEK_KEY, id);
      write(WEEK_SCORE, 0);
      write(WEEK_DONE, '0');
    }
    const score = Number(read(WEEK_SCORE)) || 0;
    return {
      score,
      claimed: read(WEEK_DONE) === '1',
      done: score >= WEEKLY_GOAL,
      // Down, not to the nearest: 100% has to mean it can be claimed.
      pct: Math.min(100, Math.floor(score / WEEKLY_GOAL * 100)),
    };
  }

  /*
   * onRunEnd holds one function and this file is the only claimant. Anything
   * else that wants to react to a finished run should be called from here
   * rather than overwriting the hook.
   */
  Game.hooks.onRunEnd = ({ score, mode }) => {
    if(window.Review) Review.runEnded();
    const state = weeklyState();          // rolls the week over if needed
    write(WEEK_SCORE, state.score + score);
    if(mode === 'dash' && dashRunDay === ymd(new Date())){
      dashState(); write(DASH_SCORE, score);
    }
    render();
  };

  /* ---------- Daily Dash ---------- */

  /*
   * One dash a day. It counts as used the moment it starts (onRunStart), so
   * closing the app mid-run does not hand back another go; leaving it with
   * the X ends it with the score so far (game.js). After it, the card here
   * pays coins by score, once. Reading rolls the day over, like weeklyState,
   * so yesterday's dash never blocks or pays today.
   */
  function dashState(){
    const today = ymd(new Date());
    if(read(DASH_DAY) !== today){
      write(DASH_DAY, today);
      write(DASH_PLAYED, '0');
      write(DASH_SCORE, 0);
      write(DASH_CLAIMED, '0');
    }
    const score = Number(read(DASH_SCORE)) || 0;
    const tier = DASH_TIERS.find(t => score >= t.score);
    return {
      played: read(DASH_PLAYED) === '1',
      claimed: read(DASH_CLAIMED) === '1',
      score,
      reward: tier ? tier.coins : 0,
    };
  }

  // These two hooks hold one function each and this file is their only
  // claimant (see the hooks table in ARCHITECTURE.md).
  Game.hooks.canPlay = (mode) => mode !== 'dash' || !dashState().played;
  Game.hooks.onRunStart = (mode) => {
    if(mode !== 'dash') return;
    dashState();                          // rolls the day over if needed
    dashRunDay = ymd(new Date());
    write(DASH_PLAYED, '1');
    write(DASH_SCORE, 0);
    UI.changed();                         // the picker and this card both read it
  };

  function claimDash(){
    const state = dashState();
    if(!state.played || state.claimed || !state.reward) return 0;
    Game.coins = Game.coins + state.reward;
    write(DASH_CLAIMED, '1');
    return state.reward;
  }

  // One button, three jobs over the day: PLAY, then Claim, then nothing.
  $('dashPlayBtn').addEventListener('click', e => {
    const state = dashState();
    if(!state.played){ Game.play('dash'); return; }
    const paid = claimDash();
    if(!paid) return;
    Reward.show([{ kind: 'coins', qty: paid }]);
    render();
  });

  const PLAY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>';

  function paintDashCard(){
    const state = dashState();
    const btn = $('dashPlayBtn');

    $('dashResetIn').textContent = countdown(timeToTomorrow());

    // Today's score and the personal best, once there is either to show.
    const best = dashBest();
    const desc = document.querySelector('.ev-dash .ev-desc');
    if(state.played)
      desc.innerHTML = 'Today: ' + state.score.toLocaleString() + '<br>Best: ' + best.toLocaleString();
    else if(best)
      desc.innerHTML = 'One minute, highest score<br>Best: ' + best.toLocaleString();
    else
      desc.innerHTML = 'One minute to get the highest<br>score possible';

    btn.classList.toggle('ev-claim', state.played);
    if(!state.played){
      btn.disabled = false;
      btn.innerHTML = PLAY_ICON + 'PLAY';
    } else if(state.claimed){
      btn.disabled = true;
      btn.textContent = 'Collected';
    } else if(state.reward){
      btn.disabled = false;
      btn.textContent = 'Claim ' + state.reward;
    } else {
      btn.disabled = true;
      btn.textContent = 'Tomorrow';
    }
  }

  function dashBest(){ return Number(read('cascadeDashBest')) || 0; }

  /* ---------- Daily Dash popup (from Home's Dash button) ---------- */

  const dashModal = $('dashModal');
  const goBtn = $('dashGoBtn');
  const TOP_BONUS = DASH_TIERS[0].coins;

  function paintDashModal(){
    if(dashModal.hidden) return;
    const state = dashState(), best = dashBest();
    const reset = countdown(timeToTomorrow());
    $('dashModalReset').textContent = reset;
    $('dashToday').textContent = state.played ? state.score.toLocaleString() : '-';
    $('dashBestNum').textContent = best.toLocaleString();
    // today's run is the best: light it
    $('dashToday').parentElement.classList.toggle('is-new', state.played && state.score > 0 && state.score >= best);
    const pay = state.played && !state.claimed && state.reward > 0;
    goBtn.disabled = state.played && !pay;
    goBtn.className = 'gbtn ' + (pay ? 'orange' : 'green');
    if(!state.played){
      goBtn.innerHTML = '<span class="play-tri"></span><span class="t">PLAY NOW</span>';
      $('dashWhat').innerHTML = 'One minute. One go a day.<br>Bonus coins up to <em>+' + TOP_BONUS + '</em>!';
      $('dashNote').textContent = 'Today\'s dash ends in ' + reset;
    } else if(pay){
      goBtn.innerHTML = '<span class="t">COLLECT</span><span class="price"><img src="assets/coin_star.webp" alt="Coins"><span class="t">+' + state.reward + '</span></span>';
      $('dashWhat').innerHTML = 'Nice run! Your bonus is ready.';
      $('dashNote').textContent = 'Next dash in ' + reset;
    } else {
      goBtn.innerHTML = '<span class="t">DONE FOR TODAY</span>';
      $('dashWhat').innerHTML = 'You\'ve played today\'s dash.';
      $('dashNote').textContent = 'Next dash in ' + reset;
    }
  }

  function openDash(){
    dashModal.classList.remove('closing');
    dashModal.hidden = false;
    paintDashModal();
  }
  function closeDash(){
    if(dashModal.hidden || dashModal.classList.contains('closing')) return;
    dashModal.classList.add('closing');
    setTimeout(() => { dashModal.hidden = true; dashModal.classList.remove('closing'); }, 180);
  }
  $('dashCloseBtn').addEventListener('click', closeDash);
  dashModal.addEventListener('click', e => { if(e.target === dashModal) closeDash(); });
  document.addEventListener('keydown', e => { if(e.key === 'Escape') closeDash(); });
  goBtn.addEventListener('click', () => {
    const state = dashState();
    if(!state.played){
      dashModal.hidden = true;
      Game.play('dash');
      return;
    }
    const paid = claimDash();
    if(!paid) return;
    Reward.show([{ kind: 'coins', qty: paid }]);
    paintDashModal();
  });
  UI.onChange(paintDashModal);
  UI.onChange(() => { if(!modal.hidden) paintPanel(); }); // an ad finishing loading
  setInterval(paintDashModal, 30000);

  function claimWeekly(){
    const state = weeklyState();
    if(!state.done || state.claimed) return 0;
    Game.coins = Game.coins + WEEKLY_REWARD;
    write(WEEK_DONE, '1');
    return WEEKLY_REWARD;
  }

  /* ---------- render ---------- */

  function timeToTomorrow(){
    const midnight = new Date(); midnight.setHours(24, 0, 0, 0);
    return midnight - Date.now();
  }
  function timeToNextWeek(){
    const monday = startOfWeek(new Date());
    monday.setDate(monday.getDate() + 7);
    return monday - Date.now();
  }

  function render(){
    const daily = dailyState();
    const weekly = weeklyState();

    // the Daily Dash card is static markup; only its live parts change
    paintDashCard();

    /*
     * Same shape as the three previews above: the picture carries the art,
     * and the title, and only the description, the countdown, the meter and the
     * button are drawn over it. See .ev in css/app.css.
     */
    const card = (slug, cls, chest, timer, pct, label, btnId, btnText, disabled, desc) => `
      <article class="ev ${cls}">
        <img class="ev-art" src="assets/event_${slug}.webp" alt="">
        ${desc ? `<p class="ev-desc">${desc}</p>` : ''}
        <span class="ev-timer"><img src="assets/ui_clock.webp" alt=""><span class="ev-t">${timer}</span></span>
        <span class="ev-meter"><i style="width:${pct}%"></i><b>${label}</b></span>
        <img class="ev-star" src="assets/ui_star.webp" alt="">
        <img class="ev-chest" src="assets/chest_${chest}.webp" alt="">
        <button class="btn3d ev-play ev-claim" id="${btnId}" type="button"
                ${disabled ? 'disabled' : ''}>${btnText}</button>
      </article>`;

    // The panel is seven cells wide, so that is what the card's meter is
    // measuring against - the two have to agree or the card lies about
    // where you are in the week.
    const dayPct = daily.day / DAILY_LADDER.length * 100;
    const live = {
      weekly: { timer: countdown(timeToNextWeek()), pct: weekly.pct,
                label: weekly.score.toLocaleString() + ' / ' + WEEKLY_GOAL.toLocaleString(),
                btn: weekly.claimed ? 'Claimed' : 'Claim ' + WEEKLY_REWARD,
                disabled: !(weekly.done && !weekly.claimed) },
      daily: { timer: countdown(timeToTomorrow()), pct: dayPct,
               label: 'Day ' + daily.day + ' of ' + DAILY_LADDER.length,
               btn: daily.claimedToday ? 'Collected' : 'Claim', disabled: false },
    };

    // Built once. After that only the live text changes, in place: rebuilding
    // the cards on every change re-made their pictures, so the tab flashed
    // and re-decoded its art during swipes (2026-11-05).
    if(!body.querySelector('.ev-weekly')){
      body.innerHTML =
        card('weekly', 'ev-weekly', 'gold', '', 0, '', 'claimWeeklyBtn', '', true,
             // Built from the goal, so the card can't disagree with the meter.
             'Score ' + WEEKLY_GOAL.toLocaleString() + ' points this week<br>for a big coin reward!') +
        card('daily', 'ev-daily', 'silver', '', 0, '', 'claimDailyBtn', '', false,
             'Come back every day.<br>Longer streaks pay more!');

      /* The card opens the panel; the panel is what pays. It opens when
         today is already collected too, so the week is still readable. */
      $('claimDailyBtn').addEventListener('click', openPanel);
      $('claimWeeklyBtn').addEventListener('click', e => {
        const paid = claimWeekly();
        if(!paid) return;
        Reward.show([{ kind: 'coins', qty: paid }]);
      });
    }
    for(const kind of ['weekly', 'daily']){
      const el = body.querySelector('.ev-' + kind), v = live[kind];
      const set = (sel, prop, val) => { const n = el.querySelector(sel); if(n[prop] !== val) n[prop] = val; };
      set('.ev-t', 'textContent', v.timer);
      const bar = el.querySelector('.ev-meter i');
      if(bar.style.width !== v.pct + '%') bar.style.width = v.pct + '%';
      set('.ev-meter b', 'textContent', v.label);
      set('.ev-claim', 'textContent', v.btn);
      set('.ev-claim', 'disabled', v.disabled);
    }
  }

  UI.onChange(render);

  // The countdowns are the only thing that goes stale on their own, and they
  // are shown to the minute, so a minute is as often as this needs to run.
  setInterval(render, 60000);

  render();

  /*
   * What Home's side rails show (home.js reads this at paint time - this
   * file loads after it). Every rail button leads to something real here.
   */
  window.Events = {
    openDaily: openPanel,
    openDash,
    dash(){ const d = dashState(); return { played: d.played, score: d.score }; },
    // today's dash bonus for the results screen: what it pays, the tier it
    // reached and the next one up (null at the top), and collecting it -
    // the same claim as the Dash card, so it pays once from either place
    dashBonus(){
      const d = dashState();
      const i = DASH_TIERS.findIndex(t => d.score >= t.score);
      return { reward: d.reward, claimed: d.claimed, from: i >= 0 ? DASH_TIERS[i].score : 0,
               next: i > 0 ? DASH_TIERS[i - 1] : i < 0 ? DASH_TIERS[DASH_TIERS.length - 1] : null };
    },
    collectDash(){ const paid = claimDash(); if(paid){ UI.changed(); } return paid; },
    // Scroll Events so the weekly card sits clear of the tab bar - for the
    // results screen's weekly bar, which comes here to claim. Usually a no-op.
    showWeekly(){
      const sc = $('eventsScreen'), card = sc && sc.querySelector('.ev-weekly');
      const bar = document.querySelector('.tabbar');
      if(!card || !bar) return;
      const s = sc.getBoundingClientRect(), c = card.getBoundingClientRect();
      const k = s.height / sc.clientHeight || 1;   // the stage is scaled
      const bottom = bar.getBoundingClientRect().top;
      const top = s.top + 90 * k;                    // under the purse row
      if(c.bottom > bottom) sc.scrollTop += (c.bottom - bottom) / k + 16;
      else if(c.top < top) sc.scrollTop -= (top - c.top) / k;
    },
    // the weekly challenge's running total, for the results screen
    weekly(){ const w = weeklyState(); return { score: w.score, goal: WEEKLY_GOAL, claimed: w.claimed }; },
    status(){
      const daily = dailyState(), weekly = weeklyState(), dash = dashState();
      return {
        dailyReady: !daily.claimedToday,
        dashOpen: !dash.played,
        dashPay: dash.played && !dash.claimed && dash.reward > 0,
        weeklyPct: weekly.pct,
        weeklyReady: weekly.done && !weekly.claimed,
        tomorrow: countdown(timeToTomorrow()),
      };
    },
  };

  /*
   * The daily reward greets a returning player the way every live-ops game
   * does: once per launch, if today's is unclaimed. Never on a first launch
   * (no run ever played) - that one belongs to the board and its tutorial.
   */
  const returning = ['cascadeConnectBest', 'cascadeClassicBest', 'cascadeDashBest']
    .some(k => Number(read(k)) > 0);
  // Only over a settled Home: after the loading screen, never during a run
  // or over another popup (a fast PLAY used to get it on top of the board).
  function greet(){
    if(dailyState().claimedToday) return;
    const busy = document.getElementById('boot') || document.body.classList.contains('in-game') ||
      !document.body.classList.contains('on-home') || document.querySelector('.dr-back:not([hidden])') ||
      // the results screen sits over Home without in-game (found 2026-11-05:
      // the popup landed on top of a run's results)
      document.querySelector('#resultScreen.show, #gameScreen.show, .rw');
    if(busy){ setTimeout(greet, 800); return; }
    openPanel();
  }
  if(returning && !dailyState().claimedToday) setTimeout(greet, 700);

})();
