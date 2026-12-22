/*
 * game-sound.js - sound loading and playback, the freeze loop, booster badges, localStorage helpers.
 *
 * Part 2 of 8 of the game engine (see ARCHITECTURE.md). The parts are plain
 * scripts sharing one global scope, loaded in order by index.html: a function
 * may call one from a later part, but code that runs at load time may only use
 * what earlier parts defined. Other screens use only window.Game (game-input.js).
 */

// ---- sound ----
// One table of every sound cue: the file and how loud it sits against the
// others. Picked by ear in sound-lab/ (2026-11-04); a cue that was picked
// silent there has no entry and no call. Files are uisfx (CC0) and renders
// of the earshot sound bank (MIT) - see DESIGN.md "Sound".
//
// Each file is trimmed of its leading silence and levelled to one loudness
// when it is decoded (the same analysis sound-lab used), so `gain` is the
// only thing that sets how loud a cue is - exactly as it was auditioned.
const SOUNDS = {
  chainStep:   { file: 'chain-step.m4a',    gain: 0.7 },   // climbs a semitone per brick
  chainCut:    { file: 'chain-cut.m4a',     gain: 0.45 },
  chainClear:  { file: 'tap.mp3',           gain: 0.9 },
  thump:       { file: 'thump.m4a',         gain: 0.9 },   // bomb, TIME'S UP
  whump:       { file: 'whump.m4a',         gain: 0.7 },   // low hit under the bomb and the new-best stamp
  scoreLand:   { file: 'score-land.m4a',    gain: 0.7 },   // results score lands
  brickClick:  { file: 'brick-click.m4a',   gain: 0.45 },  // board filling at the start of a run
  chainBig:    { file: 'chain-big.m4a',     gain: 0.8 },   // on top of chainClear, 6+ bricks
  chainShort:  { file: 'chain-short.m4a',   gain: 0.5 },
  praise:      { file: 'praise.mp3',        gain: 0.75 },  // GREAT! .. UNSTOPPABLE!, higher per word
  swap:        { file: 'swap.m4a',          gain: 0.6 },
  swapBack:    { file: 'swap-back.mp3',     gain: 0.6 },
  cascade:     { file: 'cascade.m4a',       gain: 0.75 },  // two semitones higher per wave
  bomb:        { file: 'bomb.m4a',          gain: 1 },
  pinkAppear:  { file: 'pink-appear.m4a',   gain: 0.7 },
  pinkCollect: { file: 'pink-collect.m4a',  gain: 0.85 },
  timeLow:     { file: 'time-low.m4a',      gain: 0.33 },  // each of the last five seconds
  timeUp:      { file: 'time-up.m4a',       gain: 0.85 },
  newBestLive: { file: 'new-best-live.mp3', gain: 0.85 },
  count:       { file: 'count.m4a',         gain: 0.7 },   // resume count-in 3, 2, 1
  tally:       { file: 'tally.mp3',         gain: 0.35 },
  runDone:     { file: 'run-done.mp3',      gain: 0.8 },
  newBest:     { file: 'high-score.mp3',    gain: 0.9 },
};
let audioCtx = null, audioOut = null;
try{
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  // a gentle limiter, so a clear, a cascade and a pink landing together
  // cannot clip
  audioOut = audioCtx.createDynamicsCompressor();
  audioOut.threshold.value = -6; audioOut.ratio.value = 12;
  audioOut.attack.value = 0.002; audioOut.release.value = 0.12;
  audioOut.connect(audioCtx.destination);
}catch(e){ audioCtx = null; /* Web Audio unsupported - play() no-ops */ }

// where the sound starts (past any silent lead-in) and the gain that
// brings its loudest 30ms to a common level, capped so it cannot clip
function levelSound(buf){
  const n = buf.length, ch = buf.numberOfChannels, sr = buf.sampleRate;
  const mono = new Float32Array(n);
  for(let c = 0; c < ch; c++){ const d = buf.getChannelData(c); for(let i = 0; i < n; i++) mono[i] += d[i] / ch; }
  let peak = 0;
  for(let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(mono[i]));
  if(peak < 1e-5) return { start: 0, norm: 1 };
  let first = 0;
  while(first < n && Math.abs(mono[first]) < peak * 0.05) first++;
  const w = Math.max(1, Math.round(sr * 0.03));
  let sum = 0, loudest = 0;
  for(let i = 0; i < n; i++){
    sum += mono[i] * mono[i];
    if(i >= w) sum -= mono[i-w] * mono[i-w];
    loudest = Math.max(loudest, sum);
  }
  const rms = Math.sqrt(loudest / Math.min(w, n));
  return { start: Math.max(0, first / sr - 0.003), norm: Math.min(0.22 / Math.max(rms, 1e-4), 0.97 / peak, 20) };
}
// Failure here is not fatal: play() no-ops on a sound with no buffer, so
// a file that will not load leaves that cue silent rather than the game broken.
if(audioCtx) for(const key in SOUNDS){
  fetch('assets/audio/' + SOUNDS[key].file)
    .then(r => r.arrayBuffer())
    .then(bytes => new Promise((ok, no) => audioCtx.decodeAudioData(bytes, ok, no)))
    .then(buf => Object.assign(SOUNDS[key], { buf }, levelSound(buf)))
    .catch(() => {});
}

const lastPlayed = {};
// set by js/ads.js while an ad plays, so the game makes no sound over it
let adPlaying = false;
function setAdPlaying(on){
  adPlaying = !!on;
  if(!audioCtx) return;
  if(adPlaying) audioCtx.suspend().catch(() => {});
  else if(hooks.soundEnabled()) audioCtx.resume().catch(() => {});
}

function play(key, semitones, at, mult){
  try{
    const s = SOUNDS[key];
    if(!s || !s.buf || adPlaying || !hooks.soundEnabled()) return;
    // a burst of the same cue (several pink bricks in one chain) is one
    // sound; a fast swipe's climbing notes differ in pitch, so all play
    const now = performance.now(), id = key + (semitones || 0);
    if(now - (lastPlayed[id] || 0) < 30) return;
    lastPlayed[id] = now;
    if(audioCtx.state === 'suspended') audioCtx.resume();
    const src = audioCtx.createBufferSource();
    const gain = audioCtx.createGain();
    src.buffer = s.buf;
    if(semitones) src.playbackRate.value = Math.pow(2, semitones / 12);
    gain.gain.value = s.gain * s.norm * (mult || 1);
    src.connect(gain);
    gain.connect(audioOut);
    src.start(at ? audioCtx.currentTime + at : 0, s.start);
  }catch(e){ /* ignore */ }
}

// The freeze sound runs for the whole 10-second freeze, but its file is a
// 3-second one-shot: about 2s of sound, then silence, with a wandering level.
// So the part that sounds becomes a seamless loop once, on load: the level is
// evened out, then the tail is crossfaded into the head. Equal-power, because
// the texture is noise-like and so two overlapping takes add as power. Built
// here rather than saved as a file because MP3 and M4A pad their ends with
// silence, which would click at every repeat.
//
// The loop is then laid end to end into one track longer than a freeze and
// played once. AudioBufferSourceNode.loop is deliberately not used: in the
// Chromium 152 we test in, it stuck on the buffer's last 128 samples instead of
// wrapping (a buzz), offline and real-time, with or without loopStart/loopEnd.
const FREEZE_LOOP = { from: 0.1, to: 1.9, blend: 0.45, volume: 0.45, seconds: 11 }; // of the file, then the track
function makeFreezeTrack(buf){
  const sr = buf.sampleRate;
  const from = Math.round(FREEZE_LOOP.from * sr);
  const length = Math.round((FREEZE_LOOP.to - FREEZE_LOOP.from) * sr);
  const blend = Math.round(FREEZE_LOOP.blend * sr);
  const channels = [];
  for(let i = 0; i < buf.numberOfChannels; i++) channels.push(buf.getChannelData(i).subarray(from, from + length));

  // The level around each 10ms step, over about a quarter of a second.
  const hop = Math.round(sr * 0.01);
  const steps = Math.floor(length / hop);
  const power = [];
  for(let s = 0; s < steps; s++){
    let sum = 0;
    for(const c of channels) for(let n = s * hop; n < (s + 1) * hop; n++) sum += c[n] * c[n];
    power.push(sum / hop / channels.length);
  }
  const level = power.map((_, s) => {
    let sum = 0, count = 0;
    for(let j = Math.max(0, s - 12); j <= Math.min(steps - 1, s + 12); j++){ sum += power[j]; count++; }
    return Math.sqrt(sum / count);
  });
  const mean = level.reduce((a, b) => a + b, 0) / steps;
  const evenGain = n => {
    const at = Math.min(n / hop, steps - 1.001), s = Math.floor(at);
    const here = level[s] + (level[s + 1] - level[s]) * (at - s);
    return Math.max(0.5, Math.min(2, mean / here));
  };

  const period = length - blend;
  const track = audioCtx.createBuffer(channels.length, Math.ceil(FREEZE_LOOP.seconds * sr), sr);
  channels.forEach((c, i) => {
    const loop = new Float32Array(period);
    for(let n = 0; n < period; n++){
      const body = c[n] * evenGain(n);
      if(n >= blend){ loop[n] = body; continue; }
      const t = (n + 0.5) / blend, tail = n + period;
      loop[n] = body * Math.sqrt(t) + c[tail] * evenGain(tail) * Math.sqrt(1 - t);
    }
    const out = track.getChannelData(i);
    for(let at = 0; at < out.length; at += period) out.set(loop.subarray(0, Math.min(period, out.length - at)), at);
  });
  return track;
}
let freezeTrack = null;
let freezeVoice = null; // the track while it is playing
if(audioCtx) fetch('assets/audio/freeze-loop.mp3')
  .then(r => r.arrayBuffer())
  .then(bytes => new Promise((ok, no) => audioCtx.decodeAudioData(bytes, ok, no)))
  .then(buf => { freezeTrack = makeFreezeTrack(buf); })
  .catch(() => {});

function startFreezeSound(){
  try{
    if(freezeVoice || !freezeTrack || !hooks.soundEnabled()) return;
    if(audioCtx.state === 'suspended') audioCtx.resume();
    const src = audioCtx.createBufferSource();
    const gain = audioCtx.createGain();
    const now = audioCtx.currentTime;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(FREEZE_LOOP.volume, now + 0.15);
    src.buffer = freezeTrack;
    src.connect(gain);
    gain.connect(audioCtx.destination);
    src.start();
    freezeVoice = { src, gain };
  }catch(e){ /* ignore */ }
}
function stopFreezeSound(){
  if(!freezeVoice) return;
  const { src, gain } = freezeVoice;
  freezeVoice = null;
  try{
    const now = audioCtx.currentTime;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(gain.gain.value, now);
    gain.gain.linearRampToValueAtTime(0, now + 0.35);
    src.stop(now + 0.37);
  }catch(e){ /* ignore */ }
}

// A tap on the results screen skips the reveal to its end. Once it has
// landed, a tap off the buttons does nothing.
resultScreen.addEventListener('click', (e) => {
  if(e.target.closest('button')) return;
  if(resultLanded) resultLanded();
});

// The castle art used to be sized here in JS, preserving the image's own
// aspect ratio. That made sense when it sat in a centred box; inside a tab
// it left a strip of bare background down one side. .home-bg is an <img>
// with object-fit:cover, which is exactly this job done by the browser, so
// the element simply fills its tab and the image crops itself.

// scatter a field of small twinkling stars across the sky portion of the
// home scene; each star gets a random size/position/timing so they
// don't all pulse in unison
(function generateHomeStars(){
  const container = document.getElementById('homeStars');
  if (!container) return;   // no starfield on the castle backdrop
  const STAR_COUNT = 30;
  for(let i=0;i<STAR_COUNT;i++){
    const star = document.createElement('div');
    star.className = 'home-star';
    const size = 1.5 + Math.random()*2.2;
    star.style.width = size + 'px';
    star.style.height = size + 'px';
    star.style.left = (Math.random()*100) + '%';
    star.style.top = (Math.random()*58) + '%'; // keep to the sky region
    star.style.animationDuration = (1.6 + Math.random()*2.4) + 's';
    star.style.animationDelay = (Math.random()*3) + 's';
    container.appendChild(star);
  }
})();


// PLAY opens the mode picker, which home.js owns and which starts the run
// through Game.play(mode). Only the pressed look is the game's.
playToggleBtn.addEventListener('pointerdown', () => playToggleBtn.classList.add('pressed'));
playToggleBtn.addEventListener('pointerup', () => playToggleBtn.classList.remove('pressed'));
playToggleBtn.addEventListener('pointercancel', () => playToggleBtn.classList.remove('pressed'));
playToggleBtn.addEventListener('pointerleave', () => playToggleBtn.classList.remove('pressed'));

for(const mode in BEST_KEYS) bests[mode] = Number(localStorage_safe_get(BEST_KEYS[mode]));
best = bests[gameMode];
coins = Number(localStorage_safe_get('cascadeConnectCoins'));
coinBadgeAmount.textContent = fmtCoins(coins);
bestVal.textContent = fmt(best);

// the charges left on a power-up button. Boosters are never bought mid-run
// (decided 2026-11-05): at 0 the button greys and a tap says where to get
// more - the Shop, between runs.
function updateFreezeBadge(){
  freezeLabel.textContent = Math.max(0, freezeCharges);
  freezeBtn.classList.toggle('depleted', freezeCharges <= 0);
}
function updateBombBadge(){
  bombLabel.textContent = Math.max(0, bombCharges);
  bombBtn.classList.toggle('depleted', bombCharges <= 0);
}
function outOf(btn, what){
  if(window.Reward) Reward.tip(btn, 'Out of ' + what + '!', 'Get more in the Shop after this run.');
  else { btn.classList.add('shake'); setTimeout(() => btn.classList.remove('shake'), 400); }
}
updateFreezeBadge();
updateBombBadge();

function localStorage_safe_get(key){
  try{ return localStorage.getItem(key || 'cascadeConnectBest') || 0; }catch(e){ return 0; }
}
function localStorage_safe_set(v, key){
  try{ localStorage.setItem(key || 'cascadeConnectBest', v); }catch(e){ /* ignore */ }
}
function localStorage_safe_get_flag(key){
  try{ return localStorage.getItem(key) === '1'; }catch(e){ return false; }
}
function localStorage_safe_set_flag(key, v){
  try{ localStorage.setItem(key, v ? '1' : '0'); }catch(e){ /* ignore */ }
}

reduceMotion = localStorage_safe_get_flag('cascadeReduceMotion');
