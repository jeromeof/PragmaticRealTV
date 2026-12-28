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
  // While the TV's menus cover the app it only wakes about once a second, and
  // presses sent without letting go arrive all together. So one step a second.
  // A second between presses: closer and the TV can miss one, when its menus
  // aren't already slowing the app to about that.
  var STEP = 1000;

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

  // Calls done(true) once every press is sent, or done(false) if the TV's remote
  // never answered.
  R.press = function (band, log, done, guideWait) {
    var ws, started = false, over = false;
    var give = setTimeout(function () { finish(false); }, 8000);
    function finish(sent) {
      if (over) { return; }
      over = true;
      clearTimeout(give);
      try { ws.close(); } catch (e) {}
      done(sent);
    }
    try { ws = new WebSocket('ws://127.0.0.1:8001/api/v2/channels/samsung.remote.control?name=' + btoa('Real TV')); }
    catch (e) { finish(false); return; }
    ws.onerror = function () { if (!started) { finish(false); } };
    ws.onmessage = function (e) {
      if (started || JSON.parse(e.data).event !== 'ms.channel.connect') { return; }
      started = true;
      clearTimeout(give);
      var steps = R.plan(band), began = Date.now();
      function send(keys) {
        keys.forEach(function (key) {
          log('press ' + key + ' at ' + (Date.now() - began));
          // 'Press:KEY_X' holds a key down and 'Release:KEY_X' lets it go.
          var part = key.split(':');
          ws.send(JSON.stringify({ method: 'ms.remote.control', params: { Cmd: part[1] ? part[0] : 'Click',
            DataOfCmd: part[1] || key, Option: 'false', TypeOfRemote: 'SendRemoteKey' } }));
        });
      }
      // The TV can't be asked about the change while its guide is open, so one
      // step after the last OK is the end: coming to the front closes the guide.
      (function next(i) {
        if (i === steps.length) { finish(true); return; }
        send(steps[i]);
        // The guide takes a moment to open.
        setTimeout(function () { next(i + 1); }, i === 0 ? guideWait || 2000 : STEP);
      }(0));
    };
  };

  if (typeof module !== 'undefined') { module.exports = R; }
}(typeof window !== 'undefined' ? window : global));
