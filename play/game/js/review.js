/*
 * Asking for an App Store rating - Apple's own sheet (SKStoreReviewController),
 * reached through the small Review plugin in ios/App/App/SceneDelegate.swift.
 * No plugin (a plain browser, tools/shot.sh): nothing happens.
 *
 *   runEnded()   a run finished (events.js calls it from onRunEnd)
 *   maybeAsk()   a happy moment: asks if the rules below allow; true if it asked
 *
 * The rules (2026-12-21):
 * - Only at a happy moment: a new best that beat an earlier best, or a castle's
 *   Super Chest just collected. Never in a run, never while an ad plays.
 * - Not until the player has finished 5 runs and it is at least a day since
 *   the first launch: someone who has barely played has nothing to rate yet.
 * - At most once every 90 days from our side. Apple adds its own limit (3 a
 *   year) and may show nothing at all, so a call is a request, not a promise.
 * - Asked plainly: no "enjoying it?" screen first and no reward for rating -
 *   Apple's guidelines (5.6.1) allow only its own sheet, and paying for
 *   ratings is not allowed.
 * The time is written down before asking, so a crash can never ask twice.
 */
(function(){
  const RUNS = 'cabRuns', ASKED = 'cabReviewAskedAt', FIRST_SEEN = 'cabFirstSeen';   // FIRST_SEEN: set by ads.js
  const MIN_RUNS = 5, DAY = 24 * 3600 * 1000, GAP = 90 * DAY;

  const cap = window.Capacitor;
  const native = !!(cap && cap.isNativePlatform && cap.isNativePlatform());
  const P = native && ((cap.Plugins && cap.Plugins.Review) || (cap.registerPlugin && cap.registerPlugin('Review')));

  const read = k => { try{ return Number(localStorage.getItem(k)) || 0; }catch(e){ return 0; } };
  const write = (k, v) => { try{ localStorage.setItem(k, String(v)); }catch(e){} };

  function runEnded(){ write(RUNS, read(RUNS) + 1); }

  function maybeAsk(){
    if(!P) return false;
    const now = Date.now(), first = read(FIRST_SEEN);
    if(read(RUNS) < MIN_RUNS || !first || now - first < DAY) return false;
    if(read(ASKED) && now - read(ASKED) < GAP) return false;
    if(window.Ads && Ads.playing) return false;
    write(ASKED, now);
    try{ Promise.resolve(P.request()).catch(() => {}); }catch(e){}
    return true;
  }

  window.Review = { runEnded, maybeAsk };
})();
