/*
 * The boot screen (index.html #boot) and the two-stage art load.
 *
 * Stage 1, behind the boot screen: everything Home and a run need - every
 * picture still marked src in the page (the frame, Home, the modals), the
 * Home backdrop game.js sets, the block sprites the board draws, and the
 * fonts. The bar is the true share of those that have arrived.
 *
 * Stage 2, once Home is up: pictures on the other tabs, the super chest and
 * the backdrops of other screens are written as data-src in the markup so
 * they do not compete with stage 1. They load here in the background, in the
 * order you are likely to need them, a few at a time.
 *
 * Nothing hangs on it: a picture that fails still counts (stage 1 offers
 * Try again if any failed), and after 12 seconds Home shows regardless.
 */
(function(){
  const boot = document.getElementById('boot');
  if(!boot) return;
  const fill = document.getElementById('bootFill');
  const note = document.getElementById('bootNote');
  const retry = document.getElementById('bootRetry');

  const SPRITES = ['red','blue','green','purple','yellow','orange','pink','black']
    .map(k => 'assets/sprites/block_' + k + '.webp');

  const waits = [];
  let failed = 0;
  // Loaded is not enough: a big picture is also decoded, and on iPhone that
  // happened on the first paint of Home - the stutter right after the boot
  // screen on a fresh install. decode() does it here, behind the bar.
  const decoded = img => (img.decode ? img.decode().catch(() => {}) : Promise.resolve());
  function track(img){
    waits.push(new Promise(res => {
      if(img.complete && img.naturalWidth > 0) return decoded(img).then(res);
      if(img.complete && img.getAttribute('src')){ failed++; return res(); }
      img.addEventListener('load', () => decoded(img).then(res), { once: true });
      img.addEventListener('error', () => { failed++; res(); }, { once: true });
    }));
  }
  document.querySelectorAll('img[src]').forEach(img => {
    if(boot.contains(img)) return;
    track(img);
  });
  SPRITES.forEach(src => { const i = new Image(); i.src = src; track(i); });
  if(document.fonts && document.fonts.ready) waits.push(document.fonts.ready.catch(() => {}));

  const total = waits.length;
  let done = 0;
  waits.forEach(p => p.then(() => {
    done++;
    const pct = Math.round(done / total * 100);
    fill.style.width = pct + '%';
    boot.setAttribute('aria-valuenow', String(pct));
  }));

  let finished = false;
  function finish(){
    if(finished) return;
    finished = true;
    fill.style.width = '100%';
    boot.classList.add('done');
    setTimeout(() => boot.remove(), 400);
    // stage 2 waits until Home has faded in and settled, so its downloads
    // and decodes don't land on Home's first frames
    setTimeout(loadTheRest, 2500);
  }

  Promise.all(waits).then(() => {
    if(failed && !finished){
      note.textContent = 'Some pictures did not load.';
      retry.hidden = false;
      // the game still works without them, so let the player choose
      retry.onclick = () => location.reload();
      setTimeout(finish, 4000);
      return;
    }
    // a beat at 100% so the bar is seen to fill
    setTimeout(finish, 150);
  });
  setTimeout(() => { note.textContent = 'Almost there…'; }, 4000);
  setTimeout(finish, 12000);

  // Someone heading to a screen gets its pictures now, ahead of the queue.
  const BACKDROP = { shopScreen: '.shop-bg', eventsScreen: '.events-bg', castleScreen: '.castle-bg', settingsScreen: '.tab-bg' };
  function ensure(id){
    const root = document.getElementById(id);
    const imgs = root ? [...root.querySelectorAll('img[data-src]')] : [];
    const bg = BACKDROP[id] && document.querySelector(BACKDROP[id] + '[data-src]');
    if(bg) imgs.unshift(bg);
    if(id === 'castleScreen' && document.documentElement.classList.contains('wide')){
      const world = document.querySelector('.tab-bg[data-src]');
      if(world) imgs.unshift(world);
    }
    imgs.forEach(img => {
      img.src = img.dataset.src;
      img.removeAttribute('data-src');
      if(img.decode) img.decode().catch(() => {});
    });
  }
  window.Boot = { ensure };

  // Stage 2: the rest, most likely first - the shop and events, their
  // backdrops, then the castle, settings and the super chest.
  function loadTheRest(){
    const order = ['.shop-bg', '#shopScreen', '.events-bg', '#eventsScreen', '.tab-bg',
                   '.castle-bg', '#castleScreen', '#settingsScreen', '#superChest'];
    const queue = [];
    order.forEach(sel => document.querySelectorAll(sel).forEach(root => {
      if(root.matches('img[data-src]')) queue.push(root);
      root.querySelectorAll('img[data-src]').forEach(img => queue.push(img));
    }));
    document.querySelectorAll('img[data-src]').forEach(img => { if(!queue.includes(img)) queue.push(img); });
    let i = 0;
    const next = () => {
      let img = queue[i++];
      while(img && !img.dataset.src) img = queue[i++];   // already pulled ahead by ensure()
      if(!img) return;
      // decoded now, in the background, not on the first swipe to its tab
      img.addEventListener('load', () => (img.decode ? img.decode().catch(() => {}) : Promise.resolve()).then(next), { once: true });
      img.addEventListener('error', next, { once: true });
      img.src = img.dataset.src;
      img.removeAttribute('data-src');
    };
    next();   // one at a time, gently: the first seconds are Home's
  }
})();
