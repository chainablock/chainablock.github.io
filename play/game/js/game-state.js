/*
 * game-state.js - constants, hooks, art and the run state every other part shares.
 *
 * Part 1 of 8 of the game engine (see ARCHITECTURE.md). The parts are plain
 * scripts sharing one global scope, loaded in order by index.html: a function
 * may call one from a later part, but code that runs at load time may only use
 * what earlier parts defined. Other screens use only window.Game (game-input.js).
 */

const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');

/*
 * Hooks the shell installs (js/shell.js). The defaults are what the game
 * does with no shell around it at all, so game.js still runs standalone -
 * useful when you want to test the board without the menus in the way.
 *
 * These are hooks rather than the shell reaching in and reassigning
 * playBuffer and goHome, which is what it used to do. That only worked
 * because both halves shared one closure, and it meant you could not tell
 * from reading a function what would actually run.
 */
const hooks = {
  soundEnabled: () => true,  // consulted before every sound
  onHaptic: () => {},        // duration in ms; ui.js owns the toggle and device support
  onPlay: () => {},          // a run started - the shell hides its chrome
  onRunEnd: () => {},        // a run finished: { score, coinsEarned, isNewHigh, mode }
  onHome: () => {},          // returned to the home screen
  onSpecialBrick: () => {},  // a special brick was collected - one per brick
  wantsSpecialBricks: () => true, // false once there is nothing left to spend them on
  canPlay: (mode) => true,   // asked before any run starts; false refuses it (one dash a day)
  onRunStart: (mode) => {},  // a run of this mode has started - it counts from here
};

// 6x6 since 2026-11-04: at 8x8 a block drew about 34pt on an iPhone, under
// Apple's 44pt touch minimum; at 6x6 it is about 46pt.
const COLS = 6, ROWS = 6;
const SIZE = canvas.width;
const CELL = SIZE / COLS;

// The board's window in the painted frame is taller than the square grid, so the
// canvas is taller than the grid by MARGIN above and below, and the grid is
// drawn shifted down by MARGIN. Fruits sliding in and out then stay visible
// through that margin instead of being cut off at the grid's edge. The CSS
// aspect-ratio of the canvas (base.css) must match SIZE : SIZE + 2*MARGIN.
const MARGIN = 52;
canvas.height = SIZE + 2 * MARGIN;

// How far past the grid's edge a gem is still (partly) on screen. It must
// cover the gem's full visual radius, glow included (+8), so an incoming gem
// is drawn - and the canvas clips it - the instant any sliver of it would
// show, rather than only once it's mostly across (which looked like a
// pop-in). Above and below, the canvas shows MARGIN more on top of that.
const EDGE_MARGIN = CELL * 0.45 + 8;
const EDGE_MARGIN_Y = EDGE_MARGIN + MARGIN;
function onCanvas(x, y){
  return x >= -EDGE_MARGIN && x <= SIZE + EDGE_MARGIN && y >= -EDGE_MARGIN_Y && y <= SIZE + EDGE_MARGIN_Y;
}


// power-up button icon sprites

// rocket sprite (cropped from the home background), overlaid in the
// same spot so it can be interactively squashed/animated on press

// button click sound effect (mp3)

// new-high-score celebration sound

// gem-tap sound effect



// each gem is a painted toy-brick sprite (assets/sprites/block_*.png, cut
// from art-source/blocks.jpg) with a matching color used for glow,
// particles, highlight rings, etc. Everything else in the game only ever
// keys off the array INDEX (colorIndex) for match/swap/gravity logic, so
// swapping the visuals here doesn't touch any game logic. These blocks
// replaced the six fruits one-for-one, in the same slot order.
const GEM_SPRITE_DEFS = [
  { key: 'block_red',    color: '#e23a4c', glow: 'rgba(226,58,76,0.55)'   },
  { key: 'block_blue',   color: '#4a8bd8', glow: 'rgba(74,139,216,0.55)'  },
  { key: 'block_green',  color: '#74b93f', glow: 'rgba(116,185,63,0.55)'  },
  { key: 'block_purple', color: '#a545bd', glow: 'rgba(165,69,189,0.55)'  },
  { key: 'block_yellow', color: '#ffd52e', glow: 'rgba(255,213,46,0.55)'  },
  { key: 'block_orange', color: '#f28a1e', glow: 'rgba(242,138,30,0.55)'  },
];

const GEMS = GEM_SPRITE_DEFS.map(def => {
  const img = new Image();
  img.src = 'assets/sprites/' + def.key + '.webp';
  return { color: def.color, glow: def.glow, img };
});

function roundRect(g, x, y, w, h, rad){
  g.beginPath();
  g.moveTo(x+rad, y);
  g.arcTo(x+w, y,   x+w, y+h, rad);
  g.arcTo(x+w, y+h, x,   y+h, rad);
  g.arcTo(x,   y+h, x,   y,   rad);
  g.arcTo(x,   y,   x+w, y,   rad);
  g.closePath();
}

// Obstacle tile: a black toy block that never matches and can't be picked up
// or dragged onto (see the guards on getCell/collectRun below). Its art is a
// sprite like the six colours (assets/sprites/block_black.webp, cut from
// art-source/black_block.png); only the cracked state is drawn in code, since
// there is no second piece of art for it.
//
// It has two states, whole and cracked, both stored in the grid as their
// own sentinel string so the state travels with the tile through gravity,
// conveyor shifts and exit ghosts without anything tracking it separately.
// Clearing a match beside a whole one cracks it; clearing beside a cracked
// one destroys it. See damageAdjacentObstacles for why that matters.
const OBSTACLE = 'obstacle';
const OBSTACLE_CRACKED = 'obstacle-cracked';
function isObstacle(v){ return v === OBSTACLE || v === OBSTACLE_CRACKED; }

const OBSTACLE_GEM = {
  color: '#55555d',
  glow: 'rgba(0,0,0,0.6)',
  img: new Image()
};
const OBSTACLE_GEM_CRACKED = {
  color: '#6e6e78',
  glow: 'rgba(0,0,0,0.6)',
  img: new Image()
};

// The cracked sprite is the whole one with two jagged splits drawn across
// it, built once the black block has loaded. The splits are clipped to the
// block's rounded body: unclipped they run past the corners and look like a
// scratch sitting on top of the sprite instead of a break in it. If the
// canvas can't be read back (a file:// page taints it) the cracked tile
// falls back to the whole art, still a working obstacle, just without the
// visual cue.
OBSTACLE_GEM.img.onload = () => {
  try {
    const S = OBSTACLE_GEM.img.naturalWidth;
    const c = document.createElement('canvas');
    c.width = S; c.height = S;
    const g = c.getContext('2d');
    g.drawImage(OBSTACLE_GEM.img, 0, 0, S, S);
    const cx = S/2, cy = S/2, r = S*0.44;
    g.save();
    roundRect(g, cx-r, cy-r*0.92, r*2, r*1.84, r*0.18);
    g.clip();
    const split = (pts) => {
      g.beginPath();
      g.moveTo(pts[0][0], pts[0][1]);
      for(let i=1;i<pts.length;i++) g.lineTo(pts[i][0], pts[i][1]);
      g.stroke();
    };
    g.lineJoin = 'round';
    const a = [[cx-r*1.1, cy-r*0.62],[cx-r*0.18, cy-r*0.08],[cx-r*0.46, cy+r*0.34],[cx+r*0.16, cy+r*1.1]];
    const b = [[cx+r*1.1, cy-r*0.26],[cx+r*0.34, cy+r*0.16],[cx+r*0.62, cy+r*1.1]];
    // a dark edge under a light line: the block is nearly black, so the
    // break has to be the light part to read at all
    g.strokeStyle = 'rgba(0,0,0,0.85)';
    g.lineWidth = S*0.045;
    split(a); split(b);
    g.strokeStyle = 'rgba(235,235,245,0.9)';
    g.lineWidth = S*0.022;
    split(a); split(b);
    g.restore();
    OBSTACLE_GEM_CRACKED.img.src = c.toDataURL();
  } catch(e){
    OBSTACLE_GEM_CRACKED.img.src = OBSTACLE_GEM.img.src;
  }
};
OBSTACLE_GEM.img.src = 'assets/sprites/block_black.webp';

// The special brick: a pink block that the Build the Castle event collects.
// It is stored in the grid as its own sentinel, like the obstacle, so it
// rides gravity, conveyor shifts and exit ghosts with no extra tracking.
// Tapping it collects it (see pointerUp). It is also a wildcard in a swiped
// chain - it joins a chain of any colour - and a chain of 3+ with it in
// collects it too. It never forms or joins an automatic match, and a bomb
// leaves it be.
const SPECIAL = 'special';
const SPECIAL_GEM = {
  color: '#f0569a',
  glow: 'rgba(240,86,154,0.75)',
  img: new Image()
};
SPECIAL_GEM.img.src = 'assets/sprites/block_pink.webp';

// One pink brick is owed every 15,000 points while the castle wants them
// (8,000 until 2026-11-04, when Sebastian asked for them rarer).
const SPECIAL_SCORE_STEP = 15000;

// resolves any grid value (a real colour index, either obstacle state, or
// the special brick) to something drawGem/spawnClearEffect can use - the
// one place that needs to know these aren't real colours, so nothing
// downstream branches.
function gemFor(idx){
  if(idx === OBSTACLE) return OBSTACLE_GEM;
  if(idx === OBSTACLE_CRACKED) return OBSTACLE_GEM_CRACKED;
  if(idx === SPECIAL) return SPECIAL_GEM;
  return GEMS[idx];
}

// No obstacles before this score - an early run stays simple. Past it,
// every freshly generated cell has this independent chance of coming in as
// the obstacle instead, unless the slot immediately before it in the same
// generated line already is one, or the board is already at its cap.
// A run's coin payout: score divided by this. It used to be 2000, which
// paid 5 coins for a 10,000-point run - so runs contributed almost nothing
// next to the 100-coin daily and the 500-coin weekly, and the 1200-coin
// shop bundle was 240 average runs. Playing the game was the worst way to
// earn from it, which MONETIZATION.md flags as having to be fixed before
// any ad is tuned against these numbers.
//
// 250 makes a 25,000-point run pay 100 coins, the same as one daily. A
// 100,000 run pays 400, and a very good
// 285,000 run pays 1,140 - just under the bundle, so a career-best run
// nearly buys it. Linear on purpose; if the top end ever runs away, the
// shape is the thing to change, not this number.
const COINS_PER_POINT_DIVISOR = 250;

const OBSTACLE_UNLOCK_SCORE = 20000;
const OBSTACLE_CHANCE = 0.06;
// Hard ceiling on how much of the board can be locked at once. The rate
// above sets how fast they arrive; this bounds where that can end up, so a
// bad streak - or a player clearing fast enough to keep drawing fresh
// cells - can never wall the board off past the point of playing it.
const OBSTACLE_MAX_SHARE = 0.18;

// Three ways to play. 'scroll' is the original: the board rides a conveyor
// that turns as the score climbs. 'classic' holds the board still and
// refills cleared cells from the top - applyGravity already does that for
// both - and is otherwise the same run: same timer, power-ups and
// obstacles. 'dash' (Daily Dash, started from the Events tab) is classic
// against a fixed DASH_SECONDS clock that matches never refill, shown as
// digits instead of the bar. Each mode keeps its own best, since they are
// different games and one would otherwise take over the shared number.
let gameMode = 'scroll';
const BEST_KEYS = { scroll: 'cascadeConnectBest', classic: 'cascadeClassicBest', dash: 'cascadeDashBest' };
const bests = {};
const DASH_SECONDS = 60;

// classic and dash share the still board; only scroll moves
function stillBoard(){ return gameMode !== 'scroll'; }

let grid, nextLine, scrollOffset, scrollSpeed, baseScrollSpeed;
let nextLineDiagRow, nextLineDiagCol; // the two preview arms used while scrolling diagonally

// Purely visual, so fruit slides smoothly through the canvas's extra MARGIN:
//  - nextLine2 / nextLineDiagRow2 queue one line behind the preview line, so
//    a new line starts beyond the visible edge instead of popping in inside it
//  - exitGhosts keep drawing gems that just left the grid until they slide out
//    of view, instead of vanishing the moment the grid shifts
let nextLine2, nextLineDiagRow2;
// Scrolling sideways, the canvas still shows MARGIN of space above and below
// the grid, and nothing lives there: every gem is on a real row. These are
// two extra decorative rows (just above row 0, just below the last row) that
// ride the conveyor with the board, plus the one gem of each waiting to
// slide in. They are never part of `grid`, so they can't be tapped or matched.
let marginTop, marginBottom, nextMarginTop, nextMarginBottom;
let exitGhosts = [];
let scrollDirection; // 'up' | 'down' | 'left' | 'right' - which way the conveyor currently moves
let directionChanging, pendingDirection, directionQueue, flashOn, flashTimer, flashCyclesDone;
let nextDirectionScore; // next score total that triggers a random direction change
let residualDir, residualAmount, residualStart, residualElapsed; // decaying "leftover" offset on the OLD axis, blended with the new axis for a diagonal transition instead of a snap
let score, best, coins, running, path, dragging, lastTickTime, speedTimer;
let nextSpecialScore, specialsOwed; // the next special-brick roll, and wins waiting for a cell
let timerDuration, timeLeft, baseTimerDuration;
let timerFrozen = false;
let paused = false;
// Records travel with their cells through gravity, conveyor shifts and swaps.
const specialArrivals = new Set();
let pinkIntro = null;
const pinkOverlay = document.getElementById('pinkIntro');
const pinkSpot = document.getElementById('pinkSpot');
const pinkHand = document.getElementById('pinkHand');
const pinkTip = document.getElementById('pinkTip');
let tutorial = null;
const ftue = document.getElementById('ftue');
const ftueHand = ftue.querySelector('.ftue-hand');
let animationFrame, scoreCountTimer;
// What this run did, for the results screen: bricks cleared by any means,
// the longest dragged chain, and pink bricks collected.
const runStats = { cleared: 0, longest: 0, pink: 0 };
let resultTimers = [];   // the results screen's staged reveal
let resultLanded = null; // finishes the reveal at once (tap to skip)
let resultGeneration = 0; // bumps whenever the results screen is reset or left
let flyingCoins = [];     // their animations, cancelled with the screen
let continueCost = 200;
// video continues used this run; capped so a run (and its best / weekly score) can't be stretched without end
let adContinues = 0;
const AD_CONTINUES_MAX = 2;
let popupGeneration = 0, resumePending = false, adPending = false;
let runBest = 0, newBestShown = false, newBestTimeout;
let cascadeDelays = [];
let cascadeWave = 0;      // waves in the current cascade, for its rising pitch
let lastWholeSecond = 0;  // the clock's last whole second, for the low-time ticks
let freezeSecondsLeft = 0;
let bombPending = null; // { r, c, fuse } while a dropped bomb is ticking down to explosion
const BOMB_FUSE_TIME = 1.1;   // seconds before it explodes
const BOMB_RADIUS = 4;        // Chebyshev ("king move") radius cleared on explosion
const BOMB_ICON = new Image(); // drawn on the cell while the fuse burns
BOMB_ICON.src = 'assets/powerup_bomb.webp';

// power-up inventory: every player starts with 3 free uses of each.
// Once a power-up's free charges run out, using it again costs coins.
function loadCharges(key){
  try{
    const raw = localStorage.getItem(key);
    return raw === null ? 3 : Number(raw); // null = never played before -> starting allocation of 3
  }catch(e){ return 3; }
}
let freezeCharges = loadCharges('cascadeConnectFreezeCharges');
let bombCharges = loadCharges('cascadeConnectBombCharges');
let dropAnim; // keyed "r,c" -> { distance, elapsed, duration }
let particles; // sparkle burst particles shown when gems clear
// Game feel (round 8): pops, floating score, shake, landing squash.
// ?feel=0 turns it off, for the before/after mock-up only.
const FEEL = !(typeof location !== 'undefined' && /[?&]feel=0\b/.test(location.search));
let pops = [];      // cleared bricks bursting in turn along the chain
let floaters = [];  // "+120" and praise words rising off the board
let landAnim = {};  // "r,c" -> seconds since the brick landed (squash)
let trauma = 0;     // screen shake, 0..1, squared when applied
let debris = [];    // bomb bricks flying off the board
let blast = null;   // { x, y, t } the bomb's shockwave; nearby bricks get shoved
let hitStopUntil = 0; // the board holds still for a beat when the bomb goes off
let introUntil = 0, introGo = false; // the board filling at the start of a run
let timeUp = null;  // { at, stamped, done } the grey-out between the clock hitting 0 and the popup
let lastInputAt = 0, hint = null; // the hint glow after 5s without a move
const CAN_FILTER = typeof CanvasRenderingContext2D !== 'undefined' && 'filter' in CanvasRenderingContext2D.prototype;
let swapAnim; // keyed "r,c" -> { dx, dy, elapsed, duration }
let pendingSwaps; // swaps awaiting resolution once their slide animation finishes
let swapTarget; // cell currently being dragged onto for a one-step swap
let boardGeneration; // bumped every scroll-shift so stale swap timeouts can bail out
let comboGroupCount; // how many distinct groups have cleared so far in the current combo (chain -> cascades), for escalating sparkle size
let currentDifficulty; // 'easy' | 'normal' | 'hard'
let scoreSpeedThresholds, nextScoreSpeedIndex, scrollSpeedCapMult;

const DIFFICULTIES = {
  easy: {
    label: 'Easy',
    startScrollDivisor: 6.5, // 6.5s/cell start (baseScrollSpeed = CELL / this)
    scrollGrowth: 1.15,
    scrollCapMult: 6.5/1.8, // 6.5s/cell start / this = 1.8s/cell cap
    timerStart: 14,
    timerFloor: 14,
    timerDecay: 1.0,
    rampIntervalMs: 12000,
    scoreSpeedThresholds: [
      { score: 250000, secPerCell: 0.6 }
    ]
  },
  normal: {
    label: 'Normal',
    startScrollDivisor: 5,   // 5.0s/cell start
    scrollGrowth: 1.35,
    scrollCapMult: 5/0.55, // 5s/cell start / this = 0.55s/cell cap
    timerStart: 14,
    timerFloor: 6,
    timerDecay: 0.97,
    rampIntervalMs: 12000,
    scoreSpeedThresholds: [
      { score: 100000, secPerCell: 0.35 },
      { score: 250000, secPerCell: 0.25 }
    ]
  },
  hard: {
    label: 'Hard',
    startScrollDivisor: 2,   // 2.0s/cell start
    scrollGrowth: 1.35,
    scrollCapMult: 20/3,     // 2.0s/cell start / (20/3) = 0.3s/cell cap
    timerStart: 10,
    timerFloor: 4,
    timerDecay: 0.95,
    rampIntervalMs: 12000,
    // score milestones that immediately snap the speed faster, on top of
    // (and overriding) the normal time-based ramp/cap above
    scoreSpeedThresholds: [
      { score: 100000, secPerCell: 0.2 },
      { score: 250000, secPerCell: 0.1 }
    ]
  }
};

// every this many points, the conveyor's scroll direction randomly
// changes (never repeating the direction it's already going)
const DIRECTION_CHANGE_SCORE_INTERVAL = 5000;
const DIAG = Math.SQRT1_2; // 1/sqrt(2) - keeps diagonal scroll speed visually consistent with orthogonal
const ORTHOGONAL_DIRECTIONS = ['up', 'down', 'left', 'right'];
const DIAGONAL_DIRECTIONS = ['ne', 'nw', 'se', 'sw']; // hard mode only

const FLASH_PHASE_SECONDS = 0.18; // duration of each on/off phase of the warning flash
const FLASH_CYCLES_REQUIRED = 3;  // flash on+off this many times before switching
const RESIDUAL_BLEND_SECONDS = 0.3; // how long the old direction's leftover motion takes to fade out

const scoreVal = document.getElementById('scoreVal');
const bestVal = document.getElementById('bestVal');
// Every number the HUD prints goes through this, or one of them starts
// showing 48250 beside another's 48,250. That mismatch is exactly what
// turned up the first time only BEST was formatted.
const fmt = (n) => Number(n).toLocaleString();
// The purse chips: full with commas up to 9,999,999, then 12.3M / 1.2B so a
// huge balance never spills out of the chip.
const fmtCoins = (n) => {
  n = Number(n) || 0;
  if(n < 1e7) return n.toLocaleString();
  const [d, u] = n < 1e9 ? [1e6, 'M'] : [1e9, 'B'];
  return (Math.floor(n / d * 10) / 10).toFixed(1).replace(/\.0$/, '') + u;
};
const finalScore = document.getElementById('finalScore');
const timerFill = document.getElementById('timerFill');
const dashClock = document.getElementById('dashClock');
const dashClockTime = document.getElementById('dashClockTime');
const timerFreezeOverlay = document.getElementById('timerFreezeOverlay');
const freezeFrost = document.getElementById('freezeFrost');
const freezeBtn = document.getElementById('freezeBtn');
const freezeLabel = document.getElementById('freezeLabel');
const bombBtn = document.getElementById('bombBtn');
const bombLabel = document.getElementById('bombLabel');
const diffVal = document.getElementById('diffVal');
const homeScreen = document.getElementById('homeScreen');
const gameScreen = document.getElementById('gameScreen');
const timerContainer = document.getElementById('timerContainer');
const resultScreen = document.getElementById('resultScreen');
const playToggleBtn = document.getElementById('playToggleBtn');
const homeArtImg = document.getElementById('homeArtImg');
const difficultyPanel = document.getElementById('difficultyPanel');
const confettiContainer = document.getElementById('confettiContainer');
const coinBadgeAmount = document.getElementById('coinBadgeAmount');
const boardWrapEl = document.getElementById('boardWrap');

let reduceMotion = false;


homeArtImg.src = "assets/home_bg.webp";
