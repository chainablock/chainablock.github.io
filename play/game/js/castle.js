/*
 * Build the Castle: a picture hidden under 20 locked squares, 4 across and
 * 5 down. Each special brick collected unlocks one square, in a random
 * order, until the whole picture shows.
 *
 * Special bricks are pink blocks the game drops onto the board (one every
 * 15,000 points, in any mode - see SPECIAL in game.js). Collecting one fires
 * Game.hooks.onSpecialBrick, which this file claims.
 *
 * Finishing a castle earns a Super Chest (on request, 2026-11-04). Until it
 * is opened no more pink bricks drop; opening it pays a fixed prize and
 * starts the next castle from LIBRARY, which loops back to the first after
 * the last while the castle number keeps counting.
 */
(function(){

  const $ = UI.$;

  const COLS = 4, ROWS = 5, TOTAL = COLS * ROWS;
  const OPEN_KEY = 'cabCastleOpen';   // the unlocked squares, in the order they opened
  const NO_KEY = 'cabCastleNo';       // which castle this is, counting from 1, never wrapping
  const CHEST_KEY = 'cabCastleChest'; // '1' while a finished castle's Super Chest is unopened

  // Every picture is 4:5 (the grid's shape). Add more by appending here.
  const LIBRARY = [
    { img: 'assets/castle_puzzle.webp', name: 'Rainbow Kingdom' },
    { img: 'assets/castle_02.webp', name: 'Ice Palace' },
    { img: 'assets/castle_03.webp', name: 'Desert Fortress' },
    { img: 'assets/castle_04.webp', name: 'Candy Castle' },
    { img: 'assets/castle_05.webp', name: 'Pirate Fortress' },
    { img: 'assets/castle_06.webp', name: 'Sky Castle' },
    { img: 'assets/castle_07.webp', name: 'Jungle Temple' },
  ];
  // The Super Chest always holds this, so it can be shown before it opens.
  const PRIZE = { coins: 2000, freeze: 3, bombs: 3 };

  const read = k => { try{ return localStorage.getItem(k); }catch(e){ return null; } };
  const write = (k, v) => { try{ localStorage.setItem(k, v); }catch(e){} };
  let castleNo = Math.max(1, parseInt(read(NO_KEY), 10) || 1);
  let chestWaiting = read(CHEST_KEY) === '1';
  const castleAt = no => LIBRARY[(no - 1) % LIBRARY.length];

  // A list rather than a count, so the same squares stay open from one
  // launch to the next instead of being re-rolled.
  function readOpen(){
    try{
      const list = JSON.parse(localStorage.getItem(OPEN_KEY));
      if(Array.isArray(list)) return list.filter(i => Number.isInteger(i) && i >= 0 && i < TOTAL);
    }catch(e){}
    return [];
  }
  function writeOpen(list){
    try{ localStorage.setItem(OPEN_KEY, JSON.stringify(list)); }catch(e){}
  }

  let open = readOpen();
  // A castle finished before chests existed has every square open and no
  // chest flag at all: it gets its chest, or pink bricks would never resume
  // (found by Codex review).
  if(open.length === TOTAL && read(CHEST_KEY) === null){ chestWaiting = true; write(CHEST_KEY, '1'); }

  // A chest claim is written down whole before anything is paid, then
  // crossed out once it is. One left over means the app closed half way,
  // so it is finished here - to absolute totals, so it can never pay twice.
  const CLAIM_KEY = 'cabChestClaim';
  function settleClaim(){
    let claim = null;
    try{ claim = JSON.parse(read(CLAIM_KEY)); }catch(e){}
    if(!claim) return;
    Game.coins = Math.max(Game.coins, claim.coins);
    Game.freezeCharges = Math.max(Game.freezeCharges, claim.freeze);
    Game.bombCharges = Math.max(Game.bombCharges, claim.bombs);
    // closed between the prize and the next castle: finish that too, or the
    // same chest would still be there to collect again
    if(claim.no > castleNo){
      castleNo = claim.no; open = []; chestWaiting = false;
      writeOpen(open); write(NO_KEY, String(castleNo)); write(CHEST_KEY, '0');
    }
    try{ localStorage.removeItem(CLAIM_KEY); }catch(e){}
  }
  settleClaim();
  let justOpened = -1; // the square to play the unlock animation on, once

  const grid = $('castleGrid');

  function render(){
    const set = new Set(open);
    let html = '';
    for(let i=0;i<TOTAL;i++){
      const c = i % COLS, r = Math.floor(i / COLS);
      const cls = 'cz-tile' + (set.has(i) ? ' is-open' : '') + (i === justOpened ? ' just' : '');
      // the picture is set inline so its path resolves against the page,
      // whichever castle of the library is up
      const pic = set.has(i) ? ';background-image:url(' + castleAt(castleNo).img + ')' : '';
      html += '<div class="' + cls + '" style="--c:' + c + ';--r:' + r + pic + '"></div>';
    }
    grid.innerHTML = html;
    grid.setAttribute('aria-label', 'Castle picture, ' + open.length + ' of ' + TOTAL + ' squares unlocked');
    justOpened = -1;

    const pct = open.length / TOTAL * 100;
    $('castleFill').style.width = pct + '%';
    $('castleCount').textContent = open.length + ' / ' + TOTAL;
    $('castleCardFill').style.width = pct + '%';
    $('castleCardCount').textContent = open.length + '/' + TOTAL;
    const castle = castleAt(castleNo);
    $('castleScreen').classList.toggle('is-done', open.length === TOTAL);
    grid.style.backgroundImage = open.length === TOTAL ? 'url(' + castle.img + ')' : '';
    $('castleSub').textContent = 'Castle ' + castleNo + ': ' + castle.name;
    $('castleChestBtn').hidden = !chestWaiting;
    renderShelf();
  }

  // My Castles: every picture in the library - built ones ticked, the one
  // being built ringed, the rest still a mystery. Once the library has gone
  // round once, every picture has been built at least once.
  function renderShelf(){
    const built = castleNo - 1 + (chestWaiting ? 1 : 0);   // finished castles so far
    $('castleShelf').innerHTML = LIBRARY.map((c, i) => {
      const done = built > i || (built >= LIBRARY.length);
      const now = !chestWaiting && (castleNo - 1) % LIBRARY.length === i;
      const state = now ? 'now' : done ? 'done' : 'lock';
      return '<div class="cz-book ' + state + '"><i style="background-image:url(' + c.img + ')"></i>' +
             (state === 'lock' ? '???' : c.name) + '</div>';
    }).join('');
  }

  // One special brick: opens a random square that is still locked. Returns
  // false once the picture is complete, so the caller can tell.
  function collect(){
    const set = new Set(open);
    const locked = [];
    for(let i=0;i<TOTAL;i++) if(!set.has(i)) locked.push(i);
    if(!locked.length) return false;
    justOpened = locked[Math.floor(Math.random() * locked.length)];
    open.push(justOpened);
    writeOpen(open);
    render();
    return true;
  }

  // These two hooks hold one function each and this file is their only
  // claimant (see the hooks table in ARCHITECTURE.md).
  Game.hooks.onSpecialBrick = (at) => {
    if(chestWaiting || !collect()) return;
    UI.buzz(30);
    if(open.length === TOTAL){
      chestWaiting = true;
      write(CHEST_KEY, '1');
      render();
      // never in the middle of a run: it waits for the results screen
      if(document.body.classList.contains('in-game')) Reward.castle(TOTAL, TOTAL, at, true);
      else showChest();
    } else {
      Reward.castle(open.length, TOTAL, at, false);
    }
  };
  Game.hooks.wantsSpecialBricks = () => !chestWaiting && open.length < TOTAL;

  /* ---------- the Super Chest ---------- */

  const sc = $('superChest');
  const still = () => Game.reduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let scTimers = [];
  let inerted = [];   // what showChest made inert, to give back on close
  let flying = [];    // the coin animations, cancelled on close
  const later = (ms, fn) => scTimers.push(setTimeout(fn, still() ? 0 : ms));

  function stage(name){ sc.dataset.stage = name; }

  function confetti(){
    const box = $('scConfetti');
    box.innerHTML = '';
    if(still()) return;
    const colours = ['#ff5d8f','#ffd52e','#4a8bd8','#74b93f','#f28a1e','#a545bd'];
    for(let i = 0; i < 70; i++){
      const p = document.createElement('i');
      p.style.left = Math.random() * 100 + '%';
      p.style.background = colours[i % colours.length];
      p.style.animationDuration = (1.6 + Math.random() * 1.6) + 's';
      p.style.animationDelay = (Math.random() * .5) + 's';
      box.appendChild(p);
    }
    later(3800, () => { box.innerHTML = ''; });
  }

  // 1: the finished picture glows and the chest drops in, shaking until tapped
  function showChest(){
    if(!chestWaiting || !sc.hidden) return;
    scTimers.forEach(clearTimeout); scTimers = [];
    const castle = castleAt(castleNo);
    $('scTitle').textContent = 'Castle complete!';
    $('scPic').style.backgroundImage = 'url(' + castle.img + ')';
    $('scChest').src = 'assets/super_chest_closed.webp';
    $('scChest').classList.remove('open', 'pop');
    $('scLoot').querySelectorAll('.sc-loot-item').forEach(el => el.classList.remove('in'));
    $('scCoins').textContent = Game.coins.toLocaleString();
    stage('complete');
    sc.hidden = false;
    // everything else on the stage goes inert, so no tap or Tab reaches it
    inerted = [...document.querySelector('.stage').children].filter(el => el !== sc && !el.inert);
    inerted.forEach(el => { el.inert = true; });
    confetti();
    UI.buzz(40);
    $('scPrizeCoins').textContent = PRIZE.coins.toLocaleString();
    $('scPrizeFreeze').textContent = '×' + PRIZE.freeze;
    $('scPrizeBombs').textContent = '×' + PRIZE.bombs;
    $('scChestBtn').focus();
  }

  // 2: the chest bursts open and the prize pops out
  function openChest(){
    if(sc.dataset.stage !== 'complete') return;
    stage('open');
    UI.buzz(40);
    const chest = $('scChest');
    chest.src = 'assets/super_chest_open.webp';
    chest.classList.add('open');
    void chest.offsetWidth; chest.classList.add('pop');
    $('scFlash').classList.remove('go'); void $('scFlash').offsetWidth; $('scFlash').classList.add('go');
    confetti();
    $('scLoot').querySelectorAll('.sc-loot-item').forEach((el, i) => later(300 + i * 220, () => el.classList.add('in')));
    later(1000, () => { stage('loot'); $('scCollect').focus(); });
  }

  // 3: collect - paid and saved first, then the show - and the next castle
  function collectChest(){
    if(sc.dataset.stage !== 'loot' || !chestWaiting) return;
    const before = Game.coins;
    write(CLAIM_KEY, JSON.stringify({
      coins: before + PRIZE.coins,
      freeze: Game.freezeCharges + PRIZE.freeze,
      bombs: Game.bombCharges + PRIZE.bombs,
      no: castleNo + 1,
    }));
    chestWaiting = false;
    castleNo++;
    open = [];
    writeOpen(open);
    write(NO_KEY, String(castleNo));
    write(CHEST_KEY, '0');
    settleClaim();
    render();
    UI.changed();
    UI.buzz(22);
    stage('paying');
    flyCoins(before, Game.coins, () => {
      const next = castleAt(castleNo);
      $('scTitle').textContent = 'Castle ' + castleNo + ': ' + next.name;
      $('scNextPic').style.backgroundImage = 'url(' + next.img + ')';
      stage('next');
      $('scBuild').focus();
      later(900, () => { if(window.Review) Review.maybeAsk(); });   // a castle finished and paid: maybe ask for a rating
    });
  }

  function flyCoins(from, to, done){
    const counter = $('scCoins');
    const src = $('scLoot').querySelector('img');
    const dst = $('scPurse').querySelector('img');
    const stageEl = document.querySelector('.stage');
    if(still() || !src || !dst || !stageEl || typeof src.animate !== 'function'){
      counter.textContent = to.toLocaleString();
      later(300, done);
      return;
    }
    const sr = stageEl.getBoundingClientRect(), k = sr.width / stageEl.offsetWidth;
    const a = src.getBoundingClientRect(), b = dst.getBoundingClientRect();
    const n = 10;
    let landed = 0;
    for(let i = 0; i < n; i++){
      const c = document.createElement('img');
      c.src = 'assets/coin_star.webp'; c.alt = ''; c.className = 'sc-fly';
      c.style.left = ((a.left - sr.left) / k + 15) + 'px';
      c.style.top = ((a.top - sr.top) / k + 15) + 'px';
      stageEl.appendChild(c);
      const anim = c.animate([
        { transform: 'translate(0,0)', opacity: 0 },
        { transform: `translate(${Math.random()*120-60}px,-80px) scale(1.2)`, opacity: 1, offset: .35 },
        { transform: `translate(${(b.left - a.left) / k - 15}px,${(b.top - a.top) / k - 15}px) scale(.8)`, opacity: 1 },
      ], { duration: 650, delay: i * 50, fill: 'both', easing: 'cubic-bezier(.4,0,.6,1)' });
      flying.push({ el: c, anim });
      anim.onfinish = () => {
        c.remove();
        landed++;
        counter.textContent = Math.round(from + (to - from) * landed / n).toLocaleString();
      };
    }
    // the flow moves on on a clock, not on the animations, so it can never stall
    later(n * 50 + 650 + 500, () => { counter.textContent = to.toLocaleString(); done(); });
  }

  function closeChest(){
    sc.hidden = true;
    scTimers.forEach(clearTimeout); scTimers = [];
    flying.forEach(({ el, anim }) => { anim.onfinish = null; anim.cancel(); el.remove(); });
    flying = [];
    inerted.forEach(el => { el.inert = false; });
    inerted = [];
    stage('');
  }

  $('scChestBtn').addEventListener('click', openChest);
  $('scCollect').addEventListener('click', collectChest);
  $('scBuild').addEventListener('click', closeChest);
  $('castleChestBtn').addEventListener('click', showChest);

  // A waiting chest shows itself at the next calm moment: the results screen
  // once its reveal is done, or straight away outside a run.
  new MutationObserver(() => {
    if(chestWaiting && document.getElementById('resultScreen').classList.contains('show'))
      later(2600, () => { if(document.getElementById('resultScreen').classList.contains('show')) showChest(); });
  }).observe(document.getElementById('resultScreen'), { attributes: true, attributeFilter: ['class'] });
  if(chestWaiting) setTimeout(() => { if(!document.body.classList.contains('in-game')) showChest(); }, 900);

  function openBoard(){ Nav.go('castleScreen'); }

  // The whole card opens the board, not only its button - it is one big
  // obvious target on a phone.
  $('castleCard').addEventListener('click', openBoard);
  $('castleBackBtn').addEventListener('click', () => Nav.go('eventsScreen'));

  render();

  // Settings' "Erase all" locks every square again.
  function reset(){
    open = [];
    writeOpen(open);
    castleNo = 1; write(NO_KEY, '1');
    chestWaiting = false; write(CHEST_KEY, '0');
    closeChest();
    render();
  }

  window.Castle = {
    collect, reset,
    get count(){ return open.length; },
    get number(){ return castleNo; },
    get chestWaiting(){ return chestWaiting; },
    total: TOTAL,
    library: LIBRARY,
    prize: PRIZE,
  };

})();
