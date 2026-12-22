/*
 * Keeps the save safe on iPhone. The game stores everything in localStorage,
 * which lives in the web view's cache and which iOS may wipe when the phone
 * runs low on space - silently losing coins, bests and castles. So every
 * write is mirrored into Capacitor Preferences (real app storage, kept
 * until the app is deleted), and a launch that finds localStorage wiped
 * puts the save back and starts once more.
 *
 * Loaded first, before any script reads the save. In a plain browser there
 * is no plugin and this does nothing.
 *
 * How a wipe is told apart from a first launch: MARK is set in localStorage
 * once mirroring has begun. No MARK but keys in Preferences = wiped.
 * While that check is pending (a few ms at launch) writes are held, not
 * mirrored, so the defaults a fresh start writes can never overwrite the
 * saved values before they are put back.
 */
(function(){
  const P = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.Preferences;
  let ls;
  try{ ls = window.localStorage; }catch(e){ return; }
  if(!P || !ls || typeof P.keys !== 'function') return;

  const MARK = 'cabSaveMirror';
  const proto = Storage.prototype;
  const set = proto.setItem, rm = proto.removeItem, clr = proto.clear;
  let held = [];   // writes made before the check finished; null once it has

  const send = op => {
    try{
      (op[0] === 'set' ? P.set({ key: op[1], value: op[2] })
        : op[0] === 'remove' ? P.remove({ key: op[1] })
        : P.clear()).catch(() => {});
    }catch(e){}
  };
  const mirror = op => { if(held) held.push(op); else send(op); };

  proto.setItem = function(k, v){ set.call(this, k, v); if(this === ls) mirror(['set', String(k), String(v)]); };
  proto.removeItem = function(k){ rm.call(this, k); if(this === ls) mirror(['remove', String(k)]); };
  proto.clear = function(){
    clr.call(this);
    if(this === ls){ set.call(ls, MARK, '1'); mirror(['clear']); }
  };

  P.keys().then(async ({ keys }) => {
    if(ls.getItem(MARK) === null && keys.length){
      // wiped: put every saved value back, then start again on the real save
      for(const key of keys){
        const { value } = await P.get({ key });
        if(value !== null && value !== undefined) set.call(ls, key, value);
      }
      set.call(ls, MARK, '1');
      held = [];   // the fresh start's defaults are thrown away
      location.reload();
      return;
    }
    if(ls.getItem(MARK) === null){
      // first launch with mirroring: copy the whole save across once
      for(let i = 0; i < ls.length; i++){
        const key = ls.key(i);
        await P.set({ key, value: ls.getItem(key) });
      }
      set.call(ls, MARK, '1');
    }
    const later = held; held = null;
    later.forEach(send);
  }).catch(() => { const later = held || []; held = null; later.forEach(send); });
})();
