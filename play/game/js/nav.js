/*
 * Tab navigation, and hiding the whole frame while a run is on.
 *
 * The tab bar is the only thing that knows which screens exist, and it reads
 * that from the buttons in the markup rather than a list kept here - so
 * adding a tab is adding a <button data-tab> and a <section>, with no
 * JavaScript to keep in step.
 */
(function(){

  const bar = UI.$('tabbar');
  const buttons = [...bar.querySelectorAll('.tabbtn')];
  // The bar's order, left to right: what a swipe steps through.
  const order = buttons.map(b => b.dataset.tab);
  const glow = UI.$('tabGlow');

  // Slide the glow to bar position p (0 = Shop's centre, 1 = Home's...),
  // fractional mid-swipe. instant: follow the finger, no CSS easing.
  function placeGlow(p, instant){
    if(!glow) return;
    const w = bar.offsetWidth || 1;
    const c = buttons.map(b => (b.offsetLeft + b.offsetWidth / 2) / w * 100);
    const i = Math.max(0, Math.min(c.length - 2, Math.floor(p)));
    const left = c[i] + (c[i + 1] - c[i]) * (p - i);
    glow.style.transition = instant ? 'none' : '';
    glow.style.left = left + '%';
  }
  let current = 'homeScreen';

  const still = () => Game.reduceMotion || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // dir: +1 when the new screen comes in from the right, -1 from the left,
  // 0 for no slide. Left out, it follows the bar's order.
  function go(id, dir){
    const target = document.getElementById(id);
    if(!target) return;
    if(window.Boot) Boot.ensure(id);   // its pictures, if they are still queued
    const from = order.indexOf(document.getElementById(current)?.dataset.parentTab || current);

    // A screen opened from inside a tab (the castle board, from Events)
    // names that tab, so the bar still shows where you are.
    const lit = target.dataset.parentTab || id;
    buttons.forEach(b => {
      const on = b.dataset.tab === lit;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-current', on ? 'page' : 'false');
    });
    if(order.includes(lit)) placeGlow(order.indexOf(lit));

    document.querySelectorAll('.tabbody > .tab').forEach(t => {
      t.classList.toggle('show', t.id === id);
    });

    // Slide the new screen in from the side it sits on in the bar.
    if(dir === undefined){
      const to = order.indexOf(lit);
      dir = from < 0 || to < 0 || id === current ? 0 : Math.sign(to - from);
    }
    target.classList.remove('slide-from-r', 'slide-from-l');
    if(dir && !still()){
      void target.offsetWidth;   // restart the animation
      target.classList.add(dir > 0 ? 'slide-from-r' : 'slide-from-l');
    }
    current = id;

    /*
     * The castle art is a child of the frame, not of the home tab, so it
     * cannot hide itself when the tab does - the frame has to be told. This
     * is the one place that knows which tab is up, so it is the one place
     * that says it.
     */
    document.body.classList.toggle('on-home', id === 'homeScreen');
    // The shop has its own backdrop (the parchment map) for the same reason.
    document.body.classList.toggle('on-shop', id === 'shopScreen');
    // ...and so does the Build the Castle board (its painted lawn).
    document.body.classList.toggle('on-castle', id === 'castleScreen');
    document.body.classList.toggle('on-events', id === 'eventsScreen');
    // On these the tab bar floats over the page and the page scrolls under it.
    // Home floats too (reserving the same room), so all three pages share one
    // layout and nothing jumps when a swipe lands (on request, 2026-11-05).
    document.body.classList.toggle('bar-floats', id !== 'settingsScreen');

    /*
     * Settings is the one screen with no brick in the bar - it hangs off the
     * gear in the purse row - so nothing down there can show it is up. The
     * gear lights itself instead, and this is where it is told to.
     */
    document.body.classList.toggle('on-settings', id === 'settingsScreen');
  }

  // tab switches are silent - picked in sound-lab, 2026-11-04
  buttons.forEach(b => b.addEventListener('click', () => brickTapped(b.dataset.tab)));

  UI.$('gearBtn').addEventListener('click', () => go('settingsScreen'));

  /*
   * Paging between Shop, Home and Events, like a card game's lobby (on
   * request, 2026-11-04, "like Clash Royale"): the three pages sit side by
   * side and the whole strip follows the finger 1:1, so mid-swipe you see
   * both pages, each with its own backdrop, and the bar's lit brick fades
   * across to the next as you go. Let go past halfway, or flick, and it
   * glides on to that page; otherwise it glides back. Tapping a brick in the
   * bar glides there the same way. Vertical drags stay the page's own
   * scrolling (touch-action: pan-y); drags starting on a slider or anything
   * marked .no-swipe are ignored. Settings and the castle board are not
   * pages: they open and close as before.
   *
   * pos is the strip's position in pages (0 = Shop, 1 = Home, 2 = Events),
   * fractional while moving. Nothing here changes which tab is current until
   * the strip settles - then go() does it, and the inline styles come off,
   * so at rest everything is exactly what the classes say.
   */
  const body = document.querySelector('.tabbody');
  const pages = order.map(id => document.getElementById(id));
  const BACKDROPS = {
    shopScreen: ['.shop-bg'],
    homeScreen: ['.home-bg', '.scrim-top', '.scrim-bottom'],
    eventsScreen: ['.events-bg'],
  };
  const backdrops = order.map(id => BACKDROPS[id].map(sel => document.querySelector(sel)).filter(Boolean));
  const tabBg = document.querySelector('.tab-bg');
  let paging = false, glide = 0, glideRun = 0, drag = null, swallowClick = false;
  // Where the strip really is while it moves (fractional). A new touch or tap
  // mid-glide starts from here, not from the page it left - starting from
  // the old page made fast back-and-forth swipes jump (2026-11-05).
  let livePos = null;

  function paint(p){
    if(!paging && window.Boot) order.forEach(id => Boot.ensure(id));
    paging = true;
    livePos = p;
    pages.forEach((el, i) => {
      const off = i - p, near = Math.abs(off) < 1;
      el.classList.toggle('peek', near);
      el.style.transform = near ? 'translateX(' + (off * 100) + '%)' : '';
      // The current page keeps .show (visible) until the strip settles. On a
      // glide across two pages (Events -> Shop passes Home) it is not one of
      // the two in view, and it sat still at full size behind them - Events
      // "haunting" Home (found by fuzzing fast taps and swipes, 2026-11-05).
      el.style.visibility = near ? '' : 'hidden';
    });
    backdrops.forEach((list, i) => {
      const off = i - p, near = Math.abs(off) < 1;
      list.forEach(b => {
        b.style.transition = 'none';
        b.style.opacity = near ? '1' : '0';
        b.style.transform = near ? 'translateX(' + (off * 100) + 'vw)' : '';
      });
    });
    if(tabBg){ tabBg.style.transition = 'none'; tabBg.style.opacity = '0'; }
    // the lit brick slides across the bar with the strip, glow and all
    placeGlow(Math.max(0, Math.min(order.length - 1, p)), true);
    buttons.forEach((b, i) => {
      const lit = Math.max(0, 1 - Math.abs(i - p));
      b.querySelectorAll('img').forEach(img => { img.style.transition = 'none'; });
      b.querySelector('.tab-on').style.opacity = String(lit);
      // the grey stays solid underneath: two half-faded copies let the
      // page show through the bar
      b.querySelector('.tab-off').style.opacity = '1';
    });
  }

  function unpaint(){
    paging = false;
    livePos = null;
    pages.forEach(el => { el.classList.remove('peek'); el.style.transform = ''; el.style.visibility = ''; });
    const bgs = backdrops.flat().concat(tabBg ? [tabBg] : []);
    const imgs = buttons.flatMap(b => [...b.querySelectorAll('img')]);
    bgs.forEach(b => { b.style.opacity = ''; b.style.transform = ''; });
    imgs.forEach(img => { img.style.opacity = ''; });
    // Land on the classes' values with transitions still off, THEN turn
    // them back on. Restoring them in a requestAnimationFrame was too early
    // on iPhone (it runs before the next style pass), so the page you just
    // left faded out over the new one - Events "haunting" Home (2026-11-05).
    void document.body.offsetWidth;
    bgs.forEach(b => { b.style.transition = ''; });
    imgs.forEach(img => { img.style.transition = ''; });
  }

  // Glide the strip from page `from` to page `to`, then make `to` current.
  function glideTo(from, to){
    cancelAnimationFrame(glide);
    const id = order[to];
    // Reduce Motion (the phone's or ours) skips the glide on a tap, but a
    // drag the strip was already following still eases home - quickly.
    if(still() && !paging || from === to && !paging){
      unpaint();
      if(id !== current) go(id, 0);
      return;
    }
    const t0 = performance.now(), dur = still() ? 120 : Math.min(320, 140 + Math.abs(to - from) * 160);
    const run = ++glideRun;
    const finish = () => {
      if(run !== glideRun) return;
      glideRun++;
      cancelAnimationFrame(glide);
      if(id !== current) go(id, 0);
      unpaint();
    };
    const step = now => {
      if(run !== glideRun) return;
      const t = Math.min(1, (now - t0) / dur);
      paint(from + (to - from) * (1 - Math.pow(1 - t, 3)));
      if(t < 1) glide = requestAnimationFrame(step); else finish();
    };
    glide = requestAnimationFrame(step);
    // frames can stall (a backgrounded webview); the page must still land
    setTimeout(finish, dur + 120);
  }

  // A tap on a brick glides there when both ends are pages; anything else
  // (to or from Settings or the castle board) switches as it always has.
  function brickTapped(id){
    const at = order.indexOf(current), to = order.indexOf(id);
    if(at < 0 || to < 0){ go(id); return; }   // to or from a non-page screen
    const from = livePos !== null ? livePos : at;
    if(from === to) return;
    glideTo(from, to);
  }

  body.addEventListener('pointerdown', e => {
    if(document.body.classList.contains('in-game') || !e.isPrimary) return;
    if(!order.includes(current)) return;   // Settings, the castle board: no swipe
    if(e.target.closest('input, .no-swipe')) return;
    cancelAnimationFrame(glide);
    glideRun++;   // a new touch takes the strip from wherever it is
    const start = livePos !== null ? livePos : order.indexOf(current);
    drag = { x: e.clientX, y: e.clientY, t: performance.now(), axis: null,
             start, width: body.getBoundingClientRect().width, p: start };
  });

  window.addEventListener('pointermove', e => {
    if(!drag) return;
    // a mouse that let go somewhere we never heard about
    if(e.pointerType === 'mouse' && e.buttons === 0){ endDrag(e, false); return; }
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if(!drag.axis){
      if(Math.hypot(dx, dy) < 10) return;
      drag.axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
      if(drag.axis === 'y'){ drag = null; settle(); return; }
    }
    drag.dx = dx;
    let p = drag.start - dx / drag.width;
    const last = order.length - 1;
    // past either end the strip only gives a little, like a rubber band
    if(p < 0) p = p * 0.3;
    if(p > last) p = last + (p - last) * 0.3;
    drag.p = p;
    // Always follows the finger, even with Reduce Motion on: this is the
    // page under your thumb, not an animation. (With the iPhone's Reduce
    // Motion on it used to sit still, so swiping did nothing on the phone.)
    paint(p);
  });

  // A touch that stopped a glide but never became a swipe (a tap, or a
  // scroll) must not leave the strip parked between two pages.
  function settle(){
    if(livePos === null) return;
    glideTo(livePos, Math.max(0, Math.min(order.length - 1, Math.round(livePos))));
  }

  function endDrag(e, cancelled){
    if(!drag) return;
    const d = drag;
    drag = null;
    if(d.axis !== 'x'){ settle(); return; }
    const dx = d.dx || 0;
    if(Math.abs(dx) > 10) swallowClick = true;   // a swipe is not a tap on what it started on
    const fast = Math.abs(dx) / Math.max(1, performance.now() - d.t) > 0.45 && Math.abs(dx) > 30;
    // a flick goes one page on from where the strip was when the finger landed
    let to = cancelled ? Math.round(d.start)
      : fast ? (dx < 0 ? Math.floor(d.start + 1e-6) + 1 : Math.ceil(d.start - 1e-6) - 1)
      : Math.round(d.p);
    to = Math.max(0, Math.min(order.length - 1, to));
    // no click: a swipe is silent (on request, 2026-11-05), like every button now
    glideTo(d.p, to);
  }
  // iOS: once the strip has the drag, keep Safari from claiming the same
  // touch as a scroll (which cancels the pointer and drops the swipe).
  body.addEventListener('touchmove', e => {
    if(drag && drag.axis === 'x') e.preventDefault();
  }, { passive: false });
  // on the window, not the page: a swipe can end over the tab bar or off the
  // screen's edge, and an end that never arrived left the strip parked
  // halfway between two pages (found by fuzzing, 2026-11-05)
  window.addEventListener('pointerup', e => endDrag(e, false));
  window.addEventListener('pointercancel', e => endDrag(e, true));
  body.addEventListener('click', e => {
    if(!swallowClick) return;
    swallowClick = false;
    e.stopPropagation();
    e.preventDefault();
  }, true);
  body.addEventListener('pointerdown', () => { swallowClick = false; }, true);

  /*
   * A run takes the whole screen. The frame is hidden by a class on <body>
   * rather than by each piece hiding itself, so there is one place that says
   * what "in a game" looks like.
   */
  Game.hooks.onPlay = () => document.body.classList.add('in-game');

  /*
   * onHome holds one function, so this is the only place that may claim it -
   * a screen wanting to refresh on the way back subscribes through
   * UI.onChange instead, and several can do that without fighting.
   */
  Game.hooks.onHome = () => {
    document.body.classList.remove('in-game');
    go('homeScreen');
    UI.changed();
  };

  window.Nav = { go };

})();
