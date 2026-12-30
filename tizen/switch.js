// Changes between the dish and the aerial. Samsung gives apps no call for it,
// so this presses the TV's own menu buttons through its network remote, which
// an app on the TV may use without being asked about.
//
// The presses match a UE55NU8000 (2018): Guide, the four-colour button, right to
// "Aerial Type", OK, then up for Terrestrial or down for Freesat. A firmware
// update that rearranges the guide would break them.
(function (root) {
  'use strict';
  var R = root.RealTV || (root.RealTV = {});
  // The pause after GUIDE, which takes a moment to open, then between the other
  // presses. Timed on a UE55NU8000 in December 2026: 1500 and 700 work both ways
  // and take about 7 s, against 12 s at 2000 and 1000; after only 800 the TV
  // didn't switch. While its menus cover the app it wakes about once a second,
  // so shorter pauses save nothing more.
  var GUIDE = 1500, STEP = 700;

  R.keys = function (band) {
    return ['KEY_GUIDE', 'KEY_COLOR', 'KEY_RIGHT', 'KEY_ENTER', band === 'aerial' ? 'KEY_UP' : 'KEY_DOWN', 'KEY_ENTER'];
  };

  // One press to a step: presses sent together are taken as one.
  R.plan = function (band) {
    return R.keys(band).map(function (k) { return [k]; });
  };

  // One press on its own. done is called whether or not the TV answered.
  R.tap = function (key, done) {
    var ws, over = false;
    var give = setTimeout(finish, 5000);
    function finish() {
      if (over) { return; }
      over = true;
      clearTimeout(give);
      try { ws.close(); } catch (e) {}
      done();
    }
    try { ws = new WebSocket('ws://127.0.0.1:8001/api/v2/channels/samsung.remote.control?name=' + btoa('Real TV')); }
    catch (e) { finish(); return; }
    ws.onerror = finish;
    ws.onmessage = function (e) {
      if (JSON.parse(e.data).event !== 'ms.channel.connect') { return; }
      ws.send(JSON.stringify({ method: 'ms.remote.control',
        params: { Cmd: 'Click', DataOfCmd: key, Option: 'false', TypeOfRemote: 'SendRemoteKey' } }));
      setTimeout(finish, 800);
    };
  };

  // Calls done(true) once every press is sent, or done(false, why) if the TV's
  // remote wouldn't take them. Every step is logged, to find out which.
  R.press = function (band, log, done, guideWait, step) {
    var ws, started = false, over = false;
    // Long enough for someone to answer, should the TV ask whether to allow it.
    var give = setTimeout(function () { finish(false, 'the TV’s remote service didn’t answer in 35 s'); }, 35000);
    function finish(sent, why) {
      if (over) { return; }
      over = true;
      clearTimeout(give);
      log('remote ' + (sent ? 'done' : 'failed: ' + why));
      try { ws.close(); } catch (e) {}
      done(sent, why);
    }
    log('remote connecting');
    try { ws = new WebSocket('ws://127.0.0.1:8001/api/v2/channels/samsung.remote.control?name=' + btoa('Real TV')); }
    catch (e) { finish(false, 'no connection: ' + e.message); return; }
    ws.onopen = function () { log('remote open'); };
    ws.onerror = function () { log('remote error, state ' + ws.readyState); if (!started) { finish(false, 'the connection to the TV’s remote service failed'); } };
    ws.onclose = function (e) { if (!over) { finish(false, 'the connection closed (' + (e && e.code) + ')' + (started ? ' part way' : '')); } };
    ws.onmessage = function (e) {
      var event = '';
      try { event = JSON.parse(e.data).event; } catch (x) {}
      log('remote says ' + (event || String(e.data).slice(0, 120)));
      if (started) { return; }
      if (event === 'ms.channel.unauthorized' || event === 'ms.channel.timeOut') { finish(false, 'the TV refused the remote: ' + event); return; }
      if (event !== 'ms.channel.connect') { return; }
      started = true;
      clearTimeout(give);
      var steps = R.plan(band), began = Date.now();
      function send(keys) {
        keys.forEach(function (key) {
          log('press ' + key + ' at ' + (Date.now() - began) + ' ms, socket ' + ws.readyState + ', focus ' + focused());
          // 'Press:KEY_X' holds a key down and 'Release:KEY_X' lets it go.
          var part = key.split(':');
          ws.send(JSON.stringify({ method: 'ms.remote.control', params: { Cmd: part[1] ? part[0] : 'Click',
            DataOfCmd: part[1] || key, Option: 'false', TypeOfRemote: 'SendRemoteKey' } }));
        });
      }
      // The TV can't be asked about the change while its guide is open, so one
      // step after the last OK is the end: coming to the front closes the guide.
      (function next(i) {
        if (over) { return; }
        if (i === steps.length) { finish(true); return; }
        send(steps[i]);
        setTimeout(function () { next(i + 1); }, i === 0 ? guideWait || GUIDE : step || STEP);
      }(0));
    };
  };
  function focused() { return typeof document !== 'undefined' && document.hasFocus() ? 'ours' : 'elsewhere'; }

  if (typeof module !== 'undefined') { module.exports = R; }
}(typeof window !== 'undefined' ? window : global));
