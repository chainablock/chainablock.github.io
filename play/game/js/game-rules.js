/*
 * game-rules.js - special (pink) bricks, direction changes, edge slots, cascades, the tutorial, swaps.
 *
 * Part 7 of 8 of the game engine (see ARCHITECTURE.md). The parts are plain
 * scripts sharing one global scope, loaded in order by index.html: a function
 * may call one from a later part, but code that runs at load time may only use
 * what earlier parts defined. Other screens use only window.Game (game-input.js).
 */

// Every crossed step guarantees one brick, including multi-step scores.
// A brick is only owed here, not placed: addScore
// runs before the cells that earned it are cleared, so a brick dropped in
// now could land on one of them and vanish.
function checkSpecialThresholds(){
  while(score >= nextSpecialScore){
    if(hooks.wantsSpecialBricks()) specialsOwed++;
    nextSpecialScore += SPECIAL_SCORE_STEP;
  }
}

// Turns one ordinary brick pink for each owed special, with a sparkle so it
// is noticed. Waits out a drag, whose path holds the colours it read. On a
// scrolling board it avoids the two lines nearest the exit edge, so it never
// appears just to slide straight off.
function placeOwedSpecials(){
  if(!specialsOwed || tutorial || pinkIntro || dragging || boardBusy()) return;
  const candidates = [];
  for(let r=0;r<ROWS;r++){
    for(let c=0;c<COLS;c++){
      if(typeof grid[r][c] !== 'number') continue; // empty, obstacle or already special
      if(gameMode === 'scroll'){
        const once = translateAfterShift(r, c, scrollDirection);
        if(!once || !translateAfterShift(once.r, once.c, scrollDirection)) continue;
      }
      candidates.push({ r, c });
    }
  }
  while(specialsOwed && candidates.length){
    const { r, c } = candidates.splice(Math.floor(Math.random() * candidates.length), 1)[0];
    grid[r][c] = SPECIAL;
    const arrival = {r, c, placedAt: performance.now()};
    specialArrivals.add(arrival);
    spawnClearEffect(r, c, SPECIAL, 1.6);
    play('pinkAppear');
    specialsOwed--;
    if(!localStorage_safe_get_flag('cabPinkIntroDone')){
      pinkIntro = arrival;
      stopFreezeSound(); // the freeze's clock holds here, and the track is finite
      pinkOverlay.hidden = false;
      hooks.onHaptic(22);
      positionPinkIntro();
      break;
    }
  }
}

// The first black brick a player ever sees pauses the run with the pink
// brick's spotlight and says how to deal with it: it can't be dragged, and
// clearing beside it twice breaks it. Any tap carries on. Shares pinkIntro,
// so everything that holds the board for the pink brick holds it here too.
function showObstacleTip(){
  if(tutorial || pinkIntro || dragging || boardBusy()) return;
  if(localStorage_safe_get_flag('cabObstacleTipDone')) return;
  for(let r=0;r<ROWS;r++) for(let c=0;c<COLS;c++){
    if(!isObstacle(grid[r][c])) continue;
    pinkIntro = { r, c, black: true };
    stopFreezeSound();
    pinkOverlay.classList.add('black');
    pinkTip.innerHTML = 'Black blocks can\'t be dragged!<small>Clear chains right next to one twice to break it.</small><em>Tap to keep playing</em>';
    pinkOverlay.setAttribute('aria-label', 'Black blocks');
    pinkOverlay.hidden = false;
    hooks.onHaptic(22);
    positionPinkIntro();
    return;
  }
}

// score milestones (Hard mode only, currently) that immediately snap the
// conveyor to a faster speed and raise the ramp's ceiling to match, so
// the normal time-based ramp doesn't clamp it back down afterward
function checkScoreSpeedThresholds(){
  while(
    nextScoreSpeedIndex < scoreSpeedThresholds.length &&
    score >= scoreSpeedThresholds[nextScoreSpeedIndex].score
  ){
    const target = scoreSpeedThresholds[nextScoreSpeedIndex];
    const targetSpeed = CELL / target.secPerCell;
    const targetMult = targetSpeed / baseScrollSpeed;
    scrollSpeed = Math.max(scrollSpeed, targetSpeed);
    scrollSpeedCapMult = Math.max(scrollSpeedCapMult, targetMult);
    nextScoreSpeedIndex++;
  }
}

// every DIRECTION_CHANGE_SCORE_INTERVAL points, trigger a random new
// scroll direction (never repeating whatever's already active or queued).
// One score jump changes direction once, however many lines it crosses: a
// bomb can add well over one interval at once, and firing a change per
// line crossed sent the board round two or three times in a row.
function checkDirectionThresholds(){
  if(stillBoard()) return; // a still board has no direction to change
  if(score >= nextDirectionScore){
    const currentlyHeading = directionChanging ? pendingDirection : scrollDirection;
    // Diagonal directions used to be Hard-only, gated on currentDifficulty.
    // There is no difficulty picker now (initGame is always called with
    // 'normal'), which made that branch dead code - the diagonal shifting,
    // rendering and hit-testing below are all fully built, but a run could
    // never actually reach them. Scrolling draws from the full pool.
    const pool = ORTHOGONAL_DIRECTIONS.concat(DIAGONAL_DIRECTIONS);
    const options = pool.filter(d => d !== currentlyHeading);
    const dir = options[Math.floor(Math.random() * options.length)];
    startDirectionChange(dir);
    // skip every line this jump crossed, so the next change is the first
    // multiple of the interval beyond the current score
    nextDirectionScore += DIRECTION_CHANGE_SCORE_INTERVAL *
      (Math.floor((score - nextDirectionScore) / DIRECTION_CHANGE_SCORE_INTERVAL) + 1);
  }
}

// begins the warning flash for a new direction; if one is already
// flashing, the new one waits its turn
function startDirectionChange(dir){
  if(dir === scrollDirection && !directionChanging) return; // already going that way
  if(directionChanging){
    directionQueue.push(dir);
    return;
  }
  directionChanging = true;
  pendingDirection = dir;
  flashOn = false;
  flashTimer = 0;
  flashCyclesDone = 0;
}

// the visual warning blink. The instant it finishes (not waiting for a
// clean row/column boundary), the switch happens right here: whatever
// fractional progress existed on the old axis is handed off to a
// decaying residual (see tickScroll) so the board drifts diagonally
// into the new direction instead of freezing or snapping.
function tickDirectionFlash(dt){
  if(!directionChanging) return;
  flashTimer += dt;
  if(flashTimer >= FLASH_PHASE_SECONDS){
    flashTimer -= FLASH_PHASE_SECONDS;
    flashOn = !flashOn;
    boardWrapEl.classList.toggle('flash-warn', flashOn);
    if(!flashOn){
      flashCyclesDone++;
      if(flashCyclesDone >= FLASH_CYCLES_REQUIRED){
        applyDirectionSwitch();
      }
    }
  }
}

// The switch must not change a single gem that is on screen. Two things
// used to: each direction keeps its own gems just outside the grid (preview
// and queued lines, the sideways margin rows, the diagonal arms), so the
// gems sliding in past the old entry edge - by then most of a row inside
// the board - were swapped for whatever the new direction had in that
// spot; and the new direction's entry line could be drawn straight over
// the gems leaving by the old exit edge.
function applyDirectionSwitch(){
  if(pendingSwaps.length) return; // preview coordinates belong to the old direction
  const oldDir = scrollDirection;
  const thr = scrollThreshold(oldDir);

  // Past halfway, finish the old step for real, so the line that has mostly
  // slid in becomes board rather than drifting back out. The offset goes
  // negative - the board is still drawn exactly where it was - and the
  // residual below carries it the rest of the way forward. Either way the
  // board never moves more than half a cell during the blend.
  if(scrollOffset > thr / 2){
    scrollOffset -= thr;
    stepBoard();
  }

  // Everything the old direction draws outside the grid, by virtual cell.
  const oldEdges = new Map();
  forEachOutsideSlot((vr, vc) => {
    const g = outsideGemAt(vr, vc);
    if(g !== undefined && g !== null) oldEdges.set(vr + ',' + vc, g);
  });

  residualDir = oldDir;
  residualStart = scrollOffset;
  residualAmount = scrollOffset;
  residualElapsed = 0;

  scrollDirection = pendingDirection;
  scrollOffset = 0;
  // The frame is unchanged at this instant (new offset 0, old offset now
  // carried as residual), so virtual cell (vr, vc) is at the same spot on
  // screen under both directions - hand every gem over at its own cell.
  handOverEdges(oldEdges);
  directionChanging = false;
  pendingDirection = null;
  flashOn = false;
  boardWrapEl.classList.remove('flash-warn');

  // the axis just changed underneath any in-progress drag. Grid bricks
  // keep their coordinates, but a preview-cell coordinate only meant
  // something under the old direction, so a chained preview brick is kept
  // as gone - it still counts and scores, like one that left the board -
  // rather than the whole chain being dropped (which it used to be).
  // It can survive the switch in the new preview line, so it is marked
  // stillInPlay: a pink one is not credited on release, or it could be
  // collected twice (found by Codex review, 2026-11-04).
  path = path.map(p => p.preview ? { ...p, preview: false, gone: true, stillInPlay: true } : p);
  swapTarget = null;

  if(directionQueue.length){
    startDirectionChange(directionQueue.shift());
  }
}

// Every virtual cell close enough to the grid to be drawn, minus the grid.
function forEachOutsideSlot(fn){
  for(let vr = -3; vr < ROWS + 3; vr++){
    for(let vc = -3; vc < COLS + 3; vc++){
      if(vr >= 0 && vr < ROWS && vc >= 0 && vc < COLS) continue;
      fn(vr, vc);
    }
  }
}

// What the current direction draws at a virtual cell outside the grid -
// the same cells draw() walks, as one lookup. undefined: nothing there.
function outsideGemAt(vr, vc){
  const d = scrollDirection;
  if(d === 'up' || d === 'down'){
    if(vc < 0 || vc >= COLS) return undefined;
    if(vr === (d === 'up' ? ROWS : -1)) return nextLine[vc];
    if(vr === (d === 'up' ? ROWS + 1 : -2)) return nextLine2[vc];
    return undefined;
  }
  if(d === 'left' || d === 'right'){
    const entryVC = d === 'left' ? COLS : -1;
    if(vc === entryVC && vr >= 0 && vr < ROWS) return nextLine[vr];
    if(vr === -1 || vr === ROWS){
      if(vc >= 0 && vc < COLS) return (vr === -1 ? marginTop : marginBottom)[vc];
      if(vc === entryVC) return vr === -1 ? nextMarginTop : nextMarginBottom;
    }
    return undefined;
  }
  return diagVirtualGem(vr, vc, diagInfo(d));
}

// The write side of outsideGemAt. false if this direction draws nothing at
// that cell, so there is nowhere to put a gem.
function setOutsideGem(vr, vc, v){
  const d = scrollDirection;
  if(d === 'up' || d === 'down'){
    if(vc < 0 || vc >= COLS) return false;
    if(vr === (d === 'up' ? ROWS : -1)){ nextLine[vc] = v; return true; }
    if(vr === (d === 'up' ? ROWS + 1 : -2)){ nextLine2[vc] = v; return true; }
    return false;
  }
  if(d === 'left' || d === 'right'){
    const entryVC = d === 'left' ? COLS : -1;
    if(vc === entryVC && vr >= 0 && vr < ROWS){ nextLine[vr] = v; return true; }
    if(vr === -1 || vr === ROWS){
      if(vc >= 0 && vc < COLS){ (vr === -1 ? marginTop : marginBottom)[vc] = v; return true; }
      if(vc === entryVC){
        if(vr === -1) nextMarginTop = v; else nextMarginBottom = v;
        return true;
      }
    }
    return false;
  }
  const s = diagSlot(vr, vc, diagInfo(d));
  return s ? diagLineSet(s.line, s.i, v) : false;
}

// Called mid-switch, with the new direction in place. Each gem that was on
// screen outside the grid - from the old direction's lines, or an exit ghost
// that sits on a cell - either becomes the new direction's gem at that same
// cell, or, where the new direction has nothing there (its exit side), rides
// out as a ghost that moves with the board.
function handOverEdges(oldEdges){
  const rd = residualShift();
  const slotGems = new Map(oldEdges);
  exitGhosts = exitGhosts.filter(g => {
    const p = ghostPos(g);
    const fc = (p.x - rd.x - CELL/2) / CELL;
    const fr = (p.y - rd.y - CELL/2) / CELL;
    const vc = Math.round(fc), vr = Math.round(fr);
    if(Math.abs(fc - vc) > 0.25 || Math.abs(fr - vr) > 0.25) return true; // between cells: leave it be
    if(vr >= 0 && vr < ROWS && vc >= 0 && vc < COLS) return true;
    const key = vr + ',' + vc;
    if(slotGems.has(key)) return true;
    slotGems.set(key, g.gemIdx);
    return false; // re-homed below
  });
  for(const [key, gemIdx] of slotGems){
    const [vr, vc] = key.split(',').map(Number);
    if(setOutsideGem(vr, vc, gemIdx)) continue;
    const x0 = vc * CELL + CELL/2, y0 = vr * CELL + CELL/2;
    if(!onCanvas(x0 + rd.x, y0 + rd.y)) continue;
    exitGhosts.push({ gemIdx, x0, y0, dir: scrollDirection, off: 0, withResidual: true });
  }
}

// partitions a Set of "r,c" match keys into separate connected groups
// (4-directional adjacency) - a single wave can contain more than one
// disconnected match at once (e.g. an unrelated match elsewhere on the
// board), and each should be treated as its own group for sparkle sizing
function splitIntoGroups(matchSet){
  const visited = new Set();
  const groups = [];
  for(const key of matchSet){
    if(visited.has(key)) continue;
    const [startR, startC] = key.split(',').map(Number);
    const group = [];
    const stack = [{ r:startR, c:startC }];
    visited.add(key);
    while(stack.length){
      const cur = stack.pop();
      group.push(cur);
      const neighbors = [
        { r:cur.r-1, c:cur.c }, { r:cur.r+1, c:cur.c },
        { r:cur.r,   c:cur.c-1 }, { r:cur.r, c:cur.c+1 }
      ];
      for(const n of neighbors){
        const nk = n.r+','+n.c;
        if(matchSet.has(nk) && !visited.has(nk)){
          visited.add(nk);
          stack.push(n);
        }
      }
    }
    groups.push(group);
  }
  return groups;
}

// 1 = normal size; each additional simultaneous/cascaded group gets
// progressively bigger sparkle, capped so it doesn't get absurd
function comboSizeMultiplier(groupIndex){
  return Math.min(1 + (groupIndex-1) * 0.6, 2.8);
}

// clears every cell in `matchSet`, splitting it into distinct groups and
// giving each one a bigger sparkle burst than the last (continuing the
// running comboGroupCount across cascade waves, not just within one wave).
// Only ever used for real grid cells (matches never include the preview
// slot), so direct grid access is safe here.
function clearGroupsWithEscalatingSparkle(matchSet){
  const groups = splitIntoGroups(matchSet);
  const cleared = [];
  for(const group of groups){
    comboGroupCount++;
    const mult = comboSizeMultiplier(comboGroupCount);
    for(const { r, c } of group){
      spawnClearEffect(r, c, grid[r][c], mult);
      grid[r][c] = null;
      cleared.push({ r, c });
    }
  }
  // after every group, so an obstacle touching two of them still only
  // takes one step of damage for the wave
  damageAdjacentObstacles(cleared);
}

// scans the entire board for any 3+ runs (used after gravity settles, since
// falling/refilled gems can randomly line up into brand-new matches)
function findAllBoardMatches(){
  const result = new Set();
  for(let r=0;r<ROWS;r++){
    for(let c=0;c<COLS;c++){
      if(colorAt(r,c) === null) continue;
      const horiz = collectRun(r,c,0,1);
      if(horiz.length >= 3) horiz.forEach(p => result.add(p.r+','+p.c));
      const vert = collectRun(r,c,1,0);
      if(vert.length >= 3) vert.forEach(p => result.add(p.r+','+p.c));
    }
  }
  return result;
}

// clears one wave of whole-board matches (if any) and drops the rest.
// returns true if something was cleared, so the caller can keep cascading
function resolveOneWave(){
  const matches = findAllBoardMatches();
  if(matches.size === 0) return false;

  const count = matches.size;
  const gained = count * 10 + Math.max(0, count-3) * 8;
  addScore(gained);
  // the wave number is the group count before this wave's groups add on
  const first = matches.values().next().value.split(',').map(Number);
  floatScore(gained * 10, cellCenter(first[0], first[1]), grid[first[0]][first[1]], count, comboGroupCount + 1);
  kick(0.3 + comboGroupCount * 0.1);
  buzzPattern(14, 2, 70);
  for(const key of matches){ const [r, c] = key.split(',').map(Number); spawnPop(r, c, grid[r][c], 0); }
  clearGroupsWithEscalatingSparkle(matches);
  applyGravity();
  return true;
}

// keeps resolving newly-formed matches wave after wave - the "snowball"
// combo effect - pausing briefly between waves so the drop animation reads.
// No staleness check needed here (unlike swaps): resolveOneWave rescans
// the current board fresh every time it's called, so it's unaffected by
// anything that happened - including a scroll shift - during the wait.
function runCascade(){
  cascadeDelays.push(0.3);
}

// Return a playable three-cell path, or an empty array if none exists.
function findChain(){
  // Any chain of three has a centre and two neighbours. Pink is a wildcard.
  for(let r=0;r<ROWS;r++) for(let c=0;c<COLS;c++){
    const centre = colorAt(r,c);
    if(centre === null || isObstacle(centre)) continue;
    const neighbours = CHAIN_NEIGHBOURS.map(([dr,dc]) => ({r:r+dr, c:c+dc, color:colorAt(r+dr,c+dc)}))
      .filter(p => p.color !== null && !isObstacle(p.color));
    for(let i=0;i<neighbours.length;i++) for(let j=i+1;j<neighbours.length;j++){
      const colours = [centre, neighbours[i].color, neighbours[j].color].filter(v => v !== SPECIAL);
      if(colours.every(v => v === colours[0])) return [neighbours[i], {r,c,color:centre}, neighbours[j]];
    }
  }
  return [];
}

function hasChain(){ return findChain().length === 3; }

let tutorialWaiting = false;   // hand dismissed, but no chain cleared yet
const TUTORIAL_TIPS = {
  dash: 'Drag across 3 or more<br>matching blocks! Score big in 60s!',
  other: 'Drag across 3 or more matching<br>blocks! Clears refill your timer.',
};
function startTutorial(){
  tutorialWaiting = false;
  if(localStorage_safe_get_flag('cabTutorialDone')) return;
  tutorialWaiting = true;
  const tip = ftue.querySelector('.ftue-tip');
  if(tip) tip.innerHTML = TUTORIAL_TIPS[gameMode === 'dash' ? 'dash' : 'other'];
  // boosters ignore taps while the hand is up, so they look it
  gameScreen.classList.add('tutorial-on');
  let cells = findChain();
  if(!cells.length){
    // Only the initial deal changes; the demo never clears or scores cells.
    for(let c=2;c<5;c++) grid[3][c] = 0;
    cells = findChain();
  }
  tutorial = {cells, elapsed:0, count:1, pop:0};
  ftue.hidden = false;
  tickTutorial(0);
  draw();
}

function stopTutorial(){
  tutorial = null;
  gameScreen.classList.remove('tutorial-on');
  ftue.hidden = true;
  ftueHand.style.cssText = '';
}

boardWrapEl.addEventListener('pointerdown', () => {
  if(!tutorial || paused) return;
  stopTutorial();   // saved as done once a chain clears (clearCell)
  lastTickTime = performance.now();
  draw();
}, {capture:true});

function tickTutorial(dt){
  const still = reduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  tutorial.elapsed += dt;
  const t = tutorial.elapsed % 3.6;
  const progress = still ? 0 : Math.max(0, Math.min(2, (t-0.5)/0.65));
  const i = Math.min(1, Math.floor(progress)), f = progress-i;
  const a = cellCenter(tutorial.cells[i].r, tutorial.cells[i].c);
  const b = cellCenter(tutorial.cells[i+1].r, tutorial.cells[i+1].c);
  tutorial.count = still ? 3 : Math.floor(progress)+1;
  tutorial.pop = !still && t >= 1.8 && t < 2.1 ? 1-(t-1.8)/0.3 : 0;
  if(!still && t >= 2.8) tutorial.count = 0;
  // Rect ratios undo the stage scale; the PNG fingertip is at 12%, 12%.
  const rect = canvas.getBoundingClientRect(), overlay = ftue.getBoundingClientRect();
  const x = a.x+(b.x-a.x)*f, y = a.y+(b.y-a.y)*f+MARGIN;
  ftueHand.style.left = ((rect.left-overlay.left+x*rect.width/canvas.width)/overlay.width*100)+'%';
  ftueHand.style.top = ((rect.top-overlay.top+y*rect.height/canvas.height)/overlay.height*100)+'%';
  const lift = still ? 0 : Math.max(0, Math.min(1, (t-2.5)/0.3));
  ftueHand.style.transform = `translate(-12%, -12%) translateY(${-12*lift}px) scale(${1+0.1*lift})`;
  ftueHand.style.opacity = still ? 1 : t < 2.5 ? 1 : 1-lift;
}

// A still board can run out of moves, which a scrolling one never does -
// it gets a fresh line every step. If no chain of three is left, re-deal
// the colours (obstacles stay where they are) until there is one. Swaps
// are not counted, so this may re-deal a board that still had a swap
// left; that is the safe side to be wrong on.
// Only at the start of a run, before anything is shown: the opening board
// always has a chain. There is no mid-run reshuffle any more (removed on
// request, 2026-11-05 - it only looked for drag chains, not swaps, so it
// fired on boards that still had moves).
function ensureMoves(){
  if(!stillBoard() || hasChain()) return;
  do{
    for(let r=0;r<ROWS;r++){
      for(let c=0;c<COLS;c++){
        if(typeof grid[r][c] === 'number') grid[r][c] = randColor(); // obstacles and special bricks stay
      }
    }
  }while(!hasChain());
  // a drag in progress was reading the old colours
  path = [];
  dragging = false;
  swapTarget = null;
}

function performSwap(a, b){
  for(const arrival of specialArrivals){
    if(arrival.r === a.r && arrival.c === a.c) Object.assign(arrival, b);
    else if(arrival.r === b.r && arrival.c === b.c) Object.assign(arrival, a);
  }
  hooks.onHaptic(14);
  play('swap');
  const colorA = cellColor(a.r, a.c);
  const colorB = cellColor(b.r, b.c);

  // commit the swap in the data immediately so the board already
  // reflects it, but reveal it to the player via a slide animation.
  // Either side may be the still-sliding-in preview cell - setCellColor
  // routes to the right place either way.
  setCellColor(a.r, a.c, colorB);
  setCellColor(b.r, b.c, colorA);

  const dur = 0.16;
  swapAnim[a.r+','+a.c] = { dx: b.c-a.c, dy: b.r-a.r, elapsed:0, duration:dur };
  swapAnim[b.r+','+b.c] = { dx: a.c-b.c, dy: a.r-b.r, elapsed:0, duration:dur };

  // Resolution (does it match, clear it or slide it back) happens later,
  // once the slide animation finishes - tracked here instead of a
  // setTimeout so it can survive a board shift landing in the middle of
  // that window (shifts translate a/b's coordinates in tickScroll, and
  // the match is re-checked fresh against wherever they end up, rather
  // than trusting a result computed against now-stale positions).
  pendingSwaps.push({
    a: { r: a.r, c: a.c },
    b: { r: b.r, c: b.c },
    colorA, colorB,
    elapsed: 0,
    duration: dur
  });
}

function tickPendingSwaps(dt){
  for(let i = pendingSwaps.length - 1; i >= 0; i--){
    const s = pendingSwaps[i];
    s.elapsed += dt;
    if(s.elapsed < s.duration) continue;

    pendingSwaps.splice(i, 1);
    if(!running) continue;

    const matches = findMatchesAt([s.a, s.b]);
    if(matches.size >= 3){
      // the gems have finished trading places - now they disappear, same
      // as a regular chain match
      const count = matches.size;
      const gained = count * 10 + Math.max(0, count-3) * 8;
      addScore(gained);
      comboGroupCount = 0; // this swap starts a fresh combo sequence
      cascadeWave = 0;
      play('cascade');
      clearGroupsWithEscalatingSparkle(matches);
      applyGravity();
      refillTimer();
      runCascade();
    } else if(s.colorA === SPECIAL || s.colorB === SPECIAL){
      // A special brick's swap always stands, match or not. It can never
      // match anything itself, so a swap that had to make one would almost
      // always bounce back - and moving it into a chain's path is the
      // whole reason to swap it.
    } else {
      // no match - swap back and animate the return trip
      play('swapBack');
      setCellColor(s.a.r, s.a.c, s.colorA);
      setCellColor(s.b.r, s.b.c, s.colorB);
      const backDur = 0.16;
      swapAnim[s.a.r+','+s.a.c] = { dx: s.b.c-s.a.c, dy: s.b.r-s.a.r, elapsed:0, duration:backDur };
      swapAnim[s.b.r+','+s.b.c] = { dx: s.a.c-s.b.c, dy: s.a.r-s.b.r, elapsed:0, duration:backDur };
    }
  }
}
