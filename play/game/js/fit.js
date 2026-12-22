// Scales the fixed 440 x 956 .stage (the iPhone 16 Pro Max, see :root in
// base.css) to fit the real screen, so every device sees the same layout at a
// different size. Runs from <head>, before first paint, so there is no flash
// of an unscaled stage. Sets --k on <html>; the stage's transform reads it.
//
// It measures a fixed, full-bleed probe element rather than trusting
// window.innerHeight, and on iOS standalone it then overrides both.
//
// Added to the home screen with `apple-mobile-web-app-status-bar-style:
// black-translucent`, iOS lays the page out from y=0 - nothing is reserved
// at the top, which is what we want - but makes the layout viewport the
// screen height MINUS the status bar: 793pt on an 852pt iPhone 16. The web
// view itself is the full 852. So the bottom 59pt of the screen is real,
// visible, and outside everything CSS can address: innerHeight says 793,
// 100dvh says 793, and a position:fixed inset:0 probe says 793 too, because
// all three are the layout viewport. Measured off a device screenshot: the
// page ended at exactly 793pt and the remaining 59pt was the <html> canvas
// background.
//
// screen.height is the only number that knows about the other 59pt, so in
// standalone portrait we take it. The guards keep it from firing anywhere
// it has not been reasoned about: Safari and Capacitor both leave
// navigator.standalone undefined, and a difference bigger than a status bar
// means something else is going on and the measured box is the safer bet.
//
// The result is published as --app-h as well as folded into --k, because the
// backdrop layers (.home-bg, the scrims) have to cover it too - they are
// position:fixed, so inset:0 would stop them at 793 and leave the strip.
(function(){
  var DESIGN_W = 440, DESIGN_H = 956;
  // Tallest iOS status bar to date is 59pt; anything larger is not one.
  var MAX_STATUS_BAR = 80;
  var root = document.documentElement;

  var probe = document.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;' +
                        'visibility:hidden;pointer-events:none;z-index:-1';

  // The height the page can actually paint into, which is not always the
  // height it is told about. See the note at the top.
  function trueHeight(h){
    if(navigator.standalone !== true) return h;
    var s = window.screen;
    if(!s || s.height <= s.width) return h;        // portrait only
    var gap = s.height - h;
    if(gap <= 0 || gap > MAX_STATUS_BAR) return h;
    return s.height;
  }

  function fit(){
    // innerWidth/innerHeight is the fallback for the very first call, which
    // happens from <head> before there is anywhere to put the probe.
    var w = window.innerWidth, h = window.innerHeight;
    if(probe.parentNode){
      var box = probe.getBoundingClientRect();
      if(box.width > 0 && box.height > 0){ w = box.width; h = box.height; }
    }
    h = trueHeight(h);
    var k = Math.min(w / DESIGN_W, h / DESIGN_H);
    root.style.setProperty('--app-h', h + 'px');
    root.style.setProperty('--k', k);
    // Wider than the design device (an iPad, an iPhone SE): the stage has
    // world showing beside it. app.css reads this for the Events/castle art.
    root.classList.toggle('wide', w / h > DESIGN_W / DESIGN_H + 0.01);
    // A screen taller than 440:956 (most Androids, older iPhones in a
    // browser) used to get the stage centred with a strip of backdrop above
    // and below it, so the tab bar sat that far off the bottom. The stage
    // stretches to the screen's height instead - it is still 440 wide and
    // scaled by the same k, it just gets the extra height, which the tab body
    // (flex: 1) takes up. Never shorter than 956: a wide screen (a tablet) is
    // height-bound already, so its stage fills top to bottom as it is.
    root.style.setProperty('--stage-h', Math.max(DESIGN_H, h / k) + 'px');
    // A wider screen (an iPad) gets a wider stage the same way, so every page,
    // swipe and backdrop spans the screen; app.css centres the columns in it.
    var stageW = Math.max(DESIGN_W, w / k);
    root.style.setProperty('--stage-w', stageW + 'px');
    // ...and draws its phone-width columns bigger, filling most of it
    // (app.css, "iPad"). 1 on a phone.
    root.style.setProperty('--z', Math.max(1, Math.min(stageW * 0.86, 580) / DESIGN_W));
  }

  function attach(){
    if(!probe.parentNode) (document.body || root).appendChild(probe);
    fit();
  }

  fit();
  attach();
  document.addEventListener('DOMContentLoaded', attach);
  window.addEventListener('load', attach);
  window.addEventListener('resize', fit);
  // iOS reports the old size if you measure the moment this fires
  window.addEventListener('orientationchange', function(){ setTimeout(fit, 120); });
  if(window.visualViewport) window.visualViewport.addEventListener('resize', fit);
})();
