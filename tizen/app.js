// Saorview TV for Samsung: a guide with the picture in a corner, for Saorview or
// for Freesat, and two buttons that change the TV between them.
//
// The TV only lets an app tune the aerial it is currently on, so the guide lists
// that one, and the buttons switch (switch.js).
(function () {
  'use strict';
  var R = window.RealTV;
  var BASE = 'https://awk.epgsky.com/hawk/linear/';
  var REPORT = '__REPORT__';
  var ROWS = 7, AWAY = 60000;
  var BANDS = ['aerial', 'dish'], NAMES = { aerial: 'Saorview', dish: 'Freesat' };
  var rows = [], services = null, schedules = {}, wanted = {};
  var band = null, selected = 0, top = 0, column = 0, tab = 0, inTabs = false, full = false, playing = -1;
  var switchingSince = 0, logFrom = -1, PAGE = 20;
  var bannerTimer = null, switching = false, retry = null, hiddenAt = 0, pending = null, hint = false, leave = null;

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }
  // The log is kept on the TV, so that a failure can be read afterwards: the
  // Log tab shows it, and a REPORT=1 build sends all of it to the Mac.
  var KEPT = 500, lines = stored('log');
  function stamp() {
    var d = new Date();
    function two(n) { return ('0' + n).slice(-2); }
    return two(d.getDate()) + '/' + two(d.getMonth() + 1) + ' ' + two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds());
  }
  function send(text) {
    if (REPORT.indexOf('http') !== 0) { return; }
    try { var x = new XMLHttpRequest(); x.open('POST', REPORT); x.send(text); } catch (e) {}
  }
  function log(text) {
    lines.push(stamp() + '  ' + text);
    if (lines.length > KEPT) { lines.splice(0, lines.length - KEPT); }
    try { localStorage.setItem('log', JSON.stringify(lines)); } catch (e) {}
    send('realtv: ' + text);
  }
  if (lines.length) { send('--- kept on the TV ---\n' + lines.join('\n')); }
  function note(text) { $('note').textContent = text || ''; }
  function stored(key) { try { return JSON.parse(localStorage.getItem(key)) || []; } catch (e) { return []; } }
  function time(at) { var d = new Date(at); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2); }
  window.onerror = function (message, file, line) { log('error ' + message + ' ' + file + ':' + line); };

  // Channels. The list is read again whenever the aerial may have changed.
  function load(then, failed) {
    tizen.tvchannel.getChannelList(function (found) {
      var read = R.read(found);
      band = read.band;
      // The test app kept the whole aerial list; only its television counts.
      localStorage.setItem(band, JSON.stringify(read.channels));
      var was = rows[selected];
      rows = R.build(band === 'aerial' ? read.channels : [], band === 'dish' ? read.channels : []);
      selected = 0; top = 0; column = 0;
      if (was) { rows.forEach(function (r, i) { if (same(r.tune, was.tune)) { selected = i; } }); }
      log('on the ' + band + ', ' + rows.length + ' channels');
      if (then) { then(); }
      draw();
    }, function (e) {
      note('Couldn’t read the TV’s channels: ' + e.message);
      log('channels failed ' + e.message);
      if (failed) { failed(); }
    }, 'ALL', 0, 3000);
  }

  function same(a, b) { return a.originalNetworkID === b.originalNetworkID && a.programNumber === b.programNumber; }

  function current() {
    try {
      var now = tizen.tvchannel.getCurrentChannel();
      for (var i = 0; i < rows.length; i++) { if (same(rows[i].tune, now)) { return i; } }
    } catch (e) {}
    return -1;
  }

  function tune(r) {
    note('');
    // Say what's on straight away, without waiting for the tuner.
    if (full && rows.indexOf(r) >= 0) { playing = rows.indexOf(r); banner(); }
    var failed = function (e) { note('Couldn’t tune ' + r.name + ': ' + e.message); log('tune failed ' + r.name + ' ' + e.message); load(); };
    try {
      tizen.tvchannel.tune({ major: r.tune.major, minor: r.tune.minor }, {
        onsuccess: function () { playing = current(); log('tuned ' + r.name); draw(); },
        onnosignal: function () { note('No signal on ' + r.name); },
        onprograminforeceived: function () {}
      }, failed);
    } catch (e) { failed(e); }
  }

  function say(html) {
    retry = null;
    logFrom = -1;
    $('ask').className = '';
    $('ask').innerHTML = html || '';
    $('ask').hidden = !html;
  }

  // Changes the TV to the other aerial and comes back to its listing.
  function switchTo(to, guideWait, why) {
    var on = bandNow();
    log('switch to ' + NAMES[to] + ' (' + (why || 'retry') + '): TV is on ' + NAMES[on] + ', guide shows ' + NAMES[band] +
      ', focus ' + document.hasFocus() + ', hidden ' + document.hidden);
    // Asked of the TV each time: what the guide last read can be out of date.
    if (to === on) {
      inTabs = false;
      if (band !== on) { load(function () { playing = current(); }); }
      draw();
      return;
    }
    switching = true;
    switchingSince = Date.now();
    say('<b>Please wait while we switch to ' + NAMES[to] + '…</b><br>' +
      'The TV’s own menus will appear for a few seconds.<br><small>Please don’t touch the remote, unless the TV asks to allow “Real TV”: choose Allow.</small>');
    // Long enough to be read before the menus cover it.
    setTimeout(function () {
      var tries = 0;
      (function press() {
        R.press(to, log, function (sent, failure) {
          // Nothing was pressed: worth one more try.
          // A refusal is the TV's answer: asking again gets the same one.
          if (!sent && !tries++ && !/part way|refused/.test(failure)) { setTimeout(press, 2000); return; }
          front();
          var done = function () { settle(function () { arrived(to, sent, failure); }); };
          // Even unread channels must end the switch, or the remote stays ignored.
          load(done, done);
        }, guideWait, why === 'retry' ? 1000 : 0);
      }());
    }, 1000);
  }

  // Coming back, the TV puts its app bar over the guide a moment later, taking
  // the focus: Back closes it. Done once the guide has kept the focus a while.
  function settle(then) {
    var began = Date.now(), calm = null;
    (function look() {
      var now = Date.now();
      if (now - began > 12000) { then(); return; }
      if (!document.hasFocus()) {
        calm = null;
        // Give the bar time to open fully before closing it.
        setTimeout(function () { if (document.hasFocus()) { look(); } else { log('closing the app bar'); R.tap('KEY_RETURN', look); } }, 700);
        return;
      }
      if (calm === null) { calm = now; }
      if (now - calm < 1500) { setTimeout(look, 250); return; }
      then();
    }());
  }

  function arrived(to, sent, failure) {
    log('arrived: wanted ' + NAMES[to] + ', on ' + NAMES[bandNow()] + ', channels read for ' + NAMES[band]);
    switching = false;
    source();
    playing = current();
    if (band === to) {
      if (leave === to) { log('switched, closing'); close(); return; }
      say('');
      inTabs = false;
      // Start at the top of the new list, with its first channel on.
      selected = 0; top = 0; column = 0;
      if (!playChosen() && rows[0]) { tune(rows[0]); }
      log('switched, ' + (document.hidden ? 'hidden' : 'in front'));
    } else {
      log('SWITCH FAILED, presses ' + (sent ? 'all sent' : 'not sent: ' + failure));
      // Forgotten, or opening the app would never switch again.
      leave = null;
      var why = sent ? 'The buttons were pressed, but the TV stayed where it was.' : /refused/.test(failure) ?
        'The TV’s remote service turned this app away. Check for a TV software update (Settings, Support), or unplug the TV at the wall for a minute, then try again.' : failure;
      say('<b>The TV didn’t switch to ' + NAMES[to] + '.</b><br>' + esc(why) +
        '<br><br><small>OK to try again. Back to close. The Log tab has the details.</small>');
      retry = to;
    }
    draw();
  }

  // The TV's menus were in front; come back to the guide.
  function front() {
    try { tizen.application.launch(tizen.application.getCurrentApplication().appInfo.id, function () {}, function (e) { log('front ' + e.message); }); }
    catch (e) { log('front ' + e.message); }
  }

  function bandOf(channel) {
    return channel.originalNetworkID === 2 || channel.originalNetworkID === 59 ? 'dish' : 'aerial';
  }

  function bandNow() {
    try { return bandOf(tizen.tvchannel.getCurrentChannel()); } catch (e) { log('current channel: ' + e.message); return band; }
  }

  // The kept log on screen, newest page first.
  function showLog(from) {
    var end = Math.max(PAGE, Math.min(lines.length, from));
    say(esc(lines.slice(Math.max(0, end - PAGE), end).join('\n')));
    $('ask').className = 'log';
    logFrom = end;
  }

  // A tile chosen on the TV's home bar names a Saorview channel.
  function chosen() {
    try {
      var data = tizen.application.getCurrentApplication().getRequestedAppControl().appControl.data;
      var payload = JSON.parse([].filter.call(data, function (d) { return d.key === 'PAYLOAD'; })[0].value[0]);
      if (typeof payload.values === 'string') { payload = JSON.parse(payload.values); }
      return payload.key || null;
    } catch (e) { return null; }
  }

  // Tunes the chosen channel, if the TV is on the aerial and lists it.
  function playChosen() {
    var found = rows.filter(function (r) { return R.key(r.name) === pending; })[0];
    if (!pending || band !== 'aerial' || !found) { return false; }
    pending = null;
    // Chosen from the home bar, it is there to be watched.
    inTabs = false; selected = rows.indexOf(found); column = 0;
    playing = selected;
    hint = true;
    setFull(true);
    tune(found);
    return true;
  }

  // The home bar's "Switch TV to": change the aerial, then close, leaving the
  // TV's own live TV. False for any other choice.
  function justSwitch(key) {
    var to = key && key.indexOf('switch:') === 0 && key.slice(7);
    leave = BANDS.indexOf(to) >= 0 ? to : null;
    if (!leave) { return false; }
    pending = null;
    if (full) { setFull(false); }
    log('home bar asked for ' + NAMES[leave]);
    (function go(tries) {
      if (switching) { log('ignored: a switch is already running'); return; }
      if (bandNow() === leave) {
        var seen = '';
        try { var c = tizen.tvchannel.getCurrentChannel(); seen = ' (TV reports ' + c.channelName + ', network ' + c.originalNetworkID + ')'; } catch (e) {}
        log('already on ' + NAMES[leave] + seen + ', closing');
        close();
        return;
      }
      // The home bar may still be up: a press would go to it.
      if (!document.hasFocus() && tries < 10) { setTimeout(function () { go(tries + 1); }, 500); return; }
      switchTo(leave, 2500, 'home bar');
    }(0));
    return true;
  }

  function close() {
    leave = null;
    try { tizen.tvwindow.hide(function () {}, function () {}); } catch (x) {}
    tizen.application.getCurrentApplication().exit();
  }

  function openChosen() {
    var key = chosen();
    // Cleared first: an earlier choice mustn't close the app now.
    leave = null;
    if (!key) { return; }
    if (key.indexOf('switch:') === 0) {
      leave = key.slice(7);
      setTimeout(function () { justSwitch(key); }, 1500);
      return;
    }
    pending = R.key(key);
    // Coming back from the home bar takes a moment.
    setTimeout(function () { if (!switching && !playChosen()) { preferSaorview(); } }, 1500);
  }

  // Updates the tiles; the TV does the same itself every ten minutes.
  function tiles() {
    try {
      var app = tizen.application;
      app.launchAppControl(new tizen.ApplicationControl('http://tizen.org/appcontrol/operation/pick'),
        app.getCurrentApplication().appInfo.packageId + '.service', function () { log('tiles service asked'); }, function (e) { log('tiles ' + e.message); });
    } catch (e) { log('tiles ' + e.message); }
  }

  // This is Saorview TV: opened while the TV is on Freesat, it switches.
  function preferSaorview(tries) {
    if (switching || leave || document.hidden || bandNow() !== 'dish') { return; }
    // Opened from the home bar, which may still be up: a press would go to it.
    tries = typeof tries === 'number' ? tries : 0;
    if (!document.hasFocus() && tries < 10) { setTimeout(function () { preferSaorview(tries + 1); }, 500); return; }
    log('opening on Freesat, switching' + (tries ? ' after waiting for focus' : ''));
    // The guide draws more slowly just after the app has opened.
    switchTo('aerial', 2500, 'opened on Freesat');
  }

  // Has the aerial been switched by hand since we last looked?
  function check() {
    var now;
    if (switching) {
      // Something never answered. Left alone, every later press is ignored.
      if (Date.now() - switchingSince > 90000) { log('switch stuck for 90 s, given up'); switching = false; leave = null; say(''); load(); }
      return;
    }
    try { now = tizen.tvchannel.getCurrentChannel(); } catch (e) { return; }
    var on = bandOf(now);
    if (on === band) { playing = current(); return; }
    log('TV is now on ' + NAMES[on]);
    say('');
    load(function () { playing = current(); if (playing >= 0) { selected = playing; } });
  }

  // The picture. BEHIND the page, or it covers the now and next strip.
  function picture() {
    var rect = full ? ['0px', '0px', '1920px', '1080px'] : ['56px', '150px', '608px', '342px'];
    tizen.tvwindow.show(function () {}, function (e) { note('No picture: ' + e.message); }, rect, 'MAIN', 'BEHIND');
  }

  function source() {
    tizen.systeminfo.getPropertyValue('VIDEOSOURCE', function (v) {
      var tv = [].filter.call(v.connected, function (s) { return s.type === 'TV'; })[0];
      if (tv) { tizen.tvwindow.setSource(tv, picture, picture); }
    }, picture);
  }

  function setFull(on) {
    full = on;
    $('home').hidden = on;
    say('');
    $('banner').hidden = true;
    picture();
    if (on) { banner(); } else { draw(); }
  }

  // Now and next, over the full screen picture.
  function fillBanner() {
    var r = rows[playing >= 0 ? playing : selected];
    if (!r) { return; }
    var on = from(r, 2), now = on[0], next = on[1];
    var done = now ? Math.max(0, Math.min(100, 100 * (Date.now() - now.start) / (now.end - now.start))) : 0;
    $('banner').innerHTML = '<div class="bname">' + r.number + '&ensp;' + esc(r.name) + '<span>' + time(Date.now()) + '</span></div>' +
      (now ? '<div>Now&ensp;' + time(now.start) + ' – ' + time(now.end) + '&ensp;' + esc(now.title) + '</div>' +
        '<div class="bar"><i style="width:' + done + '%"></i></div>' : '<div>Listings loading…</div>') +
      (next ? '<div class="bnext">Next&ensp;' + time(next.start) + '&ensp;' + esc(next.title) + '</div>' : '') +
      (hint ? '<div class="bhint">Press Back for the guide</div>' : '');
  }

  function banner() {
    fillBanner();
    $('banner').hidden = false;
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(function () { $('banner').hidden = true; hint = false; }, 8000);
  }

  // Listings, from Sky's public guide, as the Android Real TV does.
  function get(path, then) {
    var x = new XMLHttpRequest();
    x.open('GET', BASE + path);
    x.timeout = 15000;
    x.onload = function () { try { then(JSON.parse(x.responseText)); } catch (e) { log('guide ' + path + ' ' + e.message); then(null); } };
    x.onerror = x.ontimeout = function () { log('guide failed ' + path); then(null); };
    x.send();
  }

  function loadServices() {
    var found = {};
    // Sky's Irish line-up first, so shared names are the Irish ones; then London.
    (function next(bouquets) {
      if (!bouquets.length) { services = found; draw(); return; }
      get('services/' + bouquets[0], function (j) {
        ((j && j.services) || []).forEach(function (s) { var k = R.key(s.t || ''); if (!found[k]) { found[k] = s.sid; } });
        next(bouquets.slice(1));
      });
    }(['4104/50', '4101/1']));
  }

  function day(offset) {
    var d = new Date(Date.now() + offset * 86400000);
    return '' + d.getFullYear() + ('0' + (d.getMonth() + 1)).slice(-2) + ('0' + d.getDate()).slice(-2);
  }

  function want(sid) {
    if (wanted[sid] > Date.now() - 3 * 3600000) { return; }
    wanted[sid] = Date.now();
    var all = [];
    (function next(days) {
      if (!days.length) { schedules[sid] = all; draw(); return; }
      get('schedule/' + day(days[0]) + '/' + sid, function (j) {
        ((j && j.schedule && j.schedule[0] && j.schedule[0].events) || []).forEach(function (e) {
          all.push({ start: e.st * 1000, end: (e.st + e.d) * 1000, title: e.t || '', about: e.sy || '' });
        });
        next(days.slice(1));
      });
    }([0, 1]));
  }

  function from(r, most) {
    var sid = services && R.sid(services, r.name);
    if (!sid) { return []; }
    want(sid);
    return (schedules[sid] || []).filter(function (p) { return p.end > Date.now(); }).slice(0, most);
  }

  // Drawing.
  function draw() {
    $('clock').textContent = time(Date.now());
    $('tabs').innerHTML = BANDS.map(function (b, i) {
      return '<div class="tab' + (b === band ? ' chosen' : '') + (inTabs && i === tab ? ' on' : '') + '">' + NAMES[b] + '</div>';
    }).join('') + '<div class="tab small' + (inTabs && tab === 2 ? ' on' : '') + '">Log</div><span id="hint">⏯ Play/Pause switches</span>';
    // Listings that arrive while the strip is up fill it in.
    if (full && !$('banner').hidden) { fillBanner(); }
    if (full || !rows.length) { return; }
    if (selected < top) { top = selected; }
    if (selected >= top + ROWS) { top = selected - ROWS + 1; }
    $('grid').innerHTML = rows.slice(top, top + ROWS).map(function (r, n) {
      var i = top + n, on = from(r, 30);
      var first = i === selected ? Math.min(column, Math.max(0, on.length - 2)) : 0;
      var cells = [0, 1].map(function (c) {
        var p = on[first + c];
        var here = i === selected && !inTabs && first + c === column;
        return '<div class="cell' + (here ? ' on' : '') + '">' +
          (p ? '<small>' + time(p.start) + '</small>' + esc(p.title) : c ? '' : 'No listings') + '</div>';
      }).join('');
      return '<div class="row' + (i === selected && !inTabs ? ' on' : '') +
        (i === playing ? ' playing' : '') + '"><div class="ch"><b>' + r.number + '</b>' + esc(r.name) + '</div>' + cells + '</div>';
    }).join('');
    var r = rows[selected], p = from(r, 30)[column];
    $('iname').textContent = r.number + '   ' + r.name + '   ·   ' + r.section;
    $('ititle').textContent = p ? p.title : 'No listings';
    $('itime').textContent = p ? time(p.start) + ' – ' + time(p.end) : '';
    $('iabout').textContent = p ? p.about : '';
  }

  // Remote.
  function move(by) {
    selected = Math.max(0, Math.min(rows.length - 1, selected + by));
    column = 0;
  }

  function step(dir) {
    var next = rows[(playing + dir + rows.length) % rows.length];
    if (next) { selected = rows.indexOf(next); column = 0; tune(next); }
  }

  document.addEventListener('keydown', function (e) {
    var k = e.keyCode, ok = k === 13;
    // The presses that change aerial mustn't move the guide too.
    if (switching) { log('key ' + k + ' ignored: switching'); return; }
    if (!$('ask').hidden && logFrom >= 0) {
      if (k === 38) { showLog(logFrom - PAGE); } else if (k === 40) { showLog(logFrom + PAGE); }
      else if (ok || k === 10009) { say(''); }
      return;
    }
    if (!$('ask').hidden) {
      if (ok && retry) { var to = retry; say(''); switchTo(to, 3000, 'retry'); }
      else if (ok || k === 10009) { say(''); }
      return;
    }
    // Play/Pause swaps between Saorview and Freesat.
    if (k === 10252 || k === 415 || k === 19) {
      if (full) { setFull(false); }
      switchTo(bandNow() === 'aerial' ? 'dish' : 'aerial', 0, 'play/pause');
    } else if (!full && (k === 427 || k === 428)) {
      // In the guide the channel rocker turns a page, as in the TV's own.
      inTabs = false;
      move(k === 427 ? -ROWS : ROWS);
    } else if (k === 427) { step(1); } else if (k === 428) { step(-1); }
    else if (full) {
      if (k === 38) { step(1); } else if (k === 40) { step(-1); }
      else if (k === 39) { banner(); } else if (ok || k === 10009) { setFull(false); }
    } else if (inTabs) {
      if (k === 37) { tab = Math.max(0, tab - 1); } else if (k === 39) { tab = Math.min(2, tab + 1); }
      else if (k === 40 || k === 10009) { inTabs = false; }
      else if (ok && tab === 2) { showLog(lines.length); return; }
      else if (ok) { switchTo(BANDS[tab], 0, 'tab'); }
    } else if (k === 38) {
      if (selected === 0) { inTabs = true; tab = BANDS.indexOf(band); } else { move(-1); }
    } else if (k === 40) { move(1); }
    else if (k === 37) { column = Math.max(0, column - 1); }
    else if (k === 39 && rows[selected]) { column = Math.max(0, Math.min(from(rows[selected], 30).length - 1, column + 1)); }
    else if (ok && rows[selected]) {
      if (selected === playing) { setFull(true); } else { tune(rows[selected]); }
    } else if (k === 10009) {
      try { tizen.tvwindow.hide(function () {}, function () {}); } catch (x) {}
      tizen.application.getCurrentApplication().exit();
    }
    draw();
  });

  window.onload = function () {
    log('opened');
    ['ChannelUp', 'ChannelDown', 'MediaPlayPause', 'MediaPlay', 'MediaPause'].forEach(function (n) { try { tizen.tvinputdevice.registerKey(n); } catch (e) {} });
    source();
    loadServices();
    load(function () {
      playing = current();
      if (playing >= 0) { selected = playing; }
      var key = chosen();
      // Time for the picture to come up first.
      if (key && key.indexOf('switch:') === 0) {
        leave = key.slice(7);
        setTimeout(function () { justSwitch(key); }, 2000);
        return;
      }
      pending = key && R.key(key);
      setTimeout(function () { if (!playChosen()) { preferSaorview(); } }, 2000);
    });
    setInterval(check, 3000);
    window.addEventListener('appcontrol', openChosen);
    tiles();
    setInterval(draw, 30000);
    // Back from the TV's channel list or another app: the picture needs asking for again.
    document.addEventListener('visibilitychange', function () { log(document.hidden ? 'hidden' : 'shown'); if (switching) { return; }
      if (document.hidden) { hiddenAt = Date.now(); try { tizen.tvwindow.hide(function () {}, function () {}); } catch (e) {} }
      else {
        source(); check(); draw();
        // Back after a while away counts as opening it again.
        if (hiddenAt && Date.now() - hiddenAt > AWAY) { setTimeout(preferSaorview, 2000); }
        hiddenAt = 0;
      }
    });
  };
}());
