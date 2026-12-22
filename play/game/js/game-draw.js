/*
 * game-draw.js - brick sprites, effects (pops, particles, floaters, hint, blast), the TIME'S UP grey-out, draw().
 *
 * Part 4 of 8 of the game engine (see ARCHITECTURE.md). The parts are plain
 * scripts sharing one global scope, loaded in order by index.html: a function
 * may call one from a later part, but code that runs at load time may only use
 * what earlier parts defined. Other screens use only window.Game (game-input.js).
 */

// Each brick with its glow, drawn once per cell size. A live shadowBlur on
// every brick every frame was most of a frame's cost on a phone (measured
// 2026-11-05: 50ms frames during a bomb, 17ms with the blur pre-drawn).
const gemSprites = new Map(), GLOW_PAD = 16;
function gemSprite(gem){
  if(gem === SPECIAL_GEM || !gem.img.complete || !gem.img.naturalWidth || typeof document === 'undefined') return null;
  const px = Math.round(CELL);
  let sp = gemSprites.get(gem);
  if(sp && sp.px === px) return sp;
  const cv = document.createElement('canvas');
  if(!cv.getContext) return null;
  cv.width = cv.height = px + GLOW_PAD * 2;
  const g = cv.getContext('2d');
  if(!g || !g.drawImage) return null;
  const s = px * 0.86;
  g.shadowColor = gem.glow;
  g.shadowBlur = 10;
  g.drawImage(gem.img, GLOW_PAD + (px - s) / 2, GLOW_PAD + (px - s) / 2, s, s);
  sp = { cv, px };
  gemSprites.set(gem, sp);
  return sp;
}

function drawGem(x, y, size, gem){
  const s = size * 0.86; // drawn image size, leaves a little cell padding
  const sprite = gemSprite(gem);
  if(sprite){
    ctx.save();
    const grey = timeUp && y > greyLine();
    if(grey && CAN_FILTER) ctx.filter = 'grayscale(1) brightness(0.7)';
    const k = size / sprite.px, full = sprite.cv.width * k;
    ctx.drawImage(sprite.cv, x - full / 2, y - full / 2, full, full);
    if(grey && !CAN_FILTER){
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = 'rgba(70,70,80,0.75)';
      ctx.fillRect(x - s/2, y - s/2, s, s);
    }
    ctx.restore();
    return;
  }
  ctx.save();
  const grey = timeUp && y > greyLine();
  if(grey && CAN_FILTER) ctx.filter = 'grayscale(1) brightness(0.7)';
  ctx.translate(x, y);

  ctx.shadowColor = gem.glow;
  // the special brick breathes, so it is spotted among all the others
  ctx.shadowBlur = gem === SPECIAL_GEM ? 18 + 10 * Math.sin(performance.now() / 180) : 10;

  if(gem.img.complete && gem.img.naturalWidth > 0){
    ctx.drawImage(gem.img, -s/2, -s/2, s, s);
    if(grey && !CAN_FILTER){
      ctx.shadowBlur = 0;
      ctx.globalCompositeOperation = 'source-atop';
      ctx.fillStyle = 'rgba(70,70,80,0.75)';
      ctx.fillRect(-s/2, -s/2, s, s);
    }
  } else {
    // fallback for the rare case a frame renders before the embedded
    // data-URI image has finished decoding (should be near-instant)
    ctx.shadowBlur = 0;
    ctx.fillStyle = gem.color;
    ctx.beginPath();
    ctx.arc(0, 0, size*0.34, 0, Math.PI*2);
    ctx.fill();
  }

  ctx.restore();
}

function drawStar(cx,cy,outerR,innerR,points){
  ctx.beginPath();
  for(let i=0;i<points*2;i++){
    const r = (i % 2 === 0) ? outerR : innerR;
    const a = (Math.PI/points) * i - Math.PI/2;
    const x = cx + Math.cos(a)*r;
    const y = cy + Math.sin(a)*r;
    if(i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y);
  }
  ctx.closePath();
  ctx.fill();
}

// sparkle burst spawned wherever a gem clears - call this BEFORE nulling
// the cell out, while its screen position and color are still known
// sizeMult scales the whole burst up for escalating combo groups
// (1 = normal, capped higher for 2nd/3rd/4th+ simultaneous groups)
function spawnClearEffect(r, c, colorIndex, sizeMult){
  if(colorIndex === null || colorIndex === undefined) return;
  if(reduceMotion) return;
  sizeMult = sizeMult || 1;
  const {x,y} = cellCenter(r,c);
  const tint = gemFor(colorIndex).color;

  const smallCount = Math.round(7 * Math.min(sizeMult, 2.2));
  for(let i=0;i<smallCount;i++){
    const angle = Math.random()*Math.PI*2;
    const speed = CELL*(1.1+Math.random()*1.5) * sizeMult;
    particles.push({
      x, y,
      vx: Math.cos(angle)*speed,
      vy: Math.sin(angle)*speed,
      life: 0,
      maxLife: (0.4 + Math.random()*0.25) * Math.min(1 + (sizeMult-1)*0.35, 1.7),
      size: CELL*(0.045+Math.random()*0.06) * sizeMult,
      color: tint,
      star: false
    });
  }
  const starCount = Math.round(3 * Math.min(sizeMult, 2.2));
  for(let i=0;i<starCount;i++){
    const angle = Math.random()*Math.PI*2;
    const speed = CELL*(0.25+Math.random()*0.45) * sizeMult;
    particles.push({
      x, y,
      vx: Math.cos(angle)*speed,
      vy: Math.sin(angle)*speed,
      life: 0,
      maxLife: (0.5 + Math.random()*0.3) * Math.min(1 + (sizeMult-1)*0.35, 1.7),
      size: CELL*(0.13+Math.random()*0.08) * sizeMult,
      color: '#ffffff',
      star: true,
      spin: (Math.random()-0.5)*6
    });
  }
}

// A cleared brick swells, flashes white and bursts with a ring of its
// colour. Along a chain they go in order, so a long chain ripples.
function spawnPop(r, c, colorIndex, delay){
  if(!FEEL || reduceMotion || colorIndex === null || colorIndex === undefined) return;
  const { x, y } = cellCenter(r, c);
  pops.push({ x, y, gem: gemFor(colorIndex), t: -delay });
}

// Shake scales with the weight of the clear; the biggest one wins.
function kick(amount){
  if(!FEEL || reduceMotion) return;
  trauma = Math.min(1, Math.max(trauma, amount));
}

// [min chain, word, colour, semitones the praise sound is raised]
const PRAISE = [[12, 'UNSTOPPABLE!', '#ff5fd2', 7], [10, 'INCREDIBLE!', '#ff9a3c', 4], [8, 'AMAZING!', '#ffd84a', 2], [6, 'GREAT!', '#7dff9a', 0]];
// "+120" rising from where the chain ended; a long chain or a cascade
// also gets a word across the middle of the board.
function floatScore(points, at, colorIndex, len, wave){
  // the word's sound plays even with Reduce Motion on; cascades have their own
  const praise = wave >= 2 ? null : PRAISE.find(p => len >= p[0]);
  if(praise) play('praise', praise[3], 0.06);
  if(!FEEL || reduceMotion) return;
  const tint = colorIndex === null || colorIndex === undefined ? '#fff' : gemFor(colorIndex).color;
  // kept inside the board, so a clear on the top row is not cut off
  floaters.push({ text: '+' + fmt(points), x: at.x, y: Math.max(CELL * 0.9, at.y), t: 0, life: 0.9,
                  size: CELL * Math.min(0.62, 0.42 + len * 0.025), tint });
  const word = wave >= 2 ? ['COMBO x' + wave, '#8fe3ff'] : (praise || []).slice(1, 3);
  // one word at a time: a new one replaces the last instead of stacking on it
  if(word.length) floaters = floaters.filter(f => !f.big);
  if(word.length) floaters.push({ text: word[0], x: SIZE / 2, y: SIZE * 0.42, t: 0, life: 1.1,
                                  size: CELL * 0.78, tint: word[1], big: true });
}

function bumpScore(){
  if(!FEEL || reduceMotion) return;
  scoreVal.classList.remove('bump');
  void scoreVal.offsetWidth;
  scoreVal.classList.add('bump');
}

// Haptic patterns are a few taps in a row; ui.js maps each length to
// the phone's light / medium / heavy tap.
function buzzPattern(ms, n, gap){ for(let i=0;i<n;i++) setTimeout(() => hooks.onHaptic(ms), i * gap); }

// The start of a run: the score panel drops in, the timer slides in, then the rows land
// from the bottom up and GO! pops. The clock waits for it.
function startIntro(){
  gameScreen.classList.remove('intro');
  if(!FEEL || reduceMotion || tutorial) return;
  void gameScreen.offsetWidth;
  gameScreen.classList.add('intro');
  const lead = 0.35, per = 0.07;
  for(let r=0;r<ROWS;r++){
    const delay = lead + (ROWS - 1 - r) * per, dur = 0.3;
    for(let c=0;c<COLS;c++) dropAnim[r+','+c] = { distance: r + 3, elapsed: -delay, duration: dur };
    play('brickClick', ROWS - 1 - r, delay + dur);
  }
  introUntil = performance.now() + (lead + ROWS * per + 0.3) * 1000;
  introGo = true;
}

// The clock hit 0: everything stops, the bricks go grey from the bottom
// up, TIME'S UP stamps in, then the continue offer (or the results).
function startTimeUp(){
  timerContainer.classList.add('up');
  if(!FEEL || reduceMotion){ timeUp = { at: performance.now() - 1600, stamped: true, done: false }; return; }
  dragging = false; path = []; swapTarget = null;
  pops = []; particles = []; landAnim = {}; debris = []; blast = null; hint = null;
  timeUp = { at: performance.now(), stamped: false, done: false };
}
function tickTimeUp(dt){
  const t = (performance.now() - timeUp.at) / 1000;
  if(!timeUp.stamped && t > 0.6){
    timeUp.stamped = true;
    floaters = floaters.filter(f => !f.big);
    floaters.push({ text: "TIME'S UP!", x: SIZE / 2, y: SIZE * 0.45, t: 0, life: 1.1, size: CELL * 0.9, tint: '#ffffff', big: true });
    kick(0.35);
    play('thump');
    hooks.onHaptic(30);
  }
  tickFeel(dt);
  if(!timeUp.done && t > 1.6){
    timeUp.done = true;
    if(gameMode === 'dash') endGame();
    else openContinueOffer();
  }
}
// how far up the grey has swept, in board px from the top (bricks below it are grey)
function greyLine(){
  if(!timeUp) return Infinity;
  const t = (performance.now() - timeUp.at) / 1000;
  return SIZE + MARGIN - t / 0.6 * (SIZE + 2 * MARGIN);
}

// After 5s without a move, a chain that could be made pulses brick by
// brick. Any touch ends it.
function drawHint(){
  if(!FEEL || tutorial || pinkIntro || paused || dragging || timeUp || boardBusy() || performance.now() < introUntil) { hint = null; return; }
  const idle = performance.now() - lastInputAt;
  if(idle < 5000) { hint = null; return; }
  const cycle = Math.floor((idle - 5000) / 1400);
  if(!hint || hint.cycle !== cycle || hint.gen !== boardGeneration){
    hint = { cycle, gen: boardGeneration, cells: findChain() };
  }
  if(hint.cells.length < 3) return;
  const ph0 = ((idle - 5000) % 1400) / 1000;
  hint.cells.forEach((p, i) => {
    const color = cellColor(p.r, p.c);
    if(color === null || color === undefined) return;
    const ph = ph0 - i * 0.14;
    if(ph <= 0 || ph >= 0.5) return;
    const k = Math.sin(ph / 0.5 * Math.PI);
    const { x, y } = cellCenter(p.r, p.c);
    ctx.save();
    ctx.globalAlpha = k * (reduceMotion ? 0.5 : 0.9);
    ctx.fillStyle = '#fff6b0';
    ctx.shadowColor = '#fff6b0';
    ctx.shadowBlur = CELL * 0.6;
    ctx.beginPath(); ctx.arc(x, y, CELL * 0.42, 0, Math.PI*2); ctx.fill();
    ctx.restore();
    const sz = CELL * (1 + (reduceMotion ? 0 : 0.15 * k));
    drawGem(x, y, sz, gemFor(color));
    // and a light wash over the brick itself, so the pulse reads on any colour
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = k * 0.35;
    ctx.fillStyle = '#fff6b0';
    roundRect(ctx, x - sz * 0.4, y - sz * 0.4, sz * 0.8, sz * 0.8, sz * 0.12);
    ctx.fill();
    ctx.restore();
  });
}

function drawBlast(){
  if(blast){
    const t = blast.t;
    if(t >= 0 && t < 0.4){
      const k = t / 0.35;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 0.6 - t * 3); ctx.fillStyle = '#ffd27a';
      ctx.beginPath(); ctx.arc(blast.x, blast.y, CELL * (BOMB_RADIUS + 0.5), 0, Math.PI*2); ctx.fill();
      ctx.globalAlpha = Math.max(0, 1 - k); ctx.strokeStyle = '#fff'; ctx.lineWidth = CELL * 0.25 * Math.max(0, 1 - k);
      ctx.beginPath(); ctx.arc(blast.x, blast.y, CELL * (0.5 + (BOMB_RADIUS + 1) * easeOutCubic(Math.min(1, k))), 0, Math.PI*2); ctx.stroke();
      ctx.restore();
    }
  }
  for(const d of debris){
    if(d.t < 0){ // the held beat: each brick in the blast flashes white, a little swollen
      drawGem(d.x, d.y, CELL * 1.08, d.gem);
      ctx.save(); ctx.globalAlpha = 0.8; ctx.fillStyle = '#fff';
      ctx.fillRect(d.x - CELL * 0.4, d.y - CELL * 0.4, CELL * 0.8, CELL * 0.8); ctx.restore();
      continue;
    }
    ctx.save();
    ctx.translate(d.x, d.y);
    ctx.rotate(d.rot);
    drawGem(0, 0, CELL * Math.max(0.2, 1 - d.t), d.gem);
    ctx.restore();
  }
}
// the shove a brick gets from the bomb, springing back
function blastShove(x, y){
  if(!blast || blast.t <= 0 || blast.t > 0.5) return null;
  const dx = x - blast.x, dy = y - blast.y, d = Math.hypot(dx, dy) / CELL;
  if(d < 0.5) return null;
  const push = Math.sin(blast.t / 0.5 * Math.PI) * Math.exp(-blast.t * 4) * CELL * 0.35 / d;
  return { x: dx / (d * CELL) * push, y: dy / (d * CELL) * push };
}

function tickFeel(dt){
  if(blast){ blast.t += dt; if(blast.t > 0.6) blast = null; }
  for(let i=debris.length-1;i>=0;i--){
    const d = debris[i];
    d.t += dt;
    if(d.t < 0) continue;
    d.x += d.vx * dt; d.y += d.vy * dt; d.vy += CELL * 32 * dt; d.rot += d.spin * dt;
    if(d.t > 0.7) debris.splice(i,1);
  }
  for(let i=pops.length-1;i>=0;i--){ pops[i].t += dt; if(pops[i].t > 0.32) pops.splice(i,1); }
  for(let i=floaters.length-1;i>=0;i--){ floaters[i].t += dt; if(floaters[i].t > floaters[i].life) floaters.splice(i,1); }
  for(const k in landAnim){ landAnim[k] += dt; if(landAnim[k] > 0.2) delete landAnim[k]; }
  trauma = Math.max(0, trauma - dt * 2.2);
}

function drawPops(){
  for(const p of pops){
    if(p.t < 0){ drawGem(p.x, p.y, CELL, p.gem); continue; } // waiting its turn
    const t = p.t / 0.32;
    // swell for the first 30%, then shrink to nothing
    const s = t < 0.3 ? 1 + 0.25 * easeOutCubic(t / 0.3) : 1.25 * (1 - easeOutCubic((t - 0.3) / 0.7));
    ctx.save();
    if(s > 0.02){
      drawGem(p.x, p.y, CELL * s, p.gem);
      ctx.globalAlpha = Math.max(0, 0.75 * (1 - t / 0.45));
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(p.x, p.y, CELL * 0.4 * s, 0, Math.PI*2); ctx.fill();
    }
    ctx.globalAlpha = Math.max(0, 1 - t);
    ctx.strokeStyle = p.gem.color;
    ctx.lineWidth = CELL * 0.1 * (1 - t);
    ctx.beginPath(); ctx.arc(p.x, p.y, CELL * (0.3 + 0.5 * easeOutCubic(t)), 0, Math.PI*2); ctx.stroke();
    ctx.restore();
  }
}

function drawFloaters(){
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for(const f of floaters){
    const t = f.t / f.life;
    // pop in with an overshoot, hold, then rise and fade
    const pop = f.t < 0.18 ? 0.5 + 0.7 * easeOutCubic(f.t / 0.18) : Math.max(1, 1.2 - (f.t - 0.18) * 2);
    const rise = f.big ? 0 : CELL * 0.9 * easeOutCubic(t);
    ctx.globalAlpha = t < 0.65 ? 1 : Math.max(0, 1 - (t - 0.65) / 0.35);
    let px = f.size * pop;
    ctx.font = '800 ' + Math.round(px) + 'px "Baloo 2", sans-serif';
    let wide = ctx.measureText(f.text).width;
    if(wide > SIZE * 0.88){ px *= SIZE * 0.88 / wide; wide = SIZE * 0.88; ctx.font = '800 ' + Math.round(px) + 'px "Baloo 2", sans-serif'; }
    // the whole number stays on the board, even from an edge column
    const x = Math.min(SIZE - wide / 2 - CELL * 0.1, Math.max(wide / 2 + CELL * 0.1, f.x));
    ctx.lineWidth = px * 0.22;
    ctx.strokeStyle = '#2a0f45';
    ctx.strokeText(f.text, x, f.y - rise);
    ctx.fillStyle = f.big ? f.tint : '#fff';
    ctx.fillText(f.text, x, f.y - rise);
    if(!f.big){
      ctx.globalAlpha *= 0.55;
      ctx.fillStyle = f.tint;
      ctx.fillText(f.text, x, f.y - rise + px * 0.06);
    }
  }
  ctx.restore();
}

function tickParticles(dt){
  for(let i=particles.length-1;i>=0;i--){
    const p = particles[i];
    p.life += dt;
    if(p.life >= p.maxLife){ particles.splice(i,1); continue; }
    p.x += p.vx*dt;
    p.y += p.vy*dt;
    p.vx *= 0.90;
    p.vy *= 0.90;
    p.vy += CELL*0.5*dt; // gentle drift downward as it fades
  }
}

function drawParticles(){
  for(const p of particles){
    const t = p.life / p.maxLife;
    const alpha = 1 - t;
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.translate(p.x, p.y);
    ctx.fillStyle = p.color;
    if(p.star){
      ctx.rotate(t * p.spin);
      drawStar(0, 0, p.size, p.size*0.42, 4);
    } else {
      // a faint wider disc stands in for a blurred glow, which cost too much per particle
      ctx.globalAlpha = Math.max(0, alpha) * 0.3;
      ctx.beginPath();
      ctx.arc(0, 0, p.size*(1-t*0.4)*2, 0, Math.PI*2);
      ctx.fill();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.beginPath();
      ctx.arc(0, 0, p.size*(1-t*0.4), 0, Math.PI*2);
      ctx.fill();
    }
    ctx.restore();
  }
}

// how far above its slot a top-row gem still is while it slides down to
// replace one applyGravity dropped into the grid (0 for any other row)
function topRowDrop(vr, c){
  const anim = vr === -1 && dropAnim['-1,'+c];
  if(!anim) return 0;
  return anim.distance * CELL * (1 - easeOutCubic(Math.min(1, anim.elapsed / anim.duration)));
}

function draw(){
  ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.save();
  ctx.translate(0, MARGIN);
  if(trauma > 0){
    const k = trauma * trauma * CELL * 0.14;
    ctx.translate((Math.random() * 2 - 1) * k, (Math.random() * 2 - 1) * k);
  }

  // subtle grid backdrop
  ctx.strokeStyle = 'rgba(138,107,255,0.06)';
  ctx.lineWidth = 1;
  for(let c=1;c<COLS;c++){
    ctx.beginPath(); ctx.moveTo(c*CELL,0); ctx.lineTo(c*CELL,SIZE); ctx.stroke();
  }
  for(let r=1;r<ROWS;r++){
    ctx.beginPath(); ctx.moveTo(0,r*CELL); ctx.lineTo(SIZE,r*CELL); ctx.stroke();
  }

  // incoming preview line sliding in from the edge new gems enter from,
  // drawn as soon as any of it is inside EDGE_MARGIN (see its definition)
  if(stillBoard()){
    // a still board has no entry edge; its margins are drawn after the grid
  } else if(scrollDirection === 'up' || scrollDirection === 'down' || scrollDirection === 'left' || scrollDirection === 'right'){
    for(let i=0;i<COLS;i++){
      const gemIdx = nextLine[i];
      if(gemIdx===null) continue;

      let vr, vc;
      if(scrollDirection === 'up'){ vr = ROWS; vc = i; }
      else if(scrollDirection === 'down'){ vr = -1; vc = i; }
      else if(scrollDirection === 'left'){ vr = i; vc = COLS; }
      else { vr = i; vc = -1; } // right

      let { x, y } = cellCenter(vr, vc);

      const sanim = swapAnim[vr+','+vc];
      if(sanim){
        const t = Math.min(1, sanim.elapsed / sanim.duration);
        const remaining = 1 - easeOutCubic(t);
        x -= sanim.dx * CELL * remaining;
        y -= sanim.dy * CELL * remaining;
      }

      if(scrollDirection === 'up' && y >= SIZE + EDGE_MARGIN_Y) continue;
      if(scrollDirection === 'down' && y <= -EDGE_MARGIN_Y) continue;
      if(scrollDirection === 'left' && x >= SIZE + EDGE_MARGIN) continue;
      if(scrollDirection === 'right' && x <= -EDGE_MARGIN) continue;

      drawGem(x, y, CELL, gemFor(gemIdx));
    }

    // the line queued behind the preview line, so it slides into the extra
    // vertical margin from beyond its edge rather than popping in. Sideways
    // there is no margin (the canvas clips at the frame), so nothing to draw.
    if(scrollDirection === 'up' || scrollDirection === 'down'){
      const lookVR = scrollDirection === 'up' ? ROWS + 1 : -2;
      for(let i=0;i<COLS;i++){
        const gemIdx = nextLine2[i];
        if(gemIdx===null) continue;
        const { x, y } = cellCenter(lookVR, i);
        if(scrollDirection === 'up' && y >= SIZE + EDGE_MARGIN_Y) continue;
        if(scrollDirection === 'down' && y <= -EDGE_MARGIN_Y) continue;
        drawGem(x, y, CELL, gemFor(gemIdx));
      }
    }
  } else {
    // diagonal: draw both the row-arm (sliding in along the leading
    // row) and col-arm (sliding in along the leading column) preview
    // strips. Each arm's "fixed" axis stays constant, but its other
    // axis is shifted by the movement vector too (dr/dc) - a diagonal
    // preview gem drifts on both axes at once, not just one - so its
    // starting virtual position must already be offset accordingly, or
    // it snaps sideways by a full cell the instant it joins the grid.
    // Rather than looping each arm, walk every virtual cell around the grid
    // and ask diagVirtualGem what belongs there: the row arm, the queued line
    // behind it, the col arm, and the decorative gems that fill the two
    // corners the arms don't otherwise reach. The queued line is drawn one
    // step further back along the movement so it slides in, not pops in.
    const info = diagInfo(scrollDirection);
    for(let vr=-3; vr<ROWS+3; vr++){
      for(let vc=-3; vc<COLS+3; vc++){
        const gemIdx = diagVirtualGem(vr, vc, info);
        if(gemIdx === undefined || gemIdx === null) continue;
        const { x, y } = cellCenter(vr, vc);
        if(x < -EDGE_MARGIN || x > SIZE+EDGE_MARGIN || y < -EDGE_MARGIN_Y || y > SIZE+EDGE_MARGIN_Y) continue;
        drawGem(x, y, CELL, gemFor(gemIdx));
      }
    }
  }

  // sideways: fill the space the canvas shows above and below the grid with
  // the decorative margin rows, and slide the next gem of each in from the
  // entry edge with the rest of the preview line
  if(scrollDirection === 'left' || scrollDirection === 'right'){
    const entryVC = scrollDirection === 'left' ? COLS : -1;
    [[marginTop, nextMarginTop, -1], [marginBottom, nextMarginBottom, ROWS]].forEach(([row, next, vr]) => {
      for(let c=0;c<COLS;c++){
        const { x, y } = cellCenter(vr, c);
        drawGem(x, y - topRowDrop(vr, c), CELL, gemFor(row[c]));
      }
      const { x, y } = cellCenter(vr, entryVC);
      if(scrollDirection === 'left' && x >= SIZE + EDGE_MARGIN) return;
      if(scrollDirection === 'right' && x <= -EDGE_MARGIN) return;
      drawGem(x, y, CELL, gemFor(next));
    });
  }

  // main grid. While a chain is being dragged, bricks that cannot join it
  // are dimmed so the ones that can stand out.
  const dimColor = dragging && path.length && chainColor() !== SPECIAL ? chainColor() : null;
  for(let r=0;r<ROWS;r++){
    for(let c=0;c<COLS;c++){
      const gemIdx = grid[r][c];
      if(gemIdx===null) continue;
      let {x,y} = cellCenter(r,c);

      const anim = dropAnim[r+','+c];
      if(anim){
        const t = Math.min(1, anim.elapsed / anim.duration);
        const remaining = 1 - easeOutCubic(t);
        y -= anim.distance * CELL * remaining;
      }

      const sanim = swapAnim[r+','+c];
      if(sanim){
        const t = Math.min(1, sanim.elapsed / sanim.duration);
        const remaining = 1 - easeOutCubic(t);
        x -= sanim.dx * CELL * remaining;
        y -= sanim.dy * CELL * remaining;
      }

      const shove = blast && blastShove(x, y);
      if(shove){ x += shove.x; y += shove.y; }

      if(y < -CELL*0.6 - MARGIN || y > SIZE+CELL*0.6 + MARGIN) continue;
      if(gemIdx === SPECIAL && drawSpecialArrival(r,c,x,y)) continue;
      if(dimColor !== null && gemIdx !== dimColor && gemIdx !== SPECIAL){
        ctx.save();
        ctx.globalAlpha = 0.4;
        drawGem(x, y, CELL, gemFor(gemIdx));
        ctx.restore();
      } else if(landAnim[r+','+c] !== undefined){
        // squash on landing, then spring back past round and settle
        const t = landAnim[r+','+c] / 0.2;
        const sq = Math.sin(t * Math.PI) * (1 - t) * 0.22;
        ctx.save();
        ctx.translate(x, y + CELL * 0.45);
        ctx.scale(1 + sq, 1 - sq);
        drawGem(0, -CELL * 0.45, CELL, gemFor(gemIdx));
        ctx.restore();
      } else {
        drawGem(x, y, CELL, gemFor(gemIdx));
      }
    }
  }

  // classic: the slivers of margin above and below a still board hold one
  // row each, so they are not empty bands. The top one is the next gem
  // down each column (applyGravity drops it in and animates its
  // replacement); the bottom one is decoration. Drawn over the grid, so the
  // fresh gems falling behind the top row come out from under it.
  if(stillBoard()){
    for(let c=0;c<COLS;c++){
      const top = cellCenter(-1, c), bottom = cellCenter(ROWS, c);
      drawGem(top.x, top.y - topRowDrop(-1, c), CELL, gemFor(marginTop[c]));
      drawGem(bottom.x, bottom.y, CELL, gemFor(marginBottom[c]));
    }
  }

  // gems that just left the grid, still sliding out of view
  for(const g of exitGhosts){
    const { x, y } = ghostPos(g);
    drawGem(x, y, CELL, gemFor(g.gemIdx));
  }

  // The chain being dragged (or demonstrated by the tutorial): a colour
  // line with a white edge, then its bricks redrawn over it, lifted and a
  // little larger, popping up as each one joins.
  const highlightPath = tutorial ? tutorial.cells.slice(0, tutorial.count) : path;
  if((dragging || tutorial) && highlightPath.length >= 1){
    const pts = highlightPath.map(p => cellCenter(p.r, p.c));
    if(pts.length > 1){
      const chainGem = gemFor(highlightPath.find(p => p.color !== SPECIAL)?.color ?? SPECIAL);
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for(const [style, width] of [['#ffffff', 0.3], [chainGem.color, 0.2]]){
        ctx.strokeStyle = style;
        ctx.lineWidth = CELL * width;
        ctx.beginPath();
        pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y));
        ctx.stroke();
      }
      ctx.restore();
    }
    const now = performance.now();
    highlightPath.forEach((p, i) => {
      if(p.gone) return; // off the board; only the line still reaches it
      const t = p.added ? Math.min(1, (now - p.added) / 160) : 1;
      const scale = 1 + 0.12 * easeOutCubic(t) + 0.06 * Math.sin(t * Math.PI);
      drawGem(pts[i].x, pts[i].y, CELL * scale, gemFor(p.color));
    });
  }

  if(tutorial && tutorial.pop){
    for(const p of tutorial.cells){
      const {x,y} = cellCenter(p.r,p.c);
      ctx.save();
      ctx.globalAlpha = tutorial.pop * 0.65;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.arc(x,y,CELL*0.44,0,Math.PI*2);
      ctx.fill();
      ctx.restore();
    }
  }

  // swap connector line - same treatment as the chain connector, shown
  // while dragging a gem onto an adjacent neighbor
  if(path.length === 1 && swapTarget){
    const p0 = cellCenter(path[0].r, path[0].c);
    const p1 = cellCenter(swapTarget.r, swapTarget.c);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = CELL*0.22;
    ctx.strokeStyle = '#ffffff';
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.stroke();
    ctx.restore();

    for(const p of [path[0], swapTarget]){
      const {x,y} = cellCenter(p.r,p.c);
      ctx.save();
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(x,y,CELL*0.42,0,Math.PI*2);
      ctx.stroke();
      ctx.restore();
    }
  }

  if(bombPending){
    const { x, y } = cellCenter(bombPending.r, bombPending.c);
    const t = 1 - Math.max(0, bombPending.fuse / BOMB_FUSE_TIME); // 0 -> 1 as fuse burns down
    const pulse = 1 + Math.sin(t * Math.PI * 10) * 0.12;
    ctx.save();
    ctx.globalAlpha = 0.35 + 0.25 * (1 - Math.abs(Math.sin(t * Math.PI * 10)));
    ctx.fillStyle = 'rgba(255,90,60,0.9)';
    ctx.beginPath();
    ctx.arc(x, y, CELL * 0.62 * pulse, 0, Math.PI*2);
    ctx.fill();
    ctx.restore();

    // the shop's bomb, the same one on the power-up button; the emoji it
    // replaced looked different on every phone
    const s = CELL * 1.0 * pulse; // the picture includes the spark, so the bomb itself is ~3/4 of it
    if(BOMB_ICON.complete && BOMB_ICON.naturalWidth){
      const h = s * BOMB_ICON.naturalHeight / BOMB_ICON.naturalWidth;
      ctx.drawImage(BOMB_ICON, x - s/2, y - h/2, s, h);
    }
  }

  drawHint();
  drawPops();
  drawBlast();
  drawParticles();
  drawFloaters();

  ctx.restore();
}
