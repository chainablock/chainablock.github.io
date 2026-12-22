/*
 * The ad seam (MONETIZATION.md). Google AdMob through
 * @capacitor-community/admob, reached as Capacitor.Plugins.AdMob - there is no
 * bundler, so no import. In a plain browser (and tools/shot.sh) there is no
 * plugin: every placement reports not ready and the buttons that offer an ad
 * stay hidden, never a live-looking button that does nothing.
 *
 *   isReady(placement)  true once an ad for it is loaded
 *   show(placement)     plays it; resolves true only if the reward was earned
 *                       (interstitials: true once it has closed)
 *   between()           after a run: maybe an interstitial, by the pacing rules
 *
 * Rewarded placements: 'double_coins' (results), 'continue' (out of time),
 * 'shop_booster' (Shop), 'double_daily' (daily panel, once a day).
 * Interstitial: 'between' (after a run, rarely).
 *
 * Pacing reads only what happens on this phone (runs played, ads shown) and
 * never touches the game itself: no ad, ad value or spend ever changes how a
 * run plays. Kept on-device, nothing is sent anywhere.
 *
 * The unit IDs below and the app ID in Info.plist are our real AdMob ones.
 * Real ads show only in archived builds (TestFlight, App Store). A build run
 * from Xcode sets window.CAB_DEBUG_BUILD (SceneDelegate.swift) and the plugin
 * then swaps in Google's test units - tapping real ads on your own phone can
 * get the account banned. Test units skip mediation, so Unity Ads never
 * bids in a debug build.
 *
 * When it starts: as soon as the loading screen is gone, Google's consent form
 * where the law needs one (EU/UK), then Apple's "Allow tracking?" prompt once.
 * App Review looks for that prompt right after launch (rejected 2026-11-25
 * when it waited for the tutorial and a run). The SDK itself, the only thing
 * that collects anything, starts later at a calm moment, never during a run.
 */
(function(){
  const TEST = !!window.CAB_DEBUG_BUILD;
  const UNITS = {
    rewarded: 'ca-app-pub-9659181085239141/9155967450',      // "Rewards"
    interstitial: 'ca-app-pub-9659181085239141/8132540727',  // "Between runs"
  };
  // Pacing for the between-runs ad: never on the first day; one per RUNS_PER
  // runs (HEAVY_RUNS_PER once someone has played HEAVY runs today); never
  // within GAP_MS of any other ad (Google's interstitial guidance: 2 min);
  // at most DAY_CAP a day. A watched reward video restarts the run count -
  // someone who just chose an ad is not shown one they didn't choose.
  const RUNS_PER = 4, HEAVY_RUNS_PER = 3, HEAVY = 10, DAY_CAP = 8;
  const GAP_MS = 120000, FIRST_DAY_MS = 24 * 3600 * 1000;
  const FIRST_SEEN = 'cabFirstSeen', RUNS_SINCE = 'cabRunsSinceAd', DAY = 'cabAdDay';

  const cap = window.Capacitor;
  const P = cap && cap.isNativePlatform && cap.isNativePlatform() && cap.Plugins && cap.Plugins.AdMob;

  if(P) console.log('ads: ' + (TEST ? 'test ads (Xcode build)' : 'real ads'));   // shows in the Xcode console
  if(!localStorage.getItem(FIRST_SEEN)) localStorage.setItem(FIRST_SEEN, String(Date.now()));

  const ready = { rewarded: false, interstitial: false };
  const loading = { rewarded: false, interstitial: false };
  let started = false, starting = false, showing = false, lastAdAt = 0;
  let privacyRequired = false, refused = false;   // refused: consent said no ads this session

  // a screen's repaint failing is that screen's bug, never a reason to stall ads
  const repaint = () => { try{ if(window.UI) UI.changed(); } catch(e){ console.error('ads repaint: ' + (e && e.message || e)); } };

  function load(kind){
    if(!started || ready[kind] || loading[kind]) return;
    loading[kind] = true;
    const opts = { adId: UNITS[kind], isTesting: TEST };
    const req = kind === 'rewarded' ? P.prepareRewardVideoAd(opts) : P.prepareInterstitial(opts);
    req.then(() => { loading[kind] = false; ready[kind] = true; repaint(); },
             () => { loading[kind] = false; setTimeout(() => load(kind), 60000); });
  }

  // Consent form, then the tracking prompt. Asked once, at launch.
  let prompted = null;
  function prompts(){
    return prompted || (prompted = (async () => {
      let consent = await P.requestConsentInfo();
      if(consent.isConsentFormAvailable && consent.status === 'REQUIRED') consent = await P.showConsentForm();
      privacyRequired = consent.privacyOptionsRequirementStatus === 'REQUIRED';
      // shown even if no ad may be requested: a refusal must stay changeable
      const pb = document.getElementById('adPrivacyBtn');
      if(pb && privacyRequired){ pb.hidden = false; pb.onclick = () => P.showPrivacyOptionsForm().catch(() => {}); }
      if(!consent.canRequestAds){ refused = true; return; }
      // iOS skips the prompt without a word if the app isn't active yet
      // (launch, or just after the consent form closed), so ask again
      for(let i = 0; i < 3; i++){
        if((await P.trackingAuthorizationStatus()).status !== 'notDetermined') break;
        await P.requestTrackingAuthorization();
        await new Promise(r => setTimeout(r, 1000));
      }
    })().catch(() => { refused = true; }));   // no ads this session; the game is unaffected
  }

  async function start(){
    if(started || starting || !P) return;
    starting = true;
    try{
      await prompts();
      if(refused){ starting = false; return; }
      // Teen, matching the 13+ App Store rating and the AdMob account setting
      // (2026-11-08: PG cost an estimated third or more of ad revenue)
      await P.initialize({ maxAdContentRating: 'Teen' });
      started = true;
      load('rewarded');
      // the interstitial isn't needed for several runs; loading both at once
      // was two hidden web views spinning up together
      setTimeout(() => load('interstitial'), 20000);
      repaint();
    } catch(e){ /* no ads this session; the game is unaffected */ }
    starting = false;
  }

  // The prompts go up once the loading screen is gone. The SDK waits for a
  // calm moment: tutorial done, not in a run, no popup open. Checked every 2s
  // until it has started, the first time 6s in: the ad SDK starting up is
  // heavy, and right as Home appears it made the first seconds stutter.
  const booted = () => !document.getElementById('boot');
  const calm = () => booted() &&
    localStorage.getItem('cabTutorialDone') &&
    !document.body.classList.contains('in-game') &&
    !document.querySelector('.dr-back:not([hidden]), .rw, #resultScreen.show, #gameScreen.show');
  if(P){
    const ask = () => booted() ? prompts() : setTimeout(ask, 500);
    ask();
    const tick = () => { if(started || refused) return; if(calm()) start(); setTimeout(tick, 2000); };
    setTimeout(tick, 6000);
  }

  function isReady(placement){
    if(!P || !started || showing) return false;
    return placement === 'between' ? ready.interstitial : ready.rewarded;
  }

  // Plays an ad. Game sound is paused for it (Game.setAdPlaying) so the two
  // never talk over each other.
  function play(kind){
    return new Promise(resolve => {
      let earned = false, done = false;
      const handles = [];
      // Resolves FIRST: anything after it failing must never leave the
      // caller waiting (2026-11-05: a throw here left the continue popup
      // greyed out for good after a watched ad).
      const step = (what, fn) => { try{ fn(); } catch(e){ console.error('ads ' + what + ': ' + (e && e.message || e)); } };
      const finish = ok => {
        if(done) return;
        done = true;
        showing = false;
        lastAdAt = Date.now();
        resolve(ok);
        if(kind === 'rewarded' && ok) step('pacing', () => localStorage.setItem(RUNS_SINCE, '0'));
        step('listeners', () => handles.forEach(h => Promise.resolve(h).then(x => x && x.remove && x.remove()).catch(() => {})));
        step('sound', () => { if(window.Game && Game.setAdPlaying) Game.setAdPlaying(false); });
        step('reload', () => load(kind));
        step('repaint', repaint);
      };
      const ev = kind === 'rewarded'
        ? { reward: 'onRewardedVideoAdReward', closed: 'onRewardedVideoAdDismissed', failed: 'onRewardedVideoAdFailedToShow' }
        : { closed: 'interstitialAdDismissed', failed: 'interstitialAdFailedToShow' };
      if(ev.reward) handles.push(P.addListener(ev.reward, () => { earned = true; }));
      handles.push(P.addListener(ev.closed, () => finish(kind === 'rewarded' ? earned : true)));
      handles.push(P.addListener(ev.failed, () => finish(false)));
      showing = true;
      ready[kind] = false;
      if(window.Game && Game.setAdPlaying) Game.setAdPlaying(true);
      const shown = kind === 'rewarded' ? P.showRewardVideoAd() : P.showInterstitial();
      // the reward can also arrive as the promise's value; either counts once
      shown.then(item => { if(kind === 'rewarded' && item) earned = true; }, () => finish(false));
    });
  }

  function show(placement){
    if(!isReady(placement)) return Promise.resolve(false);
    return play(placement === 'between' ? 'interstitial' : 'rewarded');
  }

  // After a run, on the way out of the results. Counts the run either way.
  // today's { runs, shown }, starting over each day
  function day(){
    const d = new Date().toDateString();
    let t; try{ t = JSON.parse(localStorage.getItem(DAY)); }catch(e){}
    return t && t.d === d ? t : { d, runs: 0, shown: 0 };
  }
  function between(){
    const runs = Number(localStorage.getItem(RUNS_SINCE) || 0) + 1;
    localStorage.setItem(RUNS_SINCE, String(runs));
    const t = day(); t.runs++;
    localStorage.setItem(DAY, JSON.stringify(t));
    const firstDay = Date.now() - Number(localStorage.getItem(FIRST_SEEN)) < FIRST_DAY_MS;
    const every = t.runs >= HEAVY ? HEAVY_RUNS_PER : RUNS_PER;
    if(firstDay || runs < every || t.shown >= DAY_CAP || Date.now() - lastAdAt < GAP_MS || !isReady('between')) return Promise.resolve(false);
    localStorage.setItem(RUNS_SINCE, '0');
    t.shown++; localStorage.setItem(DAY, JSON.stringify(t));
    return show('between');
  }

  window.Ads = {
    isReady, show, between,
    get playing(){ return showing; },   // review.js never asks for a rating over an ad
    // Google requires a way back into the consent choices where it applies
    get privacyRequired(){ return privacyRequired && !!P; },
    privacyOptions(){ return P ? P.showPrivacyOptionsForm().catch(() => {}) : Promise.resolve(); },
  };
})();
