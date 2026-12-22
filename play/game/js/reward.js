/*
 * Reward moments (approved from mockups/round5-reward-popups.html,
 * 2026-11-05). They replace the plain message bar for anything you get:
 *
 *   Reward.show(items)        dim + gold rays + "YOU GOT!" + item tiles that
 *                             then fly to the purse. Tap to skip. Returns a
 *                             promise that settles when it has gone.
 *   Reward.mystery(items)     the same, after a chest wobbles and bursts.
 *   Reward.need(btn, missing) "Need N more" bubble under a price button.
 *   Reward.tip(btn, title, line) the same bubble over a button, any words.
 *   Reward.castle(n, total, from, done)
 *                             in a run: the pink brick flies from `from`
 *                             (client point) into a castle chip at the top.
 *
 * items: [{ kind: 'coins'|'freeze'|'bomb', qty }]. Everything is built inside
 * .stage, so it scales with the game; client points are converted to stage px.
 * Pure presentation: the caller has already granted what is shown.
 */
(function(){

  const ICON = {
    coins: 'assets/coin_star.webp',   // a coin, so coins never look like a chest
    freeze: 'assets/powerup_freeze.webp',
    bomb: 'assets/powerup_bomb.webp',
  };
  const still = () => Game.reduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const stage = () => document.querySelector('.stage');

  // a client point -> the stage's own unscaled px
  function toStage(x, y){
    const st = stage(), r = st.getBoundingClientRect(), k = r.width / st.offsetWidth || 1;
    return { x: (x - r.left) / k, y: (y - r.top) / k };
  }
  function centerOf(el){
    const r = el.getBoundingClientRect();
    return toStage(r.left + r.width / 2, r.top + r.height / 2);
  }
  const el = (tag, cls, html) => { const e = document.createElement(tag); e.className = cls; if(html) e.innerHTML = html; return e; };
  const fmt = n => Number(n).toLocaleString();

  // the tile's number, tagged with its length so a big one shrinks to fit
  function label(it){
    const t = it.kind === 'coins' ? '+' + fmt(it.qty) : 'x' + fmt(it.qty);
    const name = { coins: 'COINS', freeze: it.qty === 1 ? 'FREEZE' : 'FREEZES', bomb: it.qty === 1 ? 'BOMB' : 'BOMBS' }[it.kind];
    return '<b data-len="' + t.length + '">' + t + '</b><i class="rw-cap">' + name + '</i>';
  }

  let queue = Promise.resolve();

  /* ---------- 2 and 3: YOU GOT! / MYSTERY! ---------- */

  function reveal(items, mystery){
    const run = () => new Promise(resolve => {
      const host = el('div', 'rw' + (mystery ? ' rw-mystery' : '') + (still() ? ' rw-still' : ''));
      host.setAttribute('role', 'dialog');
      host.setAttribute('aria-label', (mystery ? 'Mystery chest: ' : 'You got ') +
        items.map(i => fmt(i.qty) + ' ' + i.kind).join(', '));
      host.innerHTML = '<div class="rw-rays"></div>' +
        (mystery ? '<img class="rw-chest" src="assets/chest_gold.webp" alt=""><div class="rw-flash"></div>' : '') +
        '<div class="rw-title">' + (mystery ? 'MYSTERY!' : 'YOU GOT!') + '</div>' +
        '<div class="rw-items">' + items.map((it, i) =>
          '<div class="rw-tile" style="--i:' + i + '" data-kind="' + it.kind + '">' +
          '<img src="' + ICON[it.kind] + '" alt="">' + label(it) + '</div>').join('') +
        '</div><div class="rw-tap">Tap to collect</div>';
      stage().appendChild(host);
      if(Game.playSound) Game.playSound(mystery ? 'cascade' : 'pinkCollect');

      let done = false, timers = [];
      const later = (ms, fn) => timers.push(setTimeout(fn, ms));
      const finish = () => {
        if(done) return;
        done = true;
        timers.forEach(clearTimeout);
        // tiles fly to where they live: coins to the purse chip, boosters up
        const chip = document.querySelector('.chip .chip-icon');
        const to = chip && chip.getClientRects().length ? centerOf(chip) : { x: 60, y: 30 };
        host.classList.add('rw-out');
        if(!still()) host.querySelectorAll('.rw-tile').forEach(t => {
          const from = centerOf(t);
          t.style.setProperty('--fx', (to.x - from.x) + 'px');
          t.style.setProperty('--fy', (to.y - from.y) + 'px');
        });
        setTimeout(() => {
          const purse = chip && chip.closest('.chip');
          if(purse){ purse.classList.remove('rw-bump'); void purse.offsetWidth; purse.classList.add('rw-bump'); }
          host.remove();
          UI.changed();
          resolve();
        }, still() ? 120 : 420);
      };
      host.addEventListener('click', () => { if(host.classList.contains('rw-ready') || still()) finish(); });
      // mystery waits for the chest to burst before the items count as shown
      const shown = still() ? 0 : mystery ? 1500 : 500;
      later(shown, () => host.classList.add('rw-ready'));
      later(shown + 1300, finish);
      if(mystery && !still()) later(1350, () => { if(Game.playSound) Game.playSound('chainBig'); UI.buzz(30); });
    });
    queue = queue.then(run, run);
    return queue;
  }

  /* ---------- 4: not enough coins ---------- */

  let needEl = null, needTimer = 0;
  function need(btn, missing){
    bubble(btn, '<div class="rw-need-t">Need <img src="assets/coin_star.webp" alt="">' +
      fmt(missing) + ' more</div><p>Play a run or grab the Free Gift!</p>', false);
  }
  // the same red bubble, any words; `above` puts it over the button (the
  // in-run boosters sit at the bottom of the screen)
  function tip(btn, title, line){
    bubble(btn, '<div class="rw-need-t">' + title + '</div><p>' + line + '</p>', true);
  }
  function bubble(btn, html, above){
    if(needEl){ needEl.remove(); clearTimeout(needTimer); }
    btn.classList.remove('rw-shake'); void btn.offsetWidth; btn.classList.add('rw-shake');
    UI.buzz(14);
    const r = btn.getBoundingClientRect();
    const p = toStage(r.left + r.width / 2, above ? r.top : r.bottom);
    needEl = el('div', 'rw-need' + (above ? ' above' : ''), html);
    const w = stage().offsetWidth;
    needEl.style.left = Math.max(142, Math.min(w - 142, p.x)) + 'px';   // the bubble is 260 wide
    needEl.style.setProperty('--tip', (p.x - Math.max(142, Math.min(w - 142, p.x))) + 'px');
    if(above) needEl.style.bottom = (stage().offsetHeight - p.y + 14) + 'px';
    else needEl.style.top = (p.y + 12) + 'px';
    stage().appendChild(needEl);
    const gone = needEl;
    const close = () => { gone.classList.add('out'); setTimeout(() => gone.remove(), 200); document.removeEventListener('pointerdown', close, true); };
    needTimer = setTimeout(close, 2200);
    setTimeout(() => document.addEventListener('pointerdown', close, true), 0);
  }

  /* ---------- 1: the pink brick, in a run ---------- */

  let chip = null, chipTimer = 0;
  function place(){
    const purse = document.getElementById('coinBadge'), exit = document.getElementById('exitBtn');
    if(!purse || !exit || !purse.getClientRects().length || !exit.getClientRects().length) return;
    const a = purse.getBoundingClientRect(), b = exit.getBoundingClientRect();
    const left = toStage(a.right, a.top + a.height / 2), right = toStage(b.left, b.top + b.height / 2);
    const gap = right.x - left.x - 16;
    chip.style.left = ((left.x + right.x) / 2) + 'px';
    chip.style.top = (left.y - 22) + 'px';
    chip.style.setProperty('--fit', Math.min(1, gap / (chip.offsetWidth || 200)).toFixed(3));
  }
  function castle(count, total, from, complete){
    if(!chip){
      chip = el('div', 'rw-castle', '<img src="assets/rail_castle.webp" alt=""><b></b><span class="rw-bar"><i></i></span><em>+1</em>');
      stage().appendChild(chip);
    }
    const before = Math.max(0, count - 1);
    chip.querySelector('i').style.width = (before / total * 100) + '%';
    chip.querySelector('b').textContent = complete ? 'Castle complete!' : before + '/' + total;
    chip.classList.toggle('gold', !!complete);
    // Top middle, in the row above the score: centred in the free gap between
    // the coin badge and the pause X, and shrunk if that gap is narrow, so it
    // covers nothing (asked for 2026-11-05). After the text, which sets its width.
    place();
    chip.classList.remove('show', 'plus'); void chip.offsetWidth; chip.classList.add('show');
    clearTimeout(chipTimer);

    const land = () => {
      chip.querySelector('i').style.width = (count / total * 100) + '%';
      if(!complete) chip.querySelector('b').textContent = count + '/' + total;
      chip.classList.add('plus');
    };
    if(from && !still()){
      const a = toStage(from.x, from.y), b = centerOf(chip.querySelector('img'));
      const brick = el('img', 'rw-brick');
      brick.src = 'assets/castle_brick.webp';
      brick.style.left = a.x + 'px'; brick.style.top = a.y + 'px';
      stage().appendChild(brick);
      const anim = brick.animate([
        { transform: 'translate(-50%,-50%) scale(1.35)', opacity: 1 },
        { transform: 'translate(-50%,-50%) scale(1.1)', offset: .2 },
        { transform: 'translate(calc(-50% + ' + (b.x - a.x) + 'px), calc(-50% + ' + (b.y - a.y) + 'px)) scale(.45)', opacity: 1 },
      ], { duration: 650, easing: 'cubic-bezier(.5,0,.6,1)' });
      const end = () => { brick.remove(); land(); };
      anim.onfinish = end;
      setTimeout(() => { if(brick.isConnected) end(); }, 900);   // frames can stall
    } else land();
    chipTimer = setTimeout(() => {
      chip.classList.remove('show');
      // gone from the page once it has faded, so nothing can linger on Home
      const was = chip;
      chipTimer = setTimeout(() => { if(chip === was){ was.remove(); chip = null; } }, 400);
    }, complete ? 2600 : 1900);
  }

  window.Reward = {
    show: items => reveal(items, false),
    mystery: items => reveal(items, true),
    need,
    tip,
    castle,
  };

})();
