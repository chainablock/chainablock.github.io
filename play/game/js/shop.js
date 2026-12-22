/*
 * Shop tab: spends real coins on real power-up charges.
 *
 * Purchases go through Game's accessors, so they move the same counters the
 * board reads mid-run. There is no shop-side copy of the balance to drift.
 */
(function(){

  const $ = UI.$;

  // Buying in bulk is cheaper per charge than the in-run price the game
  // charges (150 freeze / 200 bomb), which is the only reason to come here.
  //
  // These prices, the pack sizes and the bundle's "saves 350" are PAINTED
  // into the shop art (assets/shop_*.png, cut from the mockup). Change one
  // here and the picture will lie - it has to be re-cut or re-painted too.
  // (The coin packs' amounts are painted too, but they have no value here: they
  // grant nothing yet, since a coin pack needs store billing.)
  const FREEZE_PACK = { count: 3, price: 400 };
  const BOMB_PACK   = { count: 3, price: 550 };

  // Five of each bought separately is 1550; the discount is the whole point
  // of the bundle existing, and the card states the saving outright. Coins
  // only: gems are gone until store billing exists (2026-11-05).
  const BUNDLE = { freeze: 5, bombs: 5, price: 1200 };

  function sync(){
    const fo = $('shopFreezeOwned'); if(fo) fo.textContent = Game.freezeCharges;
    const bo = $('shopBombOwned');   if(bo) bo.textContent = Game.bombCharges;
    // can't afford it -> the button greys (css: .shop-buy:disabled)
    const fb = $('buyFreezeBtn');    if(fb) fb.classList.toggle('poor', Game.coins < FREEZE_PACK.price);
    const bb = $('buyBombBtn');      if(bb) bb.classList.toggle('poor', Game.coins < BOMB_PACK.price);
    const ub = $('buyBundleBtn');    if(ub) ub.classList.toggle('poor', Game.coins < BUNDLE.price);
    paintGift();
    paintDeals();
    paintAdBoost();
  }

  /*
   * The shop is one scrolling page - Boosters, Coins, Gems, top to bottom.
   * The + on a currency chip opens it scrolled to the section that chip is
   * about, which is the only reason to press it. The chips live in the
   * frame's purse, so this works from whichever tab you were on.
   */
  function showCategory(cat){
    const screen = $('shopScreen');
    const section = screen.querySelector('.shop-cat[data-cat="' + cat + '"]');
    if(!section) return;
    // The tab is the scroller and the section's offsetParent, so offsetTop
    // is already in its scroll units - a screen rect would not be: the stage
    // is scaled by --k, so screen pixels and scroll pixels differ.
    // The purse floats over the top of the page, and the tab's top padding
    // is the room kept for it - so land the section just under the purse,
    // not under the purse at the very top of the scroller.
    const under = parseFloat(getComputedStyle(screen).paddingTop) || 0;
    screen.scrollTo({ top: Math.max(0, section.offsetTop - under - 8), behavior: 'smooth' });
  }

  document.querySelectorAll('.chip-plus').forEach(b => {
    b.addEventListener('click', () => {
      Nav.go('shopScreen');
      showCategory(b.dataset.buys || 'coins');
    });
  });

  // The caller supplies the confirmation text, because what was bought is
  // not always one countable thing - the bundle grants two.
  function buy(pack, confirmation, grant, btn){
    if(Game.coins < pack.price){ Reward.need(btn, pack.price - Game.coins); return; }
    Game.coins = Game.coins - pack.price;
    grant();
    UI.changed();
    Reward.show(confirmation);
  }

  $('buyFreezeBtn').addEventListener('click', () => {
    buy(FREEZE_PACK, [{ kind: 'freeze', qty: FREEZE_PACK.count }],
        () => { Game.freezeCharges += FREEZE_PACK.count; }, $('buyFreezeBtn'));
  });

  $('buyBombBtn').addEventListener('click', () => {
    buy(BOMB_PACK, [{ kind: 'bomb', qty: BOMB_PACK.count }],
        () => { Game.bombCharges += BOMB_PACK.count; }, $('buyBombBtn'));
  });

  const bundleToast = [{ kind: 'freeze', qty: BUNDLE.freeze }, { kind: 'bomb', qty: BUNDLE.bombs }];
  function grantBundle(){
    Game.freezeCharges += BUNDLE.freeze;
    Game.bombCharges += BUNDLE.bombs;
  }

  $('buyBundleBtn').addEventListener('click', () => {
    buy(BUNDLE, bundleToast, grantBundle, $('buyBundleBtn'));
  });

  /* ---------- Free Gift: 100 coins every 4 hours ---------- */

  const read = k => { try{ return localStorage.getItem(k); }catch(e){ return null; } };
  const write = (k, v) => { try{ localStorage.setItem(k, v); }catch(e){} };
  const GIFT_KEY = 'cabGiftAt';            // when the last gift was claimed (ms)
  const GIFT_EVERY = 4 * 3600 * 1000;
  const GIFT_COINS = 100;
  const coinIcon = '<img src="assets/coin_star.webp" alt="">';

  function hm(ms){
    const m = Math.max(1, Math.ceil(ms / 60000));
    return m >= 60 ? Math.floor(m / 60) + 'h ' + (m % 60) + 'm' : m + 'm';
  }
  const giftWait = () => Math.max(0, (Number(read(GIFT_KEY)) || 0) + GIFT_EVERY - Date.now());

  function paintGift(){
    const btn = $('giftBtn'); if(!btn) return;
    const wait = giftWait();
    btn.disabled = wait > 0;
    btn.innerHTML = '<span class="t">' + (wait > 0 ? 'Next in ' + hm(wait) : 'CLAIM') + '</span>';
    const dot = $('shopDot'); if(dot) dot.hidden = wait > 0;
  }

  $('giftBtn').addEventListener('click', () => {
    if(giftWait() > 0) return;
    UI.buzz(18);
    write(GIFT_KEY, Date.now());
    Game.coins = Game.coins + GIFT_COINS;
    const got = [{ kind: 'coins', qty: GIFT_COINS }];
    if(Math.random() < 0.25){
      if(Math.random() < 0.5){ Game.freezeCharges += 1; got.push({ kind: 'freeze', qty: 1 }); }
      else { Game.bombCharges += 1; got.push({ kind: 'bomb', qty: 1 }); }
    }
    UI.changed();
    Reward.show(got);
  });

  /* ---------- Daily Deals: three offers, each once a day ---------- */

  const DEALS_DAY = 'cabDealsDay', DEALS_BOUGHT = 'cabDealsBought';
  const DEALS = {
    freeze:  { was: 800,  price: 600, label: '5 freezes',
               grant: () => { Game.freezeCharges += 5; return [{ kind: 'freeze', qty: 5 }]; } },
    bomb:    { was: 1100, price: 770, label: '5 bombs',
               grant: () => { Game.bombCharges += 5; return [{ kind: 'bomb', qty: 5 }]; } },
    mystery: { price: 500, label: 'a Mystery Chest', grant: openMystery },
  };

  // Always coins, never under 300 and 640 on average (it costs 500), plus a
  // coin-flip of 1-3 boosters on top. Rebalanced 2026-11-05: it used to give
  // boosters alone 65% of the time and averaged less coins than its price.
  function openMystery(){
    const roll = Math.random() * 100;
    const coins = roll < 30 ? 300 : roll < 60 ? 500 : roll < 80 ? 700 : roll < 94 ? 1000 : 2000;
    Game.coins = Game.coins + coins;
    const got = [{ kind: 'coins', qty: coins }];
    if(Math.random() < 0.5){
      const n = 1 + Math.floor(Math.random() * 3);
      const f = Math.floor(Math.random() * (n + 1));
      Game.freezeCharges += f; Game.bombCharges += n - f;
      if(f) got.push({ kind: 'freeze', qty: f });
      if(n - f) got.push({ kind: 'bomb', qty: n - f });
    }
    return got;
  }

  const today = () => { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
  function bought(){
    if(read(DEALS_DAY) !== today()){ write(DEALS_DAY, today()); write(DEALS_BOUGHT, '[]'); }
    try{ return JSON.parse(read(DEALS_BOUGHT)) || []; }catch(e){ return []; }
  }

  function paintDeals(){
    const row = $('dealsRow'); if(!row) return;
    const done = bought();
    const midnight = new Date(); midnight.setHours(24, 0, 0, 0);
    $('dealsReset').textContent = 'New in ' + hm(midnight - Date.now());
    row.querySelectorAll('.sx-deal').forEach(card => {
      const deal = DEALS[card.dataset.deal], sold = done.includes(card.dataset.deal);
      const btn = card.querySelector('.sx-buy');
      card.classList.toggle('sold', sold);
      card.querySelector('.sx-stamp').hidden = !sold;
      btn.disabled = sold;
      btn.classList.toggle('poor', !sold && Game.coins < deal.price);
      btn.innerHTML = sold ? '<span class="t">BOUGHT</span>'
        : (deal.was ? '<s>' + deal.was.toLocaleString() + '</s>' : '') + coinIcon + '<span class="t">' + deal.price.toLocaleString() + '</span>';
      btn.setAttribute('aria-label', sold ? 'Bought today' : 'Buy ' + deal.label + ' for ' + deal.price + ' coins');
    });
  }

  $('dealsRow').querySelectorAll('.sx-deal').forEach(card => {
    card.querySelector('.sx-buy').addEventListener('click', () => {
      const id = card.dataset.deal, deal = DEALS[id], done = bought();
      if(done.includes(id)) return;
      if(Game.coins < deal.price){ Reward.need(card.querySelector('.sx-buy'), deal.price - Game.coins); return; }
      UI.buzz(18);
      Game.coins = Game.coins - deal.price;
      done.push(id); write(DEALS_BOUGHT, JSON.stringify(done));
      const got = deal.grant();
      UI.changed();
      (id === 'mystery' ? Reward.mystery : Reward.show)(got);
    });
  });

  /* ---------- Free booster for a rewarded ad, a few times a day ---------- */

  const AD_DAY = 'cabAdBoostDay', AD_COUNT = 'cabAdBoostCount', AD_MAX = 3;
  const adToday = () => new Date().toDateString();
  const adLeft = () => read(AD_DAY) === adToday() ? Math.max(0, AD_MAX - Number(read(AD_COUNT) || 0)) : AD_MAX;
  function paintAdBoost(){
    const row = $('adBoostRow'); if(!row) return;
    const left = adLeft();
    row.hidden = !(window.Ads && Ads.isReady('shop_booster') && left > 0);
    $('adBoostLeft').textContent = 'Watch a short video \u00b7 ' + left + ' left today';
  }
  $('adBoostBtn').addEventListener('click', () => {
    if(adLeft() <= 0 || !window.Ads || !Ads.isReady('shop_booster')) return;
    $('adBoostBtn').disabled = true;
    Ads.show('shop_booster').then(ok => {
      $('adBoostBtn').disabled = false;
      if(!ok) return;
      // count first: with today's date already written, adLeft() read the
      // last day's count as today's and the rest of today's offers vanished
      write(AD_COUNT, String(AD_MAX - adLeft() + 1));
      write(AD_DAY, adToday());
      const kind = Math.random() < 0.5 ? 'freeze' : 'bomb';
      if(kind === 'freeze') Game.freezeCharges += 1; else Game.bombCharges += 1;
      UI.changed();
      Reward.show([{ kind, qty: 1 }]);
    });
  });

  setInterval(() => { paintGift(); paintDeals(); paintAdBoost(); }, 30000);

  UI.onChange(sync);
  sync();

})();
