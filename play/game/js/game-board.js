/*
 * game-board.js - the grid: colours, obstacles, preview lines, clearing, matching, gravity, initGame, cell geometry.
 *
 * Part 3 of 8 of the game engine (see ARCHITECTURE.md). The parts are plain
 * scripts sharing one global scope, loaded in order by index.html: a function
 * may call one from a later part, but code that runs at load time may only use
 * what earlier parts defined. Other screens use only window.Game (game-input.js).
 */

function randColor(){ return Math.floor(Math.random() * GEMS.length); }

// randColor, but past OBSTACLE_UNLOCK_SCORE it can come in as the
// obstacle instead - unless forbidObstacle says the immediately-preceding
// slot in this same generation pass already is one.
// How many locked bricks are on the board right now. Counting every cell
// on every generated cell is cheap enough that it isn't worth tracking a
// running total that gravity, shifts and cracking would all have to keep
// honest. grid is undefined for the very first makeRow of a run.
function obstacleCount(){
  if(!grid) return 0;
  let n = 0;
  for(let r=0;r<ROWS;r++){
    const row = grid[r];
    // initGame empties grid and refills it a row at a time, and it does
    // that before it zeroes score - so on Play Again after a run that got
    // past the unlock, this runs against a half-built board. Missing rows
    // just don't count yet.
    if(!row) continue;
    for(let c=0;c<COLS;c++) if(isObstacle(row[c])) n++;
  }
  return n;
}

// Comeback help: with the timer under a third, new gems lean toward the
// board's commonest colour and no new locked bricks arrive, so a chain is
// easier to find. It only ever helps, and it reads only the run itself -
// never ads, coins or spending (store/legal says the game does this). Not in
// a dash, whose one fixed minute always ends low.
const ASSIST_BELOW = 0.3, ASSIST_CHANCE = 0.35;
function struggling(){
  return running && grid && gameMode !== 'dash' && timeLeft < timerDuration * ASSIST_BELOW;
}
function commonestColor(){
  const n = new Array(GEMS.length).fill(0);
  for(const row of grid) if(row) for(const v of row) if(typeof v === 'number' && v >= 0 && v < GEMS.length) n[v]++;
  return n.indexOf(Math.max(...n));
}

function randColorOrObstacle(forbidObstacle){
  if(struggling()) return Math.random() < ASSIST_CHANCE ? commonestColor() : randColor();
  if(!forbidObstacle
     && score >= OBSTACLE_UNLOCK_SCORE
     && obstacleCount() < ROWS * COLS * OBSTACLE_MAX_SHARE
     && Math.random() < OBSTACLE_CHANCE){
    return OBSTACLE;
  }
  return randColor();
}

function makeRow(){
  const row = [];
  for(let c=0;c<COLS;c++) row.push(randColorOrObstacle(isObstacle(row[c-1])));
  return row;
}

function makeLine(n){
  const line = [];
  for(let i=0;i<n;i++) line.push(randColorOrObstacle(isObstacle(line[i-1])));
  return line;
}

// plain colours only: these are decoration, so no obstacles, which would
// read as real ones sitting in the margin
function makeMarginRows(){
  marginTop = []; marginBottom = [];
  for(let c=0;c<COLS;c++){ marginTop.push(randColor()); marginBottom.push(randColor()); }
  nextMarginTop = randColor();
  nextMarginBottom = randColor();
}

// A diagonal entry line is COLS (or ROWS) gems that will really enter the
// grid, plus DIAG_PAD purely decorative gems past each end (.lo / .hi).
// Those never enter the grid - they slide past a corner and off the far
// side - but without them the two corners the arms don't reach, top-right
// and bottom-left when heading south-east, are bare for part of every
// step. They live on the line object so they shift along with it.
const DIAG_PAD = 4;
function makeDiagLine(n){
  const line = makeLine(n);
  line.lo = makeLine(DIAG_PAD);
  line.hi = makeLine(DIAG_PAD);
  return line;
}
function diagLineAt(line, i){
  if(i < 0) return line.lo[-i - 1];
  if(i >= line.length) return line.hi[i - line.length];
  return line[i];
}
// false when i is past the end of the padding, so there is nothing to set
function diagLineSet(line, i, v){
  if(i < 0){
    if(-i - 1 >= line.lo.length) return false;
    line.lo[-i - 1] = v;
  } else if(i >= line.length){
    if(i - line.length >= line.hi.length) return false;
    line.hi[i - line.length] = v;
  } else {
    line[i] = v;
  }
  return true;
}

// The gem drawn at a virtual cell outside the grid while scrolling
// diagonally, or undefined if that cell is not part of the entry lines.
// Every such cell sits on a diagonal trajectory that reaches the grid
// through either the entry row (a row-arm gem, `ar` lines back) or the
// entry column (a col-arm gem), and it is that line and index - not the
// cell - that identifies the gem, so it is the same gem on every step of
// the way in. Two arms can never claim one cell, which is what let the
// corners go without.
function diagVirtualGem(vr, vc, info){
  const s = diagSlot(vr, vc, info);
  return s ? diagLineAt(s.line, s.i) : undefined;
}
// Which line, and which index on it, owns that virtual cell - null if none
// does. diagVirtualGem reads through this, and a direction switch writes
// through it (see handOverEdges).
function diagSlot(vr, vc, info){
  const { dr, dc, entryRow, entryCol } = info;
  const ar = (entryRow - vr) * dr - 1; // >= 0: that many rows behind the entry row
  const ac = (entryCol - vc) * dc - 1; // >= 0: that many cols behind the entry col
  if(ar < 0 && ac < 0) return null;
  const i = vc + dc * (ar + 1); // where a row-arm gem lands along the entry row
  const j = vr + dr * (ac + 1); // where a col-arm gem lands along the entry col
  const rowValid = ar >= 0 && i >= 0 && i < COLS;
  const colValid = ac >= 0 && j >= 0 && j < ROWS;
  let useRow;
  if(rowValid && colValid) useRow = ar <= ac;  // a tie is the shared corner: the row arm owns it
  else if(rowValid) useRow = true;
  else if(colValid) useRow = false;
  else useRow = ar >= 0 && (ac < 0 || ar <= ac); // misses the grid: decoration
  if(useRow){
    if(ar === 0) return { line: nextLineDiagRow, i };
    if(ar === 1) return { line: nextLineDiagRow2, i };
    return null;
  }
  return ac === 0 ? { line: nextLineDiagCol, i: j } : null;
}

// the two "just outside the grid" positions that a diagonal direction's
// incoming row-arm / col-arm preview strips slide in from. dr/dc is the
// per-shift movement vector (matches shiftBoardDiagonal); entryRow/
// entryCol are the REAL grid row/column fresh gems settle into.
function diagInfo(direction){
  if(direction === 'ne') return { dr:-1, dc:1,  entryRow:ROWS-1, entryCol:0 };
  if(direction === 'nw') return { dr:-1, dc:-1, entryRow:ROWS-1, entryCol:COLS-1 };
  if(direction === 'se') return { dr:1,  dc:1,  entryRow:0,      entryCol:0 };
  return { dr:1, dc:-1, entryRow:0, entryCol:COLS-1 }; // sw
}

function easeOutCubic(t){ return 1 - Math.pow(1-t, 3); }

function colorAt(r, c){
  if(r < 0 || r >= ROWS || c < 0 || c >= COLS) return null;
  return grid[r][c];
}

// the incoming preview line isn't part of `grid` yet, but the player can
// still interact with it as soon as any sliver of it is visible. These
// helpers treat that one virtual cell (just past the entry edge) as a
// real, addressable cell backed by nextLine instead of grid.
function isPreviewCell(r, c){
  if(stillBoard()) return false; // nothing slides in on a still board
  if(scrollDirection === 'up')   return r === ROWS && c >= 0 && c < COLS;
  if(scrollDirection === 'down')  return r === -1   && c >= 0 && c < COLS;
  if(scrollDirection === 'left')  return c === COLS && r >= 0 && r < ROWS;
  if(scrollDirection === 'right') return c === -1   && r >= 0 && r < ROWS;
  if(scrollDirection === 'ne' || scrollDirection === 'nw' || scrollDirection === 'se' || scrollDirection === 'sw'){
    const { dr, dc, entryRow, entryCol } = diagInfo(scrollDirection);
    const rowArmVR = entryRow - dr;
    const colArmVC = entryCol - dc;
    // row-arm cell: fixed virtual row, column shifted by dc so its
    // rendered slide-in path lands exactly on the real column at c+dc
    if(r === rowArmVR){
      const finalC = c + dc;
      return finalC >= 0 && finalC < COLS;
    }
    // col-arm cell: fixed virtual column, row shifted by dr
    if(c === colArmVC){
      const finalR = r + dr;
      return finalR >= 0 && finalR < ROWS;
    }
    return false;
  }
  return false;
}

function previewIndex(r, c){
  if(scrollDirection === 'up' || scrollDirection === 'down') return c;
  if(scrollDirection === 'left' || scrollDirection === 'right') return r;
  // diagonal: recover the array index by undoing the dc/dr shift applied
  // to the virtual render position
  const { dr, dc, entryRow } = diagInfo(scrollDirection);
  const rowArmVR = entryRow - dr;
  return r === rowArmVR ? c + dc : r + dr;
}

// which preview array a given preview cell actually lives in
function previewArray(r, c){
  if(scrollDirection === 'ne' || scrollDirection === 'nw' || scrollDirection === 'se' || scrollDirection === 'sw'){
    const { dr, entryRow } = diagInfo(scrollDirection);
    const rowArmVR = entryRow - dr;
    return r === rowArmVR ? nextLineDiagRow : nextLineDiagCol;
  }
  return nextLine;
}

// color lookup that transparently covers both the real grid and the
// one-cell preview slot
function cellColor(r, c){
  if(isPreviewCell(r, c)) return previewArray(r, c)[previewIndex(r, c)];
  if(r < 0 || r >= ROWS || c < 0 || c >= COLS) return null;
  return grid[r][c];
}

// clears a cell wherever it actually lives - grid, or the preview line.
// A cleared cell in the real grid gets refilled by applyGravity like
// normal. The preview line isn't part of the grid yet, so gravity can't
// reach it - a fresh gem takes its place immediately instead, so every
// slot (including the one still sliding in) always stays occupied.
function clearCell(r, c){
  if(running && cellColor(r, c) !== null){
    runStats.cleared++;
    // the tutorial counts as learned once a real chain has cleared, not on
    // the first touch - a stray tap used to end it for good
    if(tutorialWaiting && runStats.cleared >= 3){
      tutorialWaiting = false;
      localStorage_safe_set_flag('cabTutorialDone', true);
    }
  }
  for(const a of specialArrivals) if(a.r === r && a.c === c) specialArrivals.delete(a);
  if(isPreviewCell(r, c)){
    const arr = previewArray(r, c);
    const idx = previewIndex(r, c);
    arr[idx] = randColorOrObstacle(isObstacle(arr[idx-1]) || isObstacle(arr[idx+1]));
  } else {
    grid[r][c] = null;
  }
}

// writes a specific color to a cell wherever it actually lives - grid,
// or the preview line. Used by swap, which needs to both read and write
// arbitrary colors (not just clear to null/random).
function setCellColor(r, c, value){
  if(isPreviewCell(r, c)){
    previewArray(r, c)[previewIndex(r, c)] = value;
  } else {
    grid[r][c] = value;
  }
}

// walks outward in both directions from (r,c) along (dr,dc) collecting
// Obstacles are the one tile a match can't remove, so the only ways one
// ever left the board were scrolling off the exit edge and the bomb - and
// the bomb is a charge that costs coins once the free ones are gone. That
// left a run with no free way to shed them while every cell a match
// cleared was replaced by another roll of the dice, so the better you
// played the more of the board ended up locked. This is the free sink:
// clearing cells beside a whole obstacle cracks it, and clearing beside a
// cracked one destroys it, so playing well near an obstacle is what gets
// rid of it.
//
// One step of damage per obstacle per clear, however many of the cleared
// cells touched it - hence the Set. Call it after the cells are cleared
// and before gravity, with the coordinates they occupied.
const NEIGHBOURS = [[-1,0],[1,0],[0,-1],[0,1]];
// A dragged chain may also step diagonally (on request, 2026-11-04). Only
// chains: swaps, obstacle damage and cascade matches stay orthogonal.
const CHAIN_NEIGHBOURS = NEIGHBOURS.concat([[-1,-1],[-1,1],[1,-1],[1,1]]);
function damageAdjacentObstacles(cells){
  const hit = new Set();
  for(const { r, c } of cells){
    for(const [dr, dc] of NEIGHBOURS){
      const rr = r + dr, cc = c + dc;
      // cleared cells can include the preview slot, whose coordinates sit
      // outside the grid, so the bounds check is doing real work here
      if(rr < 0 || rr >= ROWS || cc < 0 || cc >= COLS) continue;
      if(isObstacle(grid[rr][cc])) hit.add(rr + ',' + cc);
    }
  }
  for(const key of hit){
    const [r, c] = key.split(',').map(Number);
    if(grid[r][c] === OBSTACLE_CRACKED){
      spawnClearEffect(r, c, OBSTACLE_CRACKED, 1.15);
      grid[r][c] = null;
    } else {
      grid[r][c] = OBSTACLE_CRACKED;
    }
  }
}

// contiguous same-color cells, used to detect 3-in-a-row/column matches
function collectRun(r, c, dr, dc){
  const color = colorAt(r, c);
  // a special brick is only ever collected by the player, so it never
  // starts an automatic match (it can't join one either - it equals no
  // colour index)
  if(color === null || isObstacle(color) || color === SPECIAL) return [];
  const run = [{ r, c }];
  let rr = r+dr, cc = c+dc;
  while(colorAt(rr,cc) === color){ run.push({ r:rr, c:cc }); rr += dr; cc += dc; }
  rr = r-dr; cc = c-dc;
  while(colorAt(rr,cc) === color){ run.push({ r:rr, c:cc }); rr -= dr; cc -= dc; }
  return run;
}

// checks the given cells (post-swap) for 3+ runs and returns the set of
// all matched cell keys across every run found
function findMatchesAt(cells){
  const result = new Set();
  for(const { r, c } of cells){
    const horiz = collectRun(r, c, 0, 1);
    if(horiz.length >= 3) horiz.forEach(p => result.add(p.r+','+p.c));
    const vert = collectRun(r, c, 1, 0);
    if(vert.length >= 3) vert.forEach(p => result.add(p.r+','+p.c));
  }
  return result;
}

// whether marginTop is on screen above the grid
function topRowShowing(){
  return stillBoard() || scrollDirection === 'left' || scrollDirection === 'right';
}

function applyGravity(){
  for(const a of specialArrivals){
    // A swap can park a pink in a preview slot. Only the top supply
    // participates in gravity; the other previews wait for the conveyor.
    if(a.c < 0 || a.c >= COLS || a.r >= ROWS) continue;
    if(a.r < 0 && !topRowShowing()) continue;
    let fall = 0;
    for(let r=a.r+1;r<ROWS;r++) if(grid[r][a.c] === null) fall++;
    a.r += fall;
  }
  for(let c=0;c<COLS;c++){
    const stack = [];
    for(let r=0;r<ROWS;r++){
      if(grid[r][c] !== null) stack.push({ fromRow:r, color:grid[r][c] });
    }
    const emptyCount = ROWS - stack.length;
    const newColumn = new Array(ROWS).fill(null);

    // existing gems settle to the bottom of the column, falling into the gaps
    for(let i=0;i<stack.length;i++){
      const newRow = emptyCount + i;
      newColumn[newRow] = stack[i].color;
      const distance = newRow - stack[i].fromRow;
      if(distance > 0){
        dropAnim[newRow+','+c] = {
          distance,
          elapsed: 0,
          duration: Math.min(0.35, 0.14 + distance*0.035)
        };
      }
    }

    // When a row is showing above the grid (a still board, or one scrolling
    // sideways) it is the top of the supply, not decoration - otherwise it
    // sits still while the column under it falls. The whole stack above
    // the gap drops as one: that row's gem lands lowest, fresh ones fill
    // in above it, and a new one slides down into the row it left.
    if(topRowShowing()){
      if(emptyCount === 0) continue;
      const dur = Math.min(0.35, 0.14 + emptyCount*0.035);
      for(let i=0;i<emptyCount;i++){
        newColumn[i] = i === emptyCount-1
          ? marginTop[c]
          : randColorOrObstacle(i > 0 && isObstacle(newColumn[i-1]));
        dropAnim[i+','+c] = { distance: emptyCount, elapsed: 0, duration: dur };
      }
      marginTop[c] = randColorOrObstacle(isObstacle(newColumn[0]));
      dropAnim['-1,'+c] = { distance: emptyCount, elapsed: 0, duration: dur };
      for(let r=0;r<ROWS;r++) grid[r][c] = newColumn[r];
      continue;
    }

    // fresh gems pour in from above to refill the top of the column
    for(let i=0;i<emptyCount;i++){
      newColumn[i] = randColorOrObstacle(i > 0 && isObstacle(newColumn[i-1]));
      const distance = emptyCount - i;
      dropAnim[i+','+c] = {
        distance,
        elapsed: 0,
        duration: Math.min(0.35, 0.14 + distance*0.035)
      };
    }

    for(let r=0;r<ROWS;r++) grid[r][c] = newColumn[r];
  }
}

function initGame(difficulty, mode){
  // Every way into a run comes through here - PLAY's picker, the Daily Dash
  // card, Play Again - so this is the one gate. Returns whether it started.
  if(!hooks.canPlay(mode || gameMode)) return false;
  stopTutorial();
  stopPinkIntro();
  cancelAnimationFrame(animationFrame);
  clearInterval(scoreCountTimer);
  currentDifficulty = difficulty || currentDifficulty || 'normal';
  if(mode) gameMode = mode; // Play Again leaves it out, and replays the same mode
  best = bests[gameMode];
  bestVal.textContent = fmt(best);
  const cfg = DIFFICULTIES[currentDifficulty];

  diffVal.textContent = cfg.label;
  diffVal.classList.remove('easy','normal','hard');
  diffVal.classList.add(currentDifficulty);

  scoreSpeedThresholds = cfg.scoreSpeedThresholds || [];
  nextScoreSpeedIndex = 0;
  scrollSpeedCapMult = cfg.scrollCapMult;

  score = 0; // generation must use this run's unlock state
  grid = [];
  for(let r=0;r<ROWS;r++) grid.push(makeRow());
  nextLine = makeRow();
  nextLine2 = makeRow();
  nextLineDiagRow = makeDiagLine(COLS);
  nextLineDiagRow2 = makeDiagLine(COLS);
  nextLineDiagCol = makeDiagLine(ROWS);
  makeMarginRows();
  // a run starts scrolling 'up', so fill the margin above the grid with a
  // decorative row that slides away, rather than leaving it empty until the
  // first shift
  exitGhosts = [];
  if(gameMode === 'scroll') makeRow().forEach((gemIdx, c) => {
    if(gemIdx === null) return;
    exitGhosts.push({ gemIdx, x0: c * CELL + CELL/2, y0: -CELL/2, dir: 'up', off: 0 });
  });
  scrollOffset = 0;
  scrollDirection = 'up';
  directionChanging = false;
  pendingDirection = null;
  directionQueue = [];
  flashOn = false;
  flashTimer = 0;
  flashCyclesDone = 0;
  nextDirectionScore = DIRECTION_CHANGE_SCORE_INTERVAL;
  specialArrivals.clear();
  nextSpecialScore = SPECIAL_SCORE_STEP;
  specialsOwed = 0;
  residualDir = null;
  residualAmount = 0;
  residualStart = 0;
  residualElapsed = 0;
  boardWrapEl.classList.remove('flash-warn');
  baseScrollSpeed = CELL / cfg.startScrollDivisor;
  scrollSpeed = baseScrollSpeed;
  score = 0;
  popupGeneration++;
  resumePending = false;
  document.getElementById('resumeCountin').hidden = true;
  runBest = best;
  newBestShown = false;
  clearTimeout(newBestTimeout);
  newBestBanner.hidden = true;
  continueCost = 200;
  adContinues = 0;
  closeContinueOffer();
  running = true;
  paused = false;
  pauseModal.hidden = true;
  pauseModal.classList.remove('closing');
  gameScreen.inert = false;
  cascadeDelays = [];
  path = [];
  dragging = false;
  dropAnim = {};
  swapAnim = {};
  pendingSwaps = [];
  swapTarget = null;
  boardGeneration = 0;
  comboGroupCount = 0;
  particles = [];
  pops = []; floaters = []; landAnim = {}; trauma = 0;
  debris = []; blast = null; hitStopUntil = 0; timeUp = null; hint = null;
  timerContainer.classList.remove('up');
  ensureMoves();
  lastTickTime = performance.now();
  scoreVal.textContent = fmt(0);
  homeScreen.classList.remove('show');
  gameScreen.classList.add('show');
  hooks.onPlay();
  resultScreen.classList.remove('show');
  clearResultTimers();
  confettiContainer.innerHTML = '';
  runStats.cleared = runStats.longest = runStats.pink = 0;
  // the castle's own count at the start, so results report squares really
  // unlocked - a pink collected once the castle is full unlocks nothing
  runStats.castleAtStart = window.Castle ? window.Castle.count : 0;

  // the clock face replaces the bar for a dash (css: #gameScreen.mode-dash)
  gameScreen.classList.toggle('mode-dash', gameMode === 'dash');
  endFreeze();
  resetBomb();
  baseTimerDuration = gameMode === 'dash' ? DASH_SECONDS : cfg.timerStart;
  timerDuration = baseTimerDuration;
  timeLeft = timerDuration;
  updateTimerBar();

  speedTimer = 0;

  startTutorial();
  lastInputAt = performance.now();
  introUntil = 0; introGo = false;
  startIntro();
  hooks.onRunStart(gameMode);
  animationFrame = requestAnimationFrame(loop);
  return true;
}

// shifts (x,y) along whichever axis `direction` moves, by `amount` px
function applyDirOffset(x, y, direction, amount){
  if(direction === 'up') y -= amount;
  else if(direction === 'down') y += amount;
  else if(direction === 'left') x -= amount;
  else if(direction === 'right') x += amount;
  else if(direction === 'ne'){ x += amount*DIAG; y -= amount*DIAG; }
  else if(direction === 'nw'){ x -= amount*DIAG; y -= amount*DIAG; }
  else if(direction === 'se'){ x += amount*DIAG; y += amount*DIAG; }
  else if(direction === 'sw'){ x -= amount*DIAG; y += amount*DIAG; }
  return { x, y };
}

// orthogonal directions shift a full CELL of screen distance per step;
// diagonal directions travel CELL*sqrt(2) of *diagonal* distance to cover
// the same CELL-sized step on each individual axis (see DIAG above)
function scrollThreshold(direction){
  return (direction === 'ne' || direction === 'nw' || direction === 'se' || direction === 'sw')
    ? CELL * Math.SQRT2
    : CELL;
}

function cellCenter(r, c){
  let x = c * CELL + CELL/2;
  let y = r * CELL + CELL/2;
  ({ x, y } = applyDirOffset(x, y, scrollDirection, scrollOffset));
  // a recently-changed direction leaves a fading residual pull along the
  // OLD axis, so gems visibly drift diagonally into the new direction
  // instead of snapping the instant it switches. It can be negative: when
  // a switch finishes the old step early (see applyDirectionSwitch), the
  // board is drawn *behind* its new cells and the residual carries it on.
  const rd = residualShift();
  return { x: x + rd.x, y: y + rd.y };
}

// where the fading residual currently displaces everything on the board
function residualShift(){
  if(!residualDir || residualAmount === 0) return { x: 0, y: 0 };
  return applyDirOffset(0, 0, residualDir, residualAmount);
}
