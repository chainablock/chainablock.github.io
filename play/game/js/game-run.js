/*
 * game-run.js - the timer, freeze, bomb, the frame loop, endGame, the results screen, scoring.
 *
 * Part 6 of 8 of the game engine (see ARCHITECTURE.md). The parts are plain
 * scripts sharing one global scope, loaded in order by index.html: a function
 * may call one from a later part, but code that runs at load time may only use
 * what earlier parts defined. Other screens use only window.Game (game-input.js).
 */

const COLOR_GREEN  = [46, 204, 135];  // plenty of time
const COLOR_YELLOW = [255, 209, 61];  // getting close
const COLOR_RED    = [255, 77, 109];  // about to lose

function updateTimerBar(){
  const pct = Math.max(0, Math.min(1, timeLeft / timerDuration));
  timerFill.style.width = (pct * 100) + '%';

  // continuous green -> yellow -> red as time runs out, not discrete jumps
  let rgb;
  if(pct > 0.5){
    const t = (pct - 0.5) / 0.5;       // 0 at midpoint, 1 at full
    rgb = lerpColor(COLOR_YELLOW, COLOR_GREEN, t);
  } else {
    const t = pct / 0.5;               // 0 at empty, 1 at midpoint
    rgb = lerpColor(COLOR_RED, COLOR_YELLOW, t);
  }
  timerFill.style.backgroundColor = `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;

  timerFill.classList.toggle('low', pct <= 0.18);

  // the dash's clock face: whole seconds, rounded up so it reads 1:00 at
  // the start and only hits 0:00 as the run ends
  const secs = Math.ceil(Math.max(0, timeLeft));
  const text = Math.floor(secs / 60) + ':' + String(secs % 60).padStart(2, '0');
  if(dashClockTime.textContent !== text) dashClockTime.textContent = text;
  dashClock.classList.toggle('low', secs <= 10);
}

// A clear refills the timer - except in a dash, which is one fixed minute.
function refillTimer(){
  if(timerFrozen || gameMode === 'dash') return;
  timeLeft = timerDuration;
  updateTimerBar();
}

function tickDropAnim(dt){
  for(const key in dropAnim){
    const a = dropAnim[key];
    a.elapsed += dt;
    if(a.elapsed >= a.duration){ delete dropAnim[key]; if(FEEL) landAnim[key] = 0; }
  }
  // no sound when a fall lands: the chime after every chain was dropped on request, 2026-11-08
  for(const key in swapAnim){
    const a = swapAnim[key];
    a.elapsed += dt;
    if(a.elapsed >= a.duration) delete swapAnim[key];
  }
}

function tickTimer(dt){
  if(timerFrozen || tutorial || pinkIntro){ return; }
  timeLeft -= dt;
  const whole = Math.ceil(timeLeft);
  const tickWindow = Math.max(2, Math.min(5, Math.round(timerDuration * 0.3)));
  if(whole < lastWholeSecond && whole >= 1 && whole <= tickWindow) play('timeLow');
  lastWholeSecond = whole;
  if(timeLeft <= 0){
    timeLeft = 0;
    play('timeUp');
    updateTimerBar();
    startTimeUp();
    return;
  }
  updateTimerBar();
}

// Frost on the glass while a freeze is on: a haze and fine ice crystals
// growing in from every edge of the screen, deepest in the corners. Drawn
// here rather than shipped as art so it fits any screen shape and stays sharp.
// Units are stage px. Away from the corners it stays within about 60 of the
// edge, which keeps it off the timer bar and nearly all the bricks.
// The first canvas is the still haze, soft enough for half the pixels. The ice
// arms are dealt in turn across the other three, so neighbours are on different
// layers and sway out of step (.freeze-frost canvas in base.css).
function drawFrost(w, h, scale){
  const [hazeCanvas, ...armCanvases] = freezeFrost.querySelectorAll('canvas');
  hazeCanvas.width = Math.round(w * scale / 2);
  hazeCanvas.height = Math.round(h * scale / 2);
  const haze = hazeCanvas.getContext('2d');
  haze.scale(scale / 2, scale / 2);
  const corner = (x, y) => {
    const d = Math.min(Math.hypot(x, y), Math.hypot(w - x, y), Math.hypot(x, h - y), Math.hypot(w - x, h - y));
    return 1 + 1.1 * Math.max(0, 1 - d / 130);
  };
  // every point along the border, with the direction pointing into the screen
  const edge = (step, each) => {
    for(let x = 0; x <= w; x += step){ each(x, 0, Math.PI / 2); each(x, h, -Math.PI / 2); }
    for(let y = 0; y <= h; y += step){ each(0, y, 0); each(w, y, Math.PI); }
  };

  edge(16, (x, y) => {
    const r = (24 + Math.random() * 22) * corner(x, y);
    const g = haze.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(232,247,255,0.5)');
    g.addColorStop(0.55, 'rgba(190,232,255,0.2)');
    g.addColorStop(1, 'rgba(170,225,255,0)');
    haze.fillStyle = g;
    haze.fillRect(x - r, y - r, r * 2, r * 2);
  });

  // Ice branches at 60 degrees, so each arm throws side arms at that angle.
  const layers = armCanvases.map(() => [new Path2D(), new Path2D(), new Path2D()]);
  const grow = (paths, x, y, angle, len, depth) => {
    const path = paths[depth];
    const steps = 3;
    path.moveTo(x, y);
    for(let i = 1; i <= steps; i++){
      angle += (Math.random() - 0.5) * 0.14;
      x += Math.cos(angle) * len / steps;
      y += Math.sin(angle) * len / steps;
      path.lineTo(x, y);
      if(depth > 0){
        const rest = len * (1 - i / (steps + 1)) * 0.5;
        grow(paths, x, y, angle + Math.PI / 3, rest, depth - 1);
        grow(paths, x, y, angle - Math.PI / 3, rest, depth - 1);
        path.moveTo(x, y);
      }
    }
  };
  let dealt = 0;
  edge(21, (x, y, inward) => {
    const len = (20 + Math.random() * 18) * corner(x, y);
    grow(layers[dealt++ % layers.length],
         x + (Math.random() - 0.5) * 12, y + (Math.random() - 0.5) * 12,
         inward + (Math.random() - 0.5) * 1.1, len, 2);
  });
  armCanvases.forEach((canvas, i) => {
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext('2d');
    ctx.scale(scale, scale);
    ctx.lineCap = 'round';
    [[0.5, 0.75], [0.8, 0.85], [1.25, 1]].forEach(([width, alpha], depth) => {
      ctx.strokeStyle = 'rgba(70,165,240,' + (0.3 * alpha) + ')';
      ctx.lineWidth = width * 3.2;
      ctx.stroke(layers[i][depth]);
    });
    [[0.5, 0.75], [0.8, 0.85], [1.25, 1]].forEach(([width, alpha], depth) => {
      ctx.strokeStyle = 'rgba(255,255,255,' + alpha + ')';
      ctx.lineWidth = width;
      ctx.stroke(layers[i][depth]);
    });
  });
}

// Fits the frost's box to the real screen, in stage px, since .stage is its
// containing block and is scaled. Redraws only when the size has changed.
let frostSize = '';
function layoutFrost(){
  const stage = document.querySelector('.stage');
  const sr = stage.getBoundingClientRect();
  const k = sr.width / stage.offsetWidth;
  const screenH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-h')) || window.innerHeight;
  const w = window.innerWidth / k, h = screenH / k;
  freezeFrost.style.left = (-sr.left / k) + 'px';
  freezeFrost.style.top = (-sr.top / k) + 'px';
  freezeFrost.style.width = w + 'px';
  freezeFrost.style.height = h + 'px';
  const scale = k * Math.min(window.devicePixelRatio || 1, 2);
  const size = Math.round(w * scale) + 'x' + Math.round(h * scale);
  if(size === frostSize) return;
  frostSize = size;
  drawFrost(w, h, scale);
}
window.addEventListener('resize', () => { if(timerFrozen) layoutFrost(); });

// FREEZE power-up: holds the timer exactly where it is for 10 seconds, with an
// icy shimmer on the bar and frost around the screen, then resumes right
// where it left off.
function activateFreeze(){
  if(timerFrozen || !running || timeUp || tutorial || pinkIntro) return;
  if(freezeCharges > 0){
    freezeCharges -= 1;
    localStorage_safe_set(freezeCharges, 'cascadeConnectFreezeCharges');
  } else { outOf(freezeBtn, 'freezes'); return; }
  hooks.onHaptic(22);
  timerFrozen = true;   // the sound is Tomas's freeze loop, startFreezeSound() below
  freezeSecondsLeft = 10;
  timerFill.classList.remove('low');
  timerFill.classList.add('frozen');
  timerFreezeOverlay.classList.toggle('still', stillPopups());
  timerFreezeOverlay.classList.add('active');
  layoutFrost();
  freezeFrost.classList.toggle('still', stillPopups());
  freezeFrost.classList.add('active');
  startFreezeSound();
  freezeBtn.disabled = true;
  freezeLabel.textContent = freezeSecondsLeft;
}

// Use the same game clock for every countdown, preserving partial seconds.
function tickCountdowns(dt){
  if(pinkIntro) return;
  const cfg = DIFFICULTIES[currentDifficulty];
  speedTimer += dt * 1000;
  if(speedTimer >= cfg.rampIntervalMs){
    speedTimer -= cfg.rampIntervalMs;
    scrollSpeed = Math.min(scrollSpeed * cfg.scrollGrowth, baseScrollSpeed * scrollSpeedCapMult);
    // Not during a freeze: the bar is timeLeft / timerDuration, so shortening
    // the timer would make it jump when the freeze ends.
    if(gameMode !== 'dash' && !timerFrozen){
      timerDuration = Math.max(cfg.timerFloor, timerDuration * cfg.timerDecay);
      timeLeft = Math.min(timeLeft, timerDuration);
    }
  }
  if(timerFrozen){
    freezeSecondsLeft = Math.max(0, freezeSecondsLeft - dt);
    if(freezeSecondsLeft === 0) endFreeze();
    else freezeLabel.textContent = Math.ceil(freezeSecondsLeft);
  }
  // A cascade waits while a chain is held: input is no longer locked for
  // the whole cascade (on request, 2026-11-04 - "a block doesn't let me
  // pass for a good second"), so the next wave must not rewrite the
  // colours a drag in progress has read. It resolves once the finger lifts.
  // It also waits out a swap still resolving: a wave dropping bricks into
  // the swapped cells would let tickPendingSwaps restore colours over
  // unrelated bricks (found by Codex review).
  if(dragging || pendingSwaps.length || Object.keys(swapAnim).length) return;
  const pending = cascadeDelays;
  cascadeDelays = [];
  for(const delay of pending){
    if(delay > dt) cascadeDelays.push(delay - dt);
    else if(resolveOneWave()){
      play('cascade', Math.min(++cascadeWave * 2, 12));
      refillTimer();
      runCascade();
    } else { cascadeWave = 0; }
  }
}

function endFreeze(){
  timerFrozen = false;
  timerFill.classList.remove('frozen');
  timerFreezeOverlay.classList.remove('active');
  freezeFrost.classList.remove('active');
  stopFreezeSound();
  freezeBtn.disabled = false;
  updateFreezeBadge();
  updateTimerBar(); // restore the bar's true color/low-state for the current timeLeft
}

freezeBtn.addEventListener('click', activateFreeze);

// BOMB power-up: drops a bomb on a random board cell; after a short fuse
// it explodes, clearing everything within BOMB_RADIUS (Chebyshev/"king
// move" distance) and resetting the timer bar to full.
function activateBomb(){
  if(bombPending || !running || timeUp || tutorial || pinkIntro || pendingSwaps.length) return;
  if(bombCharges > 0){
    bombCharges -= 1;
    localStorage_safe_set(bombCharges, 'cascadeConnectBombCharges');
  } else { outOf(bombBtn, 'bombs'); return; }
  hooks.onHaptic(22);
  updateBombBadge();
  const r = Math.floor(Math.random() * ROWS);
  const c = Math.floor(Math.random() * COLS);
  bombPending = { r, c, fuse: BOMB_FUSE_TIME };
  path = [];
  dragging = false;
  swapTarget = null;
  bombBtn.disabled = true;
}

function resetBomb(){
  bombPending = null;
  bombBtn.disabled = false;
}

function tickBomb(dt){
  if(!bombPending) return;
  bombPending.fuse -= dt;
  if(bombPending.fuse <= 0){
    explodeBomb(bombPending.r, bombPending.c);
    bombPending = null;
  }
}

function explodeBomb(br, bc){
  hooks.onHaptic(45);
  play('bomb');
  const big = FEEL && !reduceMotion;
  if(big){
    // a held beat, then a shockwave, a hard shake and the bricks flying out
    const HOLD = 0.09;
    hitStopUntil = performance.now() + HOLD * 1000;
    const ctr = cellCenter(br, bc);
    spawnClearEffect(br, bc, 5, 2.2);   // one big orange burst at the centre
    blast = { x: ctr.x, y: ctr.y, t: -HOLD };
    play('thump', 0, HOLD, 1.1);
    play('whump', 0, HOLD);
    setTimeout(() => kick(0.9), HOLD * 1000);
  }
  let count = 0;
  for(let r = Math.max(0, br - BOMB_RADIUS); r <= Math.min(ROWS-1, br + BOMB_RADIUS); r++){
    for(let c = Math.max(0, bc - BOMB_RADIUS); c <= Math.min(COLS-1, bc + BOMB_RADIUS); c++){
      if(Math.max(Math.abs(r-br), Math.abs(c-bc)) > BOMB_RADIUS) continue;
      const color = grid[r][c];
      if(color === null || color === undefined) continue;
      if(color === SPECIAL) continue; // only the player collects it - a bomb leaves it standing
      // with the flying bricks there is no sparkle per brick: on a full
      // board that was ~470 blurred particles at once, a 50ms frame on a phone
      if(!big) spawnClearEffect(r, c, color, 1.3);
      if(big){
        const p = cellCenter(r, c);
        const centre = r === br && c === bc;
        const ang = Math.atan2(r - br, c - bc) + (Math.random() - 0.5) * 0.6, sp = (centre ? 0.3 : 1) * CELL * (3 + Math.random() * 2.4);
        debris.push({ x: p.x, y: p.y, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - CELL * (5.4 + Math.random() * 2.4),
                      rot: 0, spin: (Math.random() - 0.5) * 30, t: -0.09, gem: gemFor(color) });
      }
      grid[r][c] = null;
      count++;
    }
  }
  if(count > 0){
    const gained = count * 10 + Math.max(0, count-3) * 8;
    addScore(gained);
  }
  applyGravity();
  refillTimer();
  bombBtn.disabled = false;
  runCascade();
}

bombBtn.addEventListener('click', activateBomb);

function loop(now){
  if(paused){
    animationFrame = requestAnimationFrame(loop);
    return;
  }
  if(!running) return;
  // now is the frame's start, which can be a little before the
  // performance.now() initGame stamped - so the first dt can be negative
  const dt = Math.max(0, Math.min((now - lastTickTime) / 1000, 0.05));
  lastTickTime = now;

  if(tutorial || pinkIntro){
    if(tutorial) tickTutorial(dt);
    if(pinkIntro) positionPinkIntro();
    draw();
    animationFrame = requestAnimationFrame(loop);
    return;
  }
  // the beats where the board shows something and nothing else moves
  const nowMs = performance.now();
  if(timeUp || nowMs < hitStopUntil || nowMs < introUntil){
    if(timeUp) tickTimeUp(dt);
    else if(nowMs >= hitStopUntil){ tickDropAnim(dt); tickFeel(dt); }
    // the continue offer pauses (running=false): keep the loop alive for
    // the resume, or a paid continue leaves the board frozen grey
    if(!running && !paused) return;
    draw();
    animationFrame = requestAnimationFrame(loop);
    return;
  }
  if(introGo){
    introGo = false;
    lastInputAt = nowMs;
    floaters.push({ text: 'GO!', x: SIZE / 2, y: SIZE * 0.45, t: 0, life: 0.8, size: CELL * 1.1, tint: '#7dff9a', big: true });
    play('count', 5);
  }
  tickDirectionFlash(dt);
  tickScroll(dt);
  tickTimer(dt);
  if(paused){ animationFrame = requestAnimationFrame(loop); return; }
  if(!running) return;
  tickCountdowns(dt);
  tickBomb(dt);
  tickDropAnim(dt);
  tickPendingSwaps(dt);
  tickParticles(dt);
  tickFeel(dt);
  placeOwedSpecials();
  showObstacleTip();
  if(!running) return;
  draw();

  animationFrame = requestAnimationFrame(loop);
}

let pendingIsNewHigh = false;

function endGame(){
  if(!running && !paused) return;
  // anything a popup still had queued (a count-in, a closing animation)
  // belongs to the run that is ending (found by Codex review)
  popupGeneration++;
  resumePending = false;
  document.getElementById('resumeCountin').hidden = true;
  stopTutorial();
  stopPinkIntro();
  cancelAnimationFrame(animationFrame);
  pauseModal.hidden = true;
  closeContinueOffer();
  paused = false;
  gameScreen.inert = false;
  clearTimeout(newBestTimeout);
  newBestBanner.hidden = true;
  running = false;
  timeUp = null;
  timerContainer.classList.remove('up');
  speedTimer = 0;
  endFreeze();
  resetBomb();
  const prevBest = best;
  const isNewHigh = score > best;
  if(isNewHigh){
    best = bests[gameMode] = score;
    bestVal.textContent = fmt(best);
    localStorage_safe_set(best, BEST_KEYS[gameMode]);
  }
  pendingIsNewHigh = isNewHigh;

  const coinsBefore = coins;
  const coinsEarnedThisRound = Math.floor(score / COINS_PER_POINT_DIVISOR);
  coins += coinsEarnedThisRound;
  localStorage_safe_set(coins, 'cascadeConnectCoins');
  coinBadgeAmount.textContent = fmtCoins(coins);

  // The shell's challenges are driven by what a run actually produced, so
  // the run reports it rather than anything having to guess from the
  // score it can see on the home screen afterwards. Before the results,
  // which read the weekly total it has just added to.
  hooks.onRunEnd({ score, coinsEarned: coinsEarnedThisRound, isNewHigh, mode: gameMode });

  gameScreen.classList.remove('show');
  showResults({ prevBest, isNewHigh, coinsBefore, coinsEarned: coinsEarnedThisRound });
}

const MODE_NAMES = { scroll: 'Scroll', classic: 'Classic', dash: 'Daily Dash' };
const shortNum = n => n >= 1e6 ? (n/1e6).toFixed(n >= 1e7 ? 0 : 1).replace(/\.0$/, '') + 'M'
                   : n >= 1e3 ? Math.floor(n/1e3) + 'k' : String(n);

function clearResultTimers(){
  clearInterval(scoreCountTimer);
  resultTimers.forEach(clearTimeout);
  resultTimers = [];
  resultLanded = null;
  resultGeneration++;
  stopFlyingCoins();
}
function stopFlyingCoins(){
  flyingCoins.forEach(({ el, anim }) => { anim.onfinish = null; anim.cancel(); el.remove(); });
  flyingCoins = [];
}

/*
 * The end-of-run screen. Score counts up (a tap skips it), then the best-
 * score line, then the reward rows one by one: coins flying into the purse,
 * the castle bar, the weekly bar. Every number is true: coins were already
 * added in endGame - the flying coins are only the animation - and each
 * bar's faint part is where it stood before this run.
 */
function showResults({ prevBest, isNewHigh, coinsBefore, coinsEarned }){
  clearResultTimers();
  const $ = id => document.getElementById(id);
  const still = reduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const close = prevBest > 0 && !isNewHigh && score >= prevBest * 0.9;

  $('resTitle').textContent = isNewHigh && prevBest > 0 ? 'New best!'
    : prevBest === 0 || score >= prevBest * 0.6 ? 'Great run!' : 'Nice try!';
  $('resChain').textContent = runStats.longest || '-';
  $('resCleared').textContent = fmt(runStats.cleared);
  $('resMode').textContent = MODE_NAMES[gameMode] || 'Classic';
  $('resVs').innerHTML = '';
  $('resCoins').textContent = fmt(coinsBefore);
  $('resCoinAmt').textContent = '+' + fmt(coinsEarned);
  finalScore.classList.remove('landed');
  finalScore.textContent = '0';
  $('resStamp').classList.remove('on');

  // castle: shown while there is a castle to build, or if this run added to it
  const castle = window.Castle;
  const castleRow = $('resRowCastle');
  const added = castle ? Math.max(0, castle.count - runStats.castleAtStart) : 0;
  castleRow.hidden = !castle || (castle.count >= castle.total && !added);
  if(!castleRow.hidden){
    const before = castle.count - added;
    $('resCastleWas').style.width = (before / castle.total * 100) + '%';
    $('resCastleNow').style.width = $('resCastleWas').style.width;
    $('resCastleTxt').textContent = castle.count + ' / ' + castle.total;
    $('resCastleNote').textContent = added
      ? '+' + added + (added === 1 ? ' brick' : ' bricks')
      : 'Find pink bricks';
  }
  // weekly: the total onRunEnd just added this run to
  const weekly = window.Events && window.Events.weekly ? window.Events.weekly() : null;
  const weekRow = $('resRowWeek');
  weekRow.hidden = !weekly;
  if(weekly){
    const before = Math.max(0, weekly.score - score);
    $('resWeekWas').style.width = Math.min(100, before / weekly.goal * 100) + '%';
    $('resWeekNow').style.width = $('resWeekWas').style.width;
    // Reached and waiting: the bar is a button to Events, where the claim is.
    // Already claimed this week: a green bar that says so.
    const ready = weekly.score >= weekly.goal && !weekly.claimed;
    const bar = $('resWeekBar');
    bar.disabled = !ready;
    bar.classList.toggle('ready', ready);
    bar.classList.toggle('claimed', !!weekly.claimed);
    $('resWeekTxt').textContent = weekly.claimed ? 'Claimed' : ready ? 'Ready to claim'
      : shortNum(weekly.score) + ' / ' + shortNum(weekly.goal);
  }
  // Daily Dash: its score bonus, with a COLLECT right here
  const dashRow = $('resRowDash'), dashNext = $('resDashNext');
  const bonus = gameMode === 'dash' && window.Events && Events.dashBonus ? Events.dashBonus() : null;
  dashRow.hidden = !bonus || !bonus.reward;
  dashNext.hidden = dashRow.hidden || !bonus.next;
  if(!dashRow.hidden){
    $('resDashAmt').textContent = $('resDashGotAmt').textContent = '+' + fmt(bonus.reward);
    $('resDashNote').textContent = bonus.from > 1 ? fmt(bonus.from) + '+ score' : 'for playing';
    const paint = claimed => {
      $('resDashBtn').hidden = claimed;
      $('resDashGot').hidden = !claimed;
      dashRow.classList.toggle('done', claimed);
    };
    paint(bonus.claimed);
    $('resDashBtn').onclick = () => {
      const paid = Events.collectDash();
      if(!paid) return;
      coins = Game.coins;
      stopFlyingCoins();   // or a late one would write the old total back
      $('resCoins').textContent = fmt(coins);
      paint(true);
      if(window.Reward) Reward.show([{ kind: 'coins', qty: paid }]);
    };
    if(bonus.next) dashNext.innerHTML = 'Reach <b>' + fmt(bonus.next.score) + '</b> for <b>+' + fmt(bonus.next.coins) + '</b> next time';
  }
  for(const id of ['resRowCoins','resRowDash','resRowCastle','resRowWeek']) $(id).classList.remove('in');

  const noReplay = !hooks.canPlay(gameMode);
  const again = $('playAgainBtn');
  again.disabled = noReplay;
  $('playAgainLabel').textContent = noReplay ? 'BACK TOMORROW' : 'PLAY AGAIN';
  const doubleBtn = $('resDoubleBtn');
  doubleBtn.hidden = !(window.Ads && Ads.isReady('double_coins') && coinsEarned > 0);
  doubleBtn.disabled = false;
  const generation = ++resultGeneration;
  doubleBtn.onclick = () => {
    if(leavingResults) return;
    doubleBtn.disabled = true;
    // HOME and PLAY AGAIN wait for the video: a tap as it opened used to
    // start a run behind it, or leave and lose the coins it paid for
    leavingResults = true;
    Promise.resolve(Ads.show('double_coins')).catch(() => false).then(ok => {
      leavingResults = false;
      // no video ready to try again with: no button, rather than a dead one
      if(!ok){ doubleBtn.disabled = false; doubleBtn.hidden = !Ads.isReady('double_coins'); return; }
      const before = coins;
      coins += coinsEarned;                 // paid before anything can return
      localStorage_safe_set(coins, 'cascadeConnectCoins');
      if(window.UI) UI.changed();
      if(generation !== resultGeneration) return;
      coinBadgeAmount.textContent = fmtCoins(coins);
      stopFlyingCoins();   // or a late one would write the old total back
      $('resCoins').textContent = fmt(before);
      doubleBtn.hidden = true;
      // the payoff, again: the row's amount ticks up to double while a fresh
      // shower of coins flies into the purse and counts it up
      const amt = $('resCoinAmt'), row = $('resRowCoins');
      row.classList.remove('dbl'); void row.offsetWidth; row.classList.add('dbl');
      let t = 0;
      const steps = 16, tick = setInterval(() => {
        if(generation !== resultGeneration){ clearInterval(tick); return; }
        t++;
        amt.textContent = '+' + fmt(Math.round(coinsEarned * (1 + t / steps)));
        if(t < steps) play('tally'); else clearInterval(tick);
      }, 45);
      resultTimers.push(setTimeout(() => flyCoins(before, coins, still), 120));
      // frames can stall; the purse must still end on the true total
      resultTimers.push(setTimeout(() => { $('resCoins').textContent = fmt(coins); }, 1400));
    });
  };

  resultScreen.classList.add('show');
  $('resSkip').hidden = still;

  const later = (ms, fn) => resultTimers.push(setTimeout(fn, still ? 0 : ms));
  function reveal(instant){
    clearInterval(scoreCountTimer);
    resultLanded = null;
    $('resSkip').hidden = true;
    finalScore.textContent = fmt(score);
    finalScore.classList.add('landed');
    if(!instant) play('scoreLand');
    if(isNewHigh){
      $('resVs').innerHTML = '<span class="res-newbest">' +
        (prevBest > 0 ? 'NEW BEST! +' + fmt(score - prevBest) : 'NEW BEST!') + '</span>';
      // beating a real record gets its moment: the screen dims, a low
      // whump, then NEW BEST stamps in with light rays and confetti
      const stamp = $('resStamp');
      if(prevBest > 0 && !still && FEEL){
        stamp.classList.remove('on'); void stamp.offsetWidth; stamp.classList.add('on');
        play('whump');
        later(280, () => { spawnConfetti(); play('newBest'); buzzPattern(14, 3, 90); });
      } else {
        spawnConfetti();
        play('newBest');
      }
      // a record beaten is the happiest moment there is: once it has landed, maybe ask for a rating (review.js)
      if(prevBest > 0) resultTimers.push(setTimeout(() => { if(generation === resultGeneration && window.Review) Review.maybeAsk(); }, 2600));
    } else {
      if(score > 0) play('runDone');
      if(prevBest > 0 && score === prevBest){
        $('resVs').innerHTML = '<b>Tied</b> your ' + (MODE_NAMES[gameMode] || '') + ' best!';
      } else if(close){
        $('resVs').innerHTML = '<b>' + fmt(prevBest - score) + '</b> from your ' + (MODE_NAMES[gameMode] || '') + ' best';
      } else if(prevBest > 0){
        $('resVs').textContent = 'Best: ' + fmt(prevBest);
      }
    }
    const go = instant ? (ms, fn) => fn() : later;
    go(250, () => { $('resRowCoins').classList.add('in'); flyCoins(coinsBefore, coins, instant || still); });
    go(500, () => dashRow.classList.add('in'));
    go(700, () => {
      castleRow.classList.add('in');
      if(castle && !castleRow.hidden) go(150, () => { $('resCastleNow').style.width = (castle.count / castle.total * 100) + '%'; });
    });
    go(1050, () => {
      weekRow.classList.add('in');
      if(weekly) go(150, () => { $('resWeekNow').style.width = Math.min(100, weekly.score / weekly.goal * 100) + '%'; });
    });
  }

  // The count-up and its tally tick run even with Reduce Motion on: a number
  // climbing is not movement, and the tick is the payoff sound of a run.
  if(score <= 0){ reveal(true); return; }
  // ease out over about 1.1s, in 50ms ticks
  let ticks = 0;
  const total = 22;
  resultLanded = () => reveal(true);
  scoreCountTimer = setInterval(() => {
    ticks++;
    const t = ticks / total;
    // fast, then slowing into the landing; each tick a little higher
    finalScore.textContent = fmt(Math.round(score * (1 - Math.pow(1 - t, 4))));
    if(ticks < total) play('tally', ticks * 0.5);
    if(ticks >= total) reveal(false);
  }, 50);
}

// Representative coins arc from the coins row into the purse, which counts
// up as each lands. The balance was already credited; this is only a show.
function flyCoins(from, to, instant){
  const purse = document.getElementById('resCoins');
  const src = document.querySelector('#resRowCoins > img');
  const dst = document.querySelector('#resPurse img');
  if(instant || from === to || !src || !dst || !src.getBoundingClientRect || typeof src.animate !== 'function'){
    purse.textContent = fmt(to);
    return;
  }
  // Inside the scaled .stage, which is the containing block of anything fixed
  // in it, so screen px are converted into the stage's own unscaled px.
  const stage = document.querySelector('.stage');
  const sr = stage.getBoundingClientRect(), k = sr.width / stage.offsetWidth;
  const a = src.getBoundingClientRect(), b = dst.getBoundingClientRect();
  const ax = (a.left - sr.left) / k + 5, ay = (a.top - sr.top) / k + 5;
  const dx = (b.left - a.left) / k - 5, dy = (b.top - a.top) / k - 5;
  const n = 12;
  for(let i = 0; i < n; i++){
    const c = document.createElement('img');
    c.src = 'assets/coin_star.webp';
    c.className = 'res-fly';
    c.alt = '';
    c.style.left = ax + 'px';
    c.style.top = ay + 'px';
    stage.appendChild(c);
    const mx = Math.random() * 140 - 30, my = -90 - Math.random() * 70;
    const anim = c.animate([
      { transform: 'translate(0,0) scale(.6)', opacity: 0 },
      { transform: `translate(${mx}px,${my}px) scale(1.15)`, opacity: 1, offset: .35 },
      { transform: `translate(${dx}px,${dy}px) scale(.8)`, opacity: 1 },
    ], { duration: 620, delay: i * 75, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'both' });
    flyingCoins.push({ el: c, anim });
    anim.onfinish = () => {
      c.remove();
      flyingCoins = flyingCoins.filter(f => f.el !== c);
      purse.textContent = fmt(Math.round(from + (to - from) * (i + 1) / n));
      const p = document.getElementById('resPurse');
      p.classList.remove('bump'); void p.offsetWidth; p.classList.add('bump');
      play('tally', 7 + i * 0.6);   // a clink per coin, climbing
    };
  }
}

// a temporary confetti burst - pieces are removed automatically after
// they finish falling, so it never lingers or piles up
function spawnConfetti(){
  confettiContainer.innerHTML = '';
  const colors = GEMS.map(g => g.color);
  const count = 70;
  for(let i=0;i<count;i++){
    const piece = document.createElement('div');
    piece.className = 'confetti-piece';
    const color = colors[Math.floor(Math.random()*colors.length)];
    const duration = 2.2 + Math.random()*1.4;
    const delay = Math.random()*0.4;
    piece.style.left = (Math.random()*100) + '%';
    piece.style.background = color;
    piece.style.borderRadius = Math.random() < 0.5 ? '2px' : '50%';
    piece.style.animationDuration = duration + 's';
    piece.style.animationDelay = delay + 's';
    confettiContainer.appendChild(piece);
  }
  setTimeout(() => { confettiContainer.innerHTML = ''; }, 4200);
}

function addScore(n){
  score += n * 10;
  scoreVal.textContent = fmt(score);
  bumpScore();
  if(!newBestShown && runBest > 0 && score > runBest){
    newBestShown = true;
    play('newBestLive');
    newBestBanner.classList.toggle('still', reduceMotion);
    newBestBanner.hidden = false;
    newBestTimeout = setTimeout(() => { newBestBanner.hidden = true; }, 1400);
  }
  checkDirectionThresholds();
  checkScoreSpeedThresholds();
  checkSpecialThresholds();
}
