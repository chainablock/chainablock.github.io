/*
 * game-input.js - pointer input and chains, the pink-brick intro, home, the continue/pause popups, window.Game.
 *
 * Part 8 of 8 of the game engine (see ARCHITECTURE.md). The parts are plain
 * scripts sharing one global scope, loaded in order by index.html: a function
 * may call one from a later part, but code that runs at load time may only use
 * what earlier parts defined. Other screens use only window.Game (game-input.js).
 */

// ---- input handling ----

function getCell(clientX, clientY){
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  // Undo the residual blend's displacement first, so a tap in the ~0.3s
  // after a direction switch lands on the gem that is actually drawn there.
  const rd = residualShift();
  const x = (clientX - rect.left) * scaleX - rd.x;
  const y = (clientY - rect.top) * scaleY - MARGIN - rd.y;

  let r, c;
  if(scrollDirection === 'up'){
    c = Math.floor(x / CELL);
    r = Math.floor((y + scrollOffset) / CELL);
  } else if(scrollDirection === 'down'){
    c = Math.floor(x / CELL);
    r = Math.floor((y - scrollOffset) / CELL);
  } else if(scrollDirection === 'left'){
    r = Math.floor(y / CELL);
    c = Math.floor((x + scrollOffset) / CELL);
  } else if(scrollDirection === 'right'){
    r = Math.floor(y / CELL);
    c = Math.floor((x - scrollOffset) / CELL);
  } else {
    // diagonal: invert the same x+=d/y-=d style offset applied in
    // applyDirOffset, using the diagonal-scaled distance
    const d = scrollOffset * DIAG;
    if(scrollDirection === 'ne'){
      c = Math.floor((x - d) / CELL);
      r = Math.floor((y + d) / CELL);
    } else if(scrollDirection === 'nw'){
      c = Math.floor((x + d) / CELL);
      r = Math.floor((y + d) / CELL);
    } else if(scrollDirection === 'se'){
      c = Math.floor((x - d) / CELL);
      r = Math.floor((y - d) / CELL);
    } else { // sw
      c = Math.floor((x + d) / CELL);
      r = Math.floor((y - d) / CELL);
    }
  }

  // allow selecting the incoming preview cell too - it's only partly
  // scrolled into view and not yet committed to the grid, but the
  // player can still start/extend an interaction on it
  const preview = isPreviewCell(r, c);
  if(!preview && (r < 0 || r >= ROWS || c < 0 || c >= COLS)) return null;

  const color = cellColor(r, c);
  // Either obstacle state is treated like null here rather than in
  // pointerDown/pointerMove separately: since both read the cell through
  // getCell, this one check is what stops a drag from ever starting,
  // extending through, or targeting a swap onto an obstacle.
  if(color === null || isObstacle(color)) return null;
  return { r, c, color, preview };
}

// Where the press began, until it wanders too far to be a tap. A finger
// always drifts a little, and one near a brick's edge can cross into the
// next cell without meaning to, so a tap is judged by distance, not by cell.
let tapFrom = null;
function tapSlop(){
  return CELL * 0.4 * canvas.getBoundingClientRect().width / canvas.width;
}

// the colour a dragged chain is collecting: its first ordinary brick's, or
// SPECIAL while it holds nothing but special bricks
function chainColor(){
  const p = path.find(p => p.color !== SPECIAL);
  return p ? p.color : SPECIAL;
}

function samePos(a,b){ return a.r===b.r && a.c===b.c; }
// chains step to any of the eight neighbours; swaps only side by side
function isAdjacent(a,b){ return Math.max(Math.abs(a.r-b.r), Math.abs(a.c-b.c)) === 1; }
function isSideBySide(a,b){ return Math.abs(a.r-b.r) + Math.abs(a.c-b.c) === 1; }

// Is this point in the middle of its cell rather than near an edge? A chain
// only grows once the finger reaches a brick's middle, so a drag that cuts
// across a corner - which every diagonal step does - does not pick up the
// side neighbours it brushes on the way. Checked by asking getCell about
// four points around this one, which keeps it right under every scroll
// direction and the residual blend without redoing that maths here.
function inCellMiddle(clientX, clientY, cell, edge = 0.18){
  const d = CELL * edge * canvas.getBoundingClientRect().width / canvas.width;
  for(const [dx, dy] of [[-d,-d],[d,-d],[-d,d],[d,d]]){
    const other = getCell(clientX + dx, clientY + dy);
    if(!other || !samePos(other, cell)) return false;
  }
  return true;
}

// a cell's centre in client pixels, for comparing with the finger
function cellClientCenter(r, c){
  const rect = canvas.getBoundingClientRect();
  const p = cellCenter(r, c);
  return { x: rect.left + p.x * rect.width / canvas.width,
           y: rect.top + (p.y + MARGIN) * rect.height / canvas.height };
}

function boardBusy(){
  return pendingSwaps.length || cascadeDelays.length || bombPending
    || Object.keys(dropAnim).length || Object.keys(swapAnim).length;
}

// The last pointer position seen in this drag, so a move can walk the
// whole stretch since the previous one - a fast swipe delivers samples a
// brick or more apart, and reading only the end of each would skip bricks.
let lastPoint = null;
let pressPoint = null; // where this press began, for aiming a swap
let prevSample = null;  // the point dragOver looked at just before this one

// A new drag may start while a cascade is pending or bricks are still
// falling into place - the grid already holds where they land, and a
// cascade waits for the drag (tickCountdowns). Only a swap being resolved
// or a lit bomb, both of which rewrite cells under the finger, lock input.
function inputLocked(){
  return pendingSwaps.length || bombPending || Object.keys(swapAnim).length
    || timeUp || performance.now() < introUntil;
}

function pointerDown(clientX, clientY){
  lastInputAt = performance.now();
  hint = null;
  if(!running || inputLocked()) return;
  const cell = getCell(clientX, clientY);
  if(!cell) return;
  dragging = true;
  cell.added = performance.now();
  path = [cell];
  hooks.onHaptic(8);
  play('chainStep');   // the first brick, at the bottom of the climb
  swapTarget = null;
  tapFrom = { x: clientX, y: clientY };
  lastPoint = { x: clientX, y: clientY };
  pressPoint = lastPoint;
}

function pointerMove(clientX, clientY){
  if(!running || !dragging) return;
  if(tapFrom && Math.hypot(clientX - tapFrom.x, clientY - tapFrom.y) > tapSlop()) tapFrom = null;
  const from = lastPoint || { x: clientX, y: clientY };
  lastPoint = { x: clientX, y: clientY };
  const step = CELL / 5 * canvas.getBoundingClientRect().width / canvas.width;
  const steps = Math.max(1, Math.ceil(Math.hypot(clientX - from.x, clientY - from.y) / step));
  for(let i = 1; i <= steps && dragging; i++){
    const t = i / steps, u = (i - 1) / steps;
    prevSample = { x: from.x + (clientX - from.x) * u, y: from.y + (clientY - from.y) * u };
    dragOver(from.x + (clientX - from.x) * t, from.y + (clientY - from.y) * t);
  }
  aimSwap(clientX, clientY);
}

// A swap is aimed by direction, not by where the finger stops (on request,
// 2026-11-04: a quick flick that overshot the neighbour used to swap
// nothing). While the chain is one brick long, once the finger is a third
// of a cell from where it pressed and moving mostly along one axis, the
// side neighbour that way is the swap target - however far past it the
// finger goes. A neighbour of the same colour is a chain step instead, and
// a mostly diagonal drag aims nothing, so a diagonal chain is never read
// as a swap. Pink fits every chain, but a flick onto it is still a swap
// (pointerUp swaps a two-brick path holding one for the same reason).
// Preview cells work too: a swap there just can never complete a match
// through the preview's own position (see performSwap).
function aimSwap(clientX, clientY){
  if(path.length !== 1 || !pressPoint || path[0].gone){ swapTarget = null; return; }
  const unit = CELL * canvas.getBoundingClientRect().width / canvas.width;
  const dx = clientX - pressPoint.x, dy = clientY - pressPoint.y;
  const major = Math.max(Math.abs(dx), Math.abs(dy)), minor = Math.min(Math.abs(dx), Math.abs(dy));
  if(major < unit / 3 || major < minor * 1.43){ swapTarget = null; return; }
  const horizontal = Math.abs(dx) >= Math.abs(dy);
  const r = path[0].r + (horizontal ? 0 : Math.sign(dy));
  const c = path[0].c + (horizontal ? Math.sign(dx) : 0);
  const preview = isPreviewCell(r, c);
  const inGrid = r >= 0 && r < ROWS && c >= 0 && c < COLS;
  const color = inGrid || preview ? cellColor(r, c) : null;
  swapTarget = color !== null && !isObstacle(color) && color !== path[0].color
    ? { r, c, color, preview }
    : null;
}

function dragOver(clientX, clientY){
  const cell = getCell(clientX, clientY);
  if(!cell) return;

  const last = path[path.length-1];
  if(samePos(cell,last)){
    swapTarget = null;
    return;
  }

  // the special brick is a wildcard: it joins any chain, and a chain that
  // starts on it takes its colour from the first ordinary brick added
  const chain = chainColor();
  const fits = cell.color === SPECIAL || chain === SPECIAL || cell.color === chain;

  // back onto any brick already in the chain: cut the chain back to it,
  // but only from that brick's middle, so brushing past one is harmless
  const at = path.findIndex(p => !p.gone && samePos(p, cell));
  if(at >= 0){
    if(inCellMiddle(clientX, clientY, cell) && path.length > at + 1){
      path.length = at + 1;
      play('chainCut');
    }
    return;
  }
  if(!fits || !isAdjacent(cell, last)) return;

  // A side step joins as soon as the finger is anywhere on the brick
  // (looser, on request, 2026-11-04). A diagonal step needs the finger past
  // the brick's outer edge, and if either brick the diagonal cuts between
  // also fits, the chain goes through it: a fast L (two in a row, one below
  // one of them) delivers samples that jump the corner, and that must still
  // collect all three - so a corner-cutting drag never skips a matching
  // side brick.
  if(!isSideBySide(cell, last)){
    if(!inCellMiddle(clientX, clientY, cell, 0.1)) return;
    // the colour the chain will have once this brick joins; a pink-only
    // chain takes the destination's, so a corner cannot sneak in a third
    // colour (found by Codex review)
    const want = chain === SPECIAL ? cell.color : chain;
    const via = [{ r: last.r, c: cell.c }, { r: cell.r, c: last.c }]
      .map(p => ({ ...p, color: cellColor(p.r, p.c) }))
      .filter(p => p.color !== null && !isObstacle(p.color)
        && (p.color === SPECIAL || want === SPECIAL || p.color === want)
        && !path.some(q => !q.gone && samePos(q, p)));
    if(via.length){
      // through whichever the finger came closer to
      const from = prevSample || { x: clientX, y: clientY };
      const dist = p => { const m = cellClientCenter(p.r, p.c); return Math.hypot(m.x - from.x, m.y - from.y); };
      via.sort((a, b) => dist(a) - dist(b));
      addToChain({ ...via[0], preview: isPreviewCell(via[0].r, via[0].c) });
    }
  }
  addToChain(cell);
}

function addToChain(cell){
  cell.added = performance.now();
  swapTarget = null;
  path.push(cell);
  hooks.onHaptic(8);
  play('chainStep', Math.min(path.length - 1, 12));
}

// every pink brick collected goes through here, so the run can count them
function collectedSpecial(at){
  runStats.pink++;
  play('pinkCollect');
  hooks.onSpecialBrick(at);
}

function collectSpecialAt(r, c){
  if(cellColor(r, c) !== SPECIAL) return false;
  // Tapping a special brick collects it. It scores nothing and spares
  // neighbouring obstacles, but it clears like any brick: the column falls,
  // the timer refills and whatever that lines up cascades.
  comboGroupCount = 0;
  spawnClearEffect(r, c, SPECIAL, 2);
  collectedSpecial(cellClientCenter(r, c));
  clearCell(r, c);
  applyGravity();
  refillTimer();
  runCascade();
  return true;
}

const PINK_TIP = pinkTip.innerHTML;
function stopPinkIntro(){
  pinkIntro = null;
  pinkOverlay.hidden = true;
  pinkOverlay.classList.remove('black');
  pinkTip.innerHTML = PINK_TIP;
  pinkOverlay.setAttribute('aria-label', 'Tap the pink brick');
}

function positionPinkIntro(){
  if(!pinkIntro) return;
  const rect = canvas.getBoundingClientRect();
  const stage = document.querySelector('.stage');
  const sr = stage.getBoundingClientRect();
  const k = sr.width / stage.offsetWidth;
  const p = cellCenter(pinkIntro.r, pinkIntro.c);
  p.y += MARGIN; // draw() translates the board inside its taller canvas
  const x = (rect.left-sr.left+p.x*rect.width/canvas.width)/k;
  const y = (rect.top-sr.top+p.y*rect.height/canvas.height)/k;
  const radius = CELL*rect.width/canvas.width/k*.64;
  pinkSpot.style.cssText = `left:${x}px;top:${y}px;width:${radius*2}px;height:${radius*2}px`;
  // fingertip just inside the spotlight's lower-right edge, so the glove
  // points at the brick without covering it
  pinkHand.style.left = (x + radius*0.62)+'px';
  pinkHand.style.top = (y + radius*0.62)+'px';
  const still = reduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  pinkHand.style.animation = still ? 'none' : '';
  pinkTip.style.top = Math.max(110, y-radius-110)+'px';
  pinkIntro.hit = {x:rect.left+p.x*rect.width/canvas.width,
    y:rect.top+p.y*rect.height/canvas.height, radius:radius*k};
}

function tapPinkIntro(e){
  e.preventDefault();
  e.stopPropagation();
  if(!pinkIntro || paused || !running) return;
  if(pinkIntro.black){
    stopPinkIntro();
    localStorage_safe_set_flag('cabObstacleTipDone', true);
    if(timerFrozen) startFreezeSound();
    lastTickTime = performance.now();
    return;
  }
  positionPinkIntro();
  const {x,y,radius} = pinkIntro.hit;
  if(Math.hypot(e.clientX-x,e.clientY-y) > radius) return;
  const {r,c} = pinkIntro;
  stopPinkIntro();
  if(timerFrozen) startFreezeSound();
  if(collectSpecialAt(r,c)){
    localStorage_safe_set_flag('cabPinkIntroDone', true);
    hooks.onHaptic(22);
  }
  lastTickTime = performance.now();
}
pinkOverlay.addEventListener('pointerdown', tapPinkIntro);

// Called from the main-grid draw, after its fall/swap offsets are applied.
function drawSpecialArrival(r,c,x,y){
  const a = [...specialArrivals].find(a => a.r === r && a.c === c);
  if(!a) return false;
  const age = (performance.now()-a.placedAt)/1000;
  if(age >= 2 && pinkIntro !== a){ specialArrivals.delete(a); return false; }
  const still = reduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const t = Math.min(1,age/.42);
  const scale = still ? 1 : 1 + 2.70158*Math.pow(t-1,3)+1.70158*Math.pow(t-1,2);
  ctx.save();
  ctx.strokeStyle = '#ff9cde';
  ctx.shadowColor = '#ff45bf'; ctx.shadowBlur = 24;
  ctx.globalAlpha = pinkIntro === a ? .95 : Math.max(0,1-age/2);
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(x,y,CELL*(still ? .53 : .53+.10*(.5+.5*Math.sin(age*10))),0,Math.PI*2);
  ctx.stroke(); ctx.restore();
  drawGem(x,y,CELL*Math.max(0,scale),SPECIAL_GEM);
  return true;
}

function pointerUp(){
  if(!running) return;
  dragging = false;
  lastPoint = null;
  pressPoint = null;
  // path[0] follows the brick if the board shifted during the press
  const tapped = tapFrom && path.length > 0 && !path[0].gone && cellColor(path[0].r, path[0].c) === SPECIAL;
  tapFrom = null;
  if(tapped){
    collectSpecialAt(path[0].r, path[0].c);
  } else if(path.length >= 3){
    const len = path.length;
    // no sound on release: the glass tinks and the shimmer were dropped on
    // request, 2026-11-08 - the climbing drag notes are the chain's sound
    runStats.longest = Math.max(runStats.longest, len);
    hooks.onHaptic(len >= 6 ? 30 : 14);
    lastInputAt = performance.now();
    const gained = len * 10 + Math.max(0, len-3) * 8;
    addScore(gained);
    comboGroupCount = 1; // a dragged chain is always a single connected group
    const lastP = path[len - 1];
    floatScore(gained * 10, lastP.gone ? cellCenter(path[0].r, path[0].c) : cellCenter(lastP.r, lastP.c), chainColor(), len, 1);
    kick(0.28 + Math.max(0, len - 3) * 0.08);
    // bricks burst in order, quicker per brick on long chains
    const step = Math.min(0.035, 0.18 / len);
    path.forEach((p, i) => { if(!p.gone) spawnPop(p.r, p.c, cellColor(p.r, p.c), i * step); });
    for(const p of path){
      // a brick that already left the board counts and scores, and a
      // pink one is still collected, but there is nothing left to clear
      if(p.gone){
        if(p.color === SPECIAL && !p.stillInPlay) collectedSpecial();
        continue;
      }
      const color = cellColor(p.r, p.c);
      if(color === SPECIAL){
        spawnClearEffect(p.r, p.c, SPECIAL, 2);
        collectedSpecial(cellClientCenter(p.r, p.c));
      } else {
        spawnClearEffect(p.r, p.c, color, 1);
      }
      clearCell(p.r, p.c);
    }
    damageAdjacentObstacles(path.filter(p => !p.gone));
    applyGravity();
    refillTimer();
    runCascade();
  } else if(path.length === 2 && !path[0].gone && !path[1].gone && isSideBySide(path[0], path[1])
            && (path[0].color === SPECIAL || path[1].color === SPECIAL)){
    // The special brick fits any chain, so dragging it onto a neighbour
    // (or a neighbour onto it) reads as a two-brick chain rather than a
    // swap attempt. Two bricks clear nothing, so let go there was a swap.
    // Diagonal pairs are chain-only: swaps stay side by side.
    performSwap(path[0], path[1]);
  } else if(swapTarget && !path[0].gone){
    performSwap(path[0], swapTarget);
  } else if(path.length > 0){
    play('chainShort');
  }
  path = [];
  swapTarget = null;
}

canvas.addEventListener('mousedown', e => pointerDown(e.clientX, e.clientY));
window.addEventListener('mousemove', e => pointerMove(e.clientX, e.clientY));
window.addEventListener('mouseup', pointerUp);

canvas.addEventListener('touchstart', e => {
  e.preventDefault();
  const t = e.touches[0];
  pointerDown(t.clientX, t.clientY);
}, { passive:false });

canvas.addEventListener('touchmove', e => {
  e.preventDefault();
  const t = e.touches[0];
  pointerMove(t.clientX, t.clientY);
}, { passive:false });

canvas.addEventListener('touchend', e => {
  e.preventDefault();
  pointerUp();
}, { passive:false });

document.querySelectorAll('.diff-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    initGame(btn.dataset.difficulty);
  });
});

// Settings is a tab now rather than a modal over the game, so its controls
// are wired in js/settings.js. Reduce motion stays a game concern - it is
// read by the particle code - and crosses through Game.reduceMotion.

// Reset is handled further down by armed(), which confirms in-page. The
// original confirm() handler is gone rather than disabled: both listeners
// fired on the same button, so the player got a native browser dialog on
// top of the arm-and-tap-again flow.

function goHome(){
  popupGeneration++;
  resumePending = false;
  document.getElementById('resumeCountin').hidden = true;
  stopTutorial();
  stopPinkIntro();
  cancelAnimationFrame(animationFrame);
  clearInterval(scoreCountTimer);
  pauseModal.hidden = true;
  closeContinueOffer();
  paused = false;
  gameScreen.inert = false;
  clearTimeout(newBestTimeout);
  newBestBanner.hidden = true;
  running = false;
  speedTimer = 0;
  endFreeze();
  resetBomb();
  resultScreen.classList.remove('show');
  clearResultTimers();
  gameScreen.classList.remove('show');
  homeScreen.classList.add('show');
  difficultyPanel.classList.remove('expanded');
  confettiContainer.innerHTML = '';
  hooks.onHome();
}

// On the way out of the results a rare between-runs ad may play first
// (js/ads.js decides; usually it resolves at once and nothing shows).
let leavingResults = false;
function afterBetween(fn){
  if(leavingResults) return;
  leavingResults = true;
  const go = () => { leavingResults = false; fn(); };
  if(window.Ads && Ads.between) Promise.resolve(Ads.between()).catch(() => false).then(go); else go();
}
document.getElementById('homeBtn').addEventListener('click', () => afterBetween(goHome));
// the weekly bar, once its reward waits: out to Events, where it is claimed
document.getElementById('resWeekBar').addEventListener('click', () => afterBetween(() => {
  goHome();
  if(window.Nav) Nav.go('eventsScreen');
  if(window.Events && Events.showWeekly) Events.showWeekly();
}));
// Leaving a dash early ends it like the clock running out - the score so
// far stands and the results show - since a dash is one attempt a day and
// walking away must not hand back a fresh one.
const pauseModal = document.getElementById('pauseModal');
const resumeBtn = document.getElementById('resumeBtn');
const quitBtn = document.getElementById('quitBtn');
const exitBtn = document.getElementById('exitBtn');
const continueModal = document.getElementById('continueModal');
const refillTimerBtn = document.getElementById('refillTimerBtn');
const declineContinueBtn = document.getElementById('declineContinueBtn');
const continueAdBtn = document.getElementById('continueAdBtn');
const newBestBanner = document.getElementById('newBestBanner');

function stillPopups(){
  return reduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function openKit(modal){
  modal.classList.remove('closing');
  modal.classList.add('kit');
  modal.classList.toggle('still', stillPopups());
  modal.hidden = false;
}

function closeKit(modal, after){
  if(modal.classList.contains('closing')) return;
  const generation = popupGeneration;
  const finish = () => {
    if(generation !== popupGeneration) return;
    modal.hidden = true;
    modal.classList.remove('closing');
    after();
  };
  if(stillPopups() || modal.hidden) finish();
  else { modal.classList.add('closing'); setTimeout(finish, 180); }
}

// Immediate cleanup for initGame/endGame/goHome; choices animate first.
function closeContinueOffer(){
  continueModal.hidden = true;
  continueModal.classList.remove('closing');
  adPending = false;
}

function declineContinue(){
  if(continueModal.hidden || adPending) return;
  closeKit(continueModal, endGame);
}

function openContinueOffer(){
  if(!running || paused) return;
  pauseRun(false);
  document.getElementById('continueScore').textContent = fmt(score);
  document.getElementById('continueCost').textContent = fmt(continueCost);
  refillTimerBtn.disabled = coins < continueCost;
  const difference = best - score;
  document.getElementById('continueBest').textContent = score > best
    ? 'New best so far!' : best > 0 && difference > 0 && difference <= best * .1
      ? fmt(difference) + ' from your best' : '';
  document.getElementById('continueShort').hidden = !refillTimerBtn.disabled;
  document.getElementById('continueShort').textContent = 'You have ' + fmt(coins) + ' coins. Runs and daily rewards earn more.';
  document.getElementById('continueAfter').hidden = refillTimerBtn.disabled;
  document.getElementById('continueAfter').textContent = 'The next continue this run costs ' + fmt(continueCost * 2) + '.';
  continueAdBtn.hidden = adContinues >= AD_CONTINUES_MAX || !window.Ads?.isReady('continue');
  continueAdBtn.disabled = false;
  declineContinueBtn.disabled = false;
  continueModal.querySelector('.cpanel').classList.toggle('still', stillPopups());
  openKit(continueModal);
  (refillTimerBtn.disabled ? declineContinueBtn : refillTimerBtn).focus();
}

function finishContinue(){
  timeUp = null;
  timerContainer.classList.remove('up');
  timeLeft = timerDuration;
  updateTimerBar();
  closeKit(continueModal, () => {
    closeContinueOffer();
    resumeGame();
  });
}

refillTimerBtn.addEventListener('click', () => {
  if(continueModal.hidden || continueModal.classList.contains('closing') || adPending || coins < continueCost) return;
  window.Game.coins = coins - continueCost;
  continueCost *= 2;
  finishContinue();
  if(window.UI) window.UI.changed();
});
continueAdBtn.addEventListener('click', async () => {
  if(continueModal.hidden || continueModal.classList.contains('closing') || adPending || adContinues >= AD_CONTINUES_MAX || !window.Ads?.isReady('continue')) return;
  const generation = popupGeneration;
  adPending = true;
  continueAdBtn.disabled = true;
  refillTimerBtn.disabled = true;
  declineContinueBtn.disabled = true;
  let rewarded = false;
  try { rewarded = await window.Ads.show('continue'); } catch(e) {}
  // the buttons always come back, whatever happened while the ad was up
  adPending = false;
  declineContinueBtn.disabled = false;
  continueAdBtn.disabled = false;
  continueAdBtn.hidden = !rewarded && !window.Ads?.isReady('continue');
  refillTimerBtn.disabled = coins < continueCost;
  if(generation !== popupGeneration || continueModal.hidden) return;
  if(rewarded){ adContinues++; finishContinue(); }
});
declineContinueBtn.addEventListener('click', declineContinue);

function syncPauseToggles(){
  if(!window.UI) return;
  for(const [id, enabled] of [['pauseSound', UI.soundOn], ['pauseHaptics', UI.hapticsOn]]){
    const button = document.getElementById(id);
    button.classList.toggle('on', enabled);
    button.setAttribute('aria-checked', String(enabled));
  }
  document.getElementById('pauseHaptics').hidden = !UI.canVibrate;
}
for(const [id, key] of [['pauseSound', 'soundOn'], ['pauseHaptics', 'hapticsOn']]){
  document.getElementById(id).addEventListener('click', () => {
    if(!window.UI) return;
    UI[key] = !UI[key];
    UI.changed();
    syncPauseToggles();
  });
}

function pauseRun(showPopup = true){
  // the grey-out is 1.6s and ends in a popup of its own
  if(timeUp && !timeUp.done && showPopup) return;
  paused = true;
  running = false;
  stopFreezeSound();
  dragging = false;
  path = [];
  swapTarget = null;
  gameScreen.inert = true;
  if(showPopup){
    document.getElementById('pauseScore').textContent = fmt(score);
    document.getElementById('pauseBest').textContent = fmt(best);
    document.getElementById('pauseChain').textContent = fmt(runStats.longest);
    syncPauseToggles();
    openKit(pauseModal);
    resumeBtn.focus();
  }
}

function resumeGame(){
  if(!paused || !continueModal.hidden || resumePending || pauseModal.classList.contains('closing')) return;
  const generation = popupGeneration;
  resumePending = true;
  const box = document.getElementById('resumeCountin');
  const finish = () => {
    if(generation !== popupGeneration || !paused) return;
    box.hidden = true;
    resumePending = false;
    // Backgrounding during the count-in must leave a paused board.
    if(document.hidden){ pauseRun(); return; }
    paused = false;
    running = true;
    lastInputAt = performance.now();   // the hint waits 5s from here, not from before the pause
    if(timerFrozen && !pinkIntro) startFreezeSound();
    lastTickTime = performance.now();
    gameScreen.inert = false;
    exitBtn.focus();
  };
  closeKit(pauseModal, () => {
    if(stillPopups()){ finish(); return; }
    let step = 0;
    box.hidden = false;
    const tick = () => {
      if(generation !== popupGeneration) return;
      if(!paused){ box.hidden = true; return; }
      if(step < 3) play('count');
      box.innerHTML = '<span>' + ['3', '2', '1', 'GO!'][step++] + '</span>';
      setTimeout(step < 4 ? tick : finish, 600);
    };
    tick();
  });
}

function autoPause(){
  if(resumePending){
    popupGeneration++;
    resumePending = false;
    document.getElementById('resumeCountin').hidden = true;
    pauseRun();
    return;
  }
  if(running && !paused && continueModal.hidden) pauseRun();
}
document.addEventListener('visibilitychange', () => { if(document.hidden) autoPause(); });
window.addEventListener('pagehide', autoPause);
exitBtn.addEventListener('click', () => {
  if(paused) return;
  if(!running){ goHome(); return; }
  pauseRun();
});
resumeBtn.addEventListener('click', resumeGame);
quitBtn.addEventListener('click', () => {
  if(!paused || resumePending) return;
  closeKit(pauseModal, endGame);
});
pauseModal.addEventListener('click', e => {
  if(e.target === pauseModal) resumeGame();
});
document.addEventListener('keydown', e => {
  if(!paused) return;
  const offer = !continueModal.hidden;
  const modal = offer ? continueModal : pauseModal;
  if(modal.hidden || modal.classList.contains('closing')) return;
  if(e.key === 'Escape'){ e.preventDefault(); if(!offer) resumeGame(); }
  if(e.key === 'Tab'){
    e.preventDefault();
    const buttons = [...modal.querySelectorAll('button')].filter(b => !b.disabled && !b.hidden);
    const index = buttons.indexOf(document.activeElement);
    buttons[(index + (e.shiftKey ? buttons.length - 1 : 1)) % buttons.length]?.focus();
  }
});
document.getElementById('playAgainBtn').addEventListener('click', () => afterBetween(() => initGame(currentDifficulty)));

// initial static preview board, shown behind the game screen once a mode starts
grid = [];
for(let r=0;r<ROWS;r++) grid.push(makeRow());
nextLine = makeRow();
nextLine2 = makeRow();
nextLineDiagRow = makeDiagLine(COLS);
nextLineDiagRow2 = makeDiagLine(COLS);
nextLineDiagCol = makeDiagLine(ROWS);
makeMarginRows();
scrollOffset = 0;
scrollDirection = 'up';
directionChanging = false;
flashOn = false;
residualDir = null;
residualAmount = 0;
path = [];
dropAnim = {};
swapAnim = {};
pendingSwaps = [];
swapTarget = null;
boardGeneration = 0;
comboGroupCount = 0;
particles = [];
draw();

/*
 * The seam between the game and the shell around it (js/shell.js).
 *
 * The shell needs to read and write the very numbers the game plays
 * with - coins, charges, best score - so they cross as accessors, not as
 * copies. A copy would drift the first time a run awarded a coin, and the
 * shop would be spending money the game did not have.
 *
 * Each setter also persists and updates the in-game badge, so a caller
 * cannot half-apply a change.
 */
window.Game = {
  hooks,
  findChain,
  cellAt: (r, c) => cellClientCenter(r, c), // screen point of a cell, for tools
  openContinueOffer,
  // starts a run in 'scroll', 'classic' or 'dash' - for screens outside
  // Home, like the Daily Dash card on Events
  play: (mode) => initGame('normal', mode),

  get coins(){ return coins; },
  set coins(v){
    coins = Math.max(0, v);
    localStorage_safe_set(coins, 'cascadeConnectCoins');
    coinBadgeAmount.textContent = fmtCoins(coins);
  },

  // The best of the mode last played. Setting it sets every mode's best,
  // since the only callers are the two reset buttons in Settings.
  get best(){ return best; },
  playSound: (k) => play(k),
  setAdPlaying,
  fmtCoins,
  set best(v){
    best = Math.max(0, v);
    for(const mode in BEST_KEYS){
      bests[mode] = best;
      localStorage_safe_set(best, BEST_KEYS[mode]);
    }
    bestVal.textContent = fmt(best);
  },

  get freezeCharges(){ return freezeCharges; },
  set freezeCharges(v){
    freezeCharges = Math.max(0, v);
    localStorage_safe_set(freezeCharges, 'cascadeConnectFreezeCharges');
    updateFreezeBadge();
  },

  // Owned by the game because the particle code reads it every frame; the
  // settings tab only flips it.
  get reduceMotion(){ return reduceMotion; },
  set reduceMotion(v){
    reduceMotion = !!v;
    localStorage_safe_set_flag('cascadeReduceMotion', reduceMotion);
  },

  get bombCharges(){ return bombCharges; },
  set bombCharges(v){
    bombCharges = Math.max(0, v);
    localStorage_safe_set(bombCharges, 'cascadeConnectBombCharges');
    updateBombBadge();
  },
};
