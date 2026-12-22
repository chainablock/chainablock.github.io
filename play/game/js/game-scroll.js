/*
 * game-scroll.js - the moving board: scrolling, shifting a line in, exit ghosts, diagonal shifts.
 *
 * Part 5 of 8 of the game engine (see ARCHITECTURE.md). The parts are plain
 * scripts sharing one global scope, loaded in order by index.html: a function
 * may call one from a later part, but code that runs at load time may only use
 * what earlier parts defined. Other screens use only window.Game (game-input.js).
 */

// maps a cell's (r,c) to where that same gem ends up after one shift
// along `direction`. Returns null if that gem was the one that exited
// the board on this shift (can't be carried forward).
function translateAfterShift(r, c, direction){
  if(direction === 'up'){
    r -= 1;
    if(r < 0) return null;
  } else if(direction === 'down'){
    r += 1;
    if(r > ROWS-1) return null;
  } else if(direction === 'left'){
    c -= 1;
    if(c < 0) return null;
  } else if(direction === 'right'){
    c += 1;
    if(c > COLS-1) return null;
  } else if(direction === 'ne'){
    r -= 1; c += 1;
    if(r < 0 || c > COLS-1) return null;
  } else if(direction === 'nw'){
    r -= 1; c -= 1;
    if(r < 0 || c < 0) return null;
  } else if(direction === 'se'){
    r += 1; c += 1;
    if(r > ROWS-1 || c > COLS-1) return null;
  } else { // sw
    r += 1; c -= 1;
    if(r > ROWS-1 || c < 0) return null;
  }
  return { r, c };
}

function tickScroll(dt){
  if(stillBoard()) return;
  tickGhosts(dt);
  scrollOffset += scrollSpeed * dt;

  // let any leftover motion from a just-finished direction switch fade
  // out smoothly, so the transition reads as a diagonal drift rather
  // than an instant snap onto the new axis
  if(residualDir){
    residualElapsed += dt;
    if(residualElapsed >= RESIDUAL_BLEND_SECONDS){
      residualDir = null;
      residualAmount = 0;
    } else {
      residualAmount = residualStart * (1 - residualElapsed / RESIDUAL_BLEND_SECONDS);
    }
  }

  if(scrollOffset >= scrollThreshold(scrollDirection)){
    scrollOffset -= scrollThreshold(scrollDirection);
    stepBoard();
  }
}

// One conveyor step, and everything that has to follow the gems through it.
// Call with scrollOffset already brought back by one threshold. tickScroll
// does this when a step completes; applyDirectionSwitch does it to finish a
// step that is more than half done.
function stepBoard(){
  const shiftDirection = scrollDirection;

  shiftBoard();

  // An in-progress chain/swap drag shouldn't just be thrown away every
  // time the board shifts underneath it - that's what made it feel
  // like it only worked starting from the entry edge. Instead, follow
  // the gems: translate the drag's cell coordinates the same way the
  // shift just moved everything. Only cancel it if a cell in the
  // chain was the one that fell off the exit edge this shift.
  //
  // A brick of the chain that falls off the exit edge stays in the chain
  // (on request, 2026-11-04: a long chain used to break the moment its
  // first brick left). It is marked gone and keeps moving with the board
  // off screen, so the chain can still grow from it and it still counts
  // and scores on release; it just has nothing left to clear.
  if(path.length){
    const [dr, dc] = shiftStep(shiftDirection);
    path = path.map(cell => {
      const r = cell.r + dr, c = cell.c + dc;
      const gone = cell.gone || !translateAfterShift(cell.r, cell.c, shiftDirection);
      return { r, c, color: cell.color, preview: !gone && isPreviewCell(r, c), gone,
               stillInPlay: cell.stillInPlay, added: cell.added };
    });
    if(path.length === 1 && path[0].gone) swapTarget = null;
    {
      if(swapTarget){
        const t = translateAfterShift(swapTarget.r, swapTarget.c, shiftDirection);
        swapTarget = t
          ? { r: t.r, c: t.c, color: cellColor(t.r, t.c), preview: isPreviewCell(t.r, t.c) }
          : null;
      }
    }
  }

  if(pendingSwaps.length){
    for(let i = pendingSwaps.length - 1; i >= 0; i--){
      const s = pendingSwaps[i];
      const ta = translateAfterShift(s.a.r, s.a.c, shiftDirection);
      const tb = translateAfterShift(s.b.r, s.b.c, shiftDirection);
      if(!ta || !tb){
        // one side of the swap was the cell that fell off the exit
        // edge this shift - nothing sensible left to resolve
        pendingSwaps.splice(i, 1);
        continue;
      }
      s.a = ta;
      s.b = tb;
    }
  }

  dropAnim = {};
  swapAnim = {};
  boardGeneration++;
}

// moves every gem one cell along the current scroll direction, brings in
// nextLine at the entry edge, and lets gems fall off the exit edge with
// no penalty
function shiftBoard(){
  for(const a of specialArrivals){
    const next = translateAfterShift(a.r, a.c, scrollDirection);
    if(next) Object.assign(a, next); else specialArrivals.delete(a);
  }
  captureExitGhosts();
  if(scrollDirection === 'up'){
    for(let r=0;r<ROWS-1;r++) grid[r] = grid[r+1];
    grid[ROWS-1] = nextLine;
  } else if(scrollDirection === 'down'){
    for(let r=ROWS-1;r>0;r--) grid[r] = grid[r-1];
    grid[0] = nextLine;
  } else if(scrollDirection === 'left'){
    for(let c=0;c<COLS-1;c++){
      for(let r=0;r<ROWS;r++) grid[r][c] = grid[r][c+1];
    }
    for(let r=0;r<ROWS;r++) grid[r][COLS-1] = nextLine[r];
    marginTop = marginTop.slice(1).concat(nextMarginTop);
    marginBottom = marginBottom.slice(1).concat(nextMarginBottom);
    nextMarginTop = randColor(); nextMarginBottom = randColor();
  } else if(scrollDirection === 'right'){
    for(let c=COLS-1;c>0;c--){
      for(let r=0;r<ROWS;r++) grid[r][c] = grid[r][c-1];
    }
    for(let r=0;r<ROWS;r++) grid[r][0] = nextLine[r];
    marginTop = [nextMarginTop].concat(marginTop.slice(0, -1));
    marginBottom = [nextMarginBottom].concat(marginBottom.slice(0, -1));
    nextMarginTop = randColor(); nextMarginBottom = randColor();
  } else if(scrollDirection === 'ne'){
    shiftBoardDiagonal(-1, 1);
  } else if(scrollDirection === 'nw'){
    shiftBoardDiagonal(-1, -1);
  } else if(scrollDirection === 'se'){
    shiftBoardDiagonal(1, 1);
  } else if(scrollDirection === 'sw'){
    shiftBoardDiagonal(1, -1);
  }
  nextLine = nextLine2;
  nextLine2 = makeRow();
  nextLineDiagRow = nextLineDiagRow2;
  nextLineDiagRow2 = makeDiagLine(COLS);
  nextLineDiagCol = makeDiagLine(ROWS);
}

// how many cells a gem moves per shift, as [rows, cols]
function shiftStep(direction){
  if(direction === 'up')    return [-1, 0];
  if(direction === 'down')  return [1, 0];
  if(direction === 'left')  return [0, -1];
  if(direction === 'right') return [0, 1];
  if(direction === 'ne')    return [-1, 1];
  if(direction === 'nw')    return [-1, -1];
  if(direction === 'se')    return [1, 1];
  return [1, -1]; // sw
}

// Called just before a shift, with scrollOffset already wrapped: every gem
// about to fall off the exit edge becomes a ghost that carries on sliding
// from exactly where it is, so it leaves the visible area smoothly instead
// of vanishing the instant the grid moves.
function captureExitGhosts(){
  const [dr, dc] = shiftStep(scrollDirection);
  for(let r=0;r<ROWS;r++){
    for(let c=0;c<COLS;c++){
      const gemIdx = grid[r][c];
      if(gemIdx === null) continue;
      const tr = r + dr, tc = c + dc;
      if(tr >= 0 && tr < ROWS && tc >= 0 && tc < COLS) continue;
      exitGhosts.push({
        gemIdx,
        x0: tc * CELL + CELL/2,
        y0: tr * CELL + CELL/2,
        dir: scrollDirection,
        off: scrollOffset
      });
    }
  }

  // Sideways: the decorative rows above and below the grid slide off the
  // exit edge with the rest of the board.
  if(scrollDirection === 'left' || scrollDirection === 'right'){
    const tc = scrollDirection === 'left' ? -1 : COLS;
    const end = scrollDirection === 'left' ? 0 : COLS - 1;
    [[marginTop[end], -1], [marginBottom[end], ROWS]].forEach(([gemIdx, tr]) => {
      exitGhosts.push({
        gemIdx,
        x0: tc * CELL + CELL/2,
        y0: tr * CELL + CELL/2,
        dir: scrollDirection,
        off: scrollOffset
      });
    });
  }

  // Diagonal: the decorative gems past the ends of the entry lines carry on
  // off the far side too. The lines they live on are about to be replaced, so
  // they are handed on as ghosts as well - without this the bottom-left and
  // top-right corners lose a block at every shift. A gem stepping into the
  // grid, or into another entry-line cell, is covered by the new lines.
  if(dr !== 0 && dc !== 0){
    const info = diagInfo(scrollDirection);
    for(let vr=-3; vr<ROWS+3; vr++){
      for(let vc=-3; vc<COLS+3; vc++){
        const gemIdx = diagVirtualGem(vr, vc, info);
        if(gemIdx === undefined || gemIdx === null) continue;
        const tr = vr + dr, tc = vc + dc;
        if(tr >= 0 && tr < ROWS && tc >= 0 && tc < COLS) continue;
        if((info.entryRow - tr) * dr - 1 >= 0 || (info.entryCol - tc) * dc - 1 >= 0) continue;
        exitGhosts.push({
          gemIdx,
          x0: tc * CELL + CELL/2,
          y0: tr * CELL + CELL/2,
          dir: scrollDirection,
          off: scrollOffset
        });
      }
    }
  }
}

// A ghost made at a direction switch (withResidual) was sitting beside the
// board, so it keeps moving with the board through the residual blend
// rather than on its own - otherwise the board slides into it and overlaps.
function ghostPos(g){
  const p = applyDirOffset(g.x0, g.y0, g.dir, g.off);
  if(!g.withResidual) return p;
  const rd = residualShift();
  return { x: p.x + rd.x, y: p.y + rd.y };
}

function tickGhosts(dt){
  if(!exitGhosts.length) return;
  const lim = CELL * 0.6;
  exitGhosts = exitGhosts.filter(g => {
    g.off += scrollSpeed * dt;
    const { x, y } = ghostPos(g);
    return x > -lim && x < SIZE + lim && y > -lim - MARGIN && y < SIZE + lim + MARGIN;
  });
}

// diagonal shift: every gem moves by (dr,dc). Cells whose source would
// fall outside the grid are along the entry edge (an L-shape spanning
// one full row and one full column, meeting at a shared corner) and
// pull from whichever preview arm was sliding into that spot - rowArm
// is authoritative at the corner since it always covers the full width.
function shiftBoardDiagonal(dr, dc){
  const newGrid = [];
  for(let r=0;r<ROWS;r++){
    newGrid[r] = new Array(COLS);
    for(let c=0;c<COLS;c++){
      const sr = r - dr, sc = c - dc;
      if(sr >= 0 && sr < ROWS && sc >= 0 && sc < COLS){
        newGrid[r][c] = grid[sr][sc];
      } else if(sr < 0 || sr >= ROWS){
        newGrid[r][c] = nextLineDiagRow[c]; // row-arm covers full width, authoritative at the corner
      } else {
        newGrid[r][c] = nextLineDiagCol[r];
      }
    }
  }
  grid = newGrid;
}

function lerp(a, b, t){ return a + (b - a) * t; }

function lerpColor(c1, c2, t){
  return [
    Math.round(lerp(c1[0], c2[0], t)),
    Math.round(lerp(c1[1], c2[1], t)),
    Math.round(lerp(c1[2], c2[2], t))
  ];
}
