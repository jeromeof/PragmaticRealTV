// Tries everything an app on the TV can do to drive the TV: the network remote
// in all its forms, the TV's web API, DIAL, and Tizen's own calls. Every answer
// is shown and, in a REPORT build, sent to report.py. Pass keys are never shown.
(function () {
  'use strict';
  var REPORT = '__REPORT__';
  var CHANNEL = 'samsung.remote.control';
  var lan = '';
  var set = { host: 0, port: 0, name: 0, token: true, wait: 60 };
  var HOSTS = ['127.0.0.1', 'localhost', 'network address'];
  var PORTS = [{ scheme: 'ws', port: 8001 }, { scheme: 'wss', port: 8002 }];
  var NAMES = ['Real TV', 'Key Lab', 'SmartThings', 'FreeMyTV', 'a new name each time'];

  function $(id) { return document.getElementById(id); }
  function clean(t) { return String(t).replace(/("token"\s*:\s*)("[^"]*"|\d+)/g, '$1"(hidden)"').replace(/token=[^&\s]+/g, 'token=(hidden)'); }
  function say(text, kind) {
    text = clean(text);
    var d = document.createElement('div'), log = $('log');
    d.textContent = new Date().toTimeString().slice(0, 8) + '  ' + text;
    d.className = kind || '';
    log.insertBefore(d, log.firstChild);
    while (log.childNodes.length > 60) { log.removeChild(log.lastChild); }
    if (REPORT.indexOf('http') === 0) {
      try { var x = new XMLHttpRequest(); x.open('POST', REPORT); x.send('keylab: ' + text); } catch (e) {}
    }
  }
  function why(e) { return (e && (e.name || '') + ' ' + (e.message || '')) || String(e); }
  function attempt(label, f) { try { f(); } catch (e) { say(label + ': threw ' + why(e), 'bad'); } }

  // ---- the network remote ----

  var sock = null, sockKey = '';
  function host(i) { return i === 2 ? lan : HOSTS[i]; }
  function nameOf(i) { return i === 4 ? 'Lab ' + Math.floor(Math.random() * 100000) : NAMES[i]; }
  function address(o) {
    var p = PORTS[o.port], h = host(o.host);
    if (!h) { return ''; }
    var token = o.token && p.port === 8002 ? localStorage.getItem('token') : '';
    return p.scheme + '://' + h + ':' + p.port + '/api/v2/channels/' + (o.channel || CHANNEL) +
      '?name=' + btoa(o.called) + (token ? '&token=' + token : '');
  }
  function drop() {
    if (sock) { sock.onopen = sock.onclose = sock.onerror = sock.onmessage = null; try { sock.close(); } catch (e) {} }
    sock = null; sockKey = '';
  }
  // Opens a connection and calls done(socket or null, what the TV said).
  function connect(o, done, quiet) {
    var url = address(o), began = Date.now(), over = false, open = false, said = [];
    var label = (o.channel ? 'channel ' + o.channel + ' ' : '') + PORTS[o.port].scheme + ' ' + HOSTS[o.host] + ' “' + o.called + '”' + (/token=/.test(url) ? ' +pass key' : '');
    if (!url) { say(label + ': network address unknown', 'bad'); done(null, 'no address'); return; }
    var ws, give;
    function end(ok, result) {
      if (over) { return; }
      over = true; clearTimeout(give);
      say(label + ' → ' + result + ' (' + (Date.now() - began) + ' ms' + (open ? ', socket opened' : '') + ')', ok ? 'ok' : 'bad');
      if (!ok && ws) { ws.onopen = ws.onclose = ws.onerror = ws.onmessage = null; try { ws.close(); } catch (e) {} }
      done(ok ? ws : null, result);
    }
    if (!quiet) { say(label + ': connecting, waiting up to ' + o.wait + ' s. Watch for a question on the TV.'); }
    try { ws = new WebSocket(url); } catch (e) { end(false, 'threw ' + why(e)); return; }
    give = setTimeout(function () { end(false, said.length ? said.join(', ') : 'no answer'); }, o.wait * 1000);
    ws.onopen = function () { open = true; };
    ws.onerror = function () { setTimeout(function () { end(false, said.join(', ') || 'connection error'); }, 50); };
    ws.onclose = function (e) { end(false, (said.join(', ') || 'closed') + ' [close ' + e.code + ']'); };
    ws.onmessage = function (e) {
      var m = {};
      try { m = JSON.parse(e.data); } catch (x) {}
      if (m.data && m.data.token) { localStorage.setItem('token', String(m.data.token)); say('The TV issued a pass key, now saved', 'ok'); }
      said.push(m.event || 'unreadable message');
      if (over) { listen(m); return; }
      if (m.event === 'ms.channel.connect') { ws.onmessage = function (x) { try { listen(JSON.parse(x.data)); } catch (y) {} }; end(true, 'CONNECTED'); }
      else if (m.event === 'ms.channel.timeOut' || m.event === 'ms.channel.unauthorized' || m.event === 'ms.error') { end(false, m.event); }
    };
  }
  // What arrives after connecting: the app list, launch results and so on.
  function listen(m) {
    var list = m.data && m.data.data;
    if (m.event === 'ed.installedApp.get' && list) {
      say('TV lists ' + list.length + ' apps: ' + list.map(function (a) { return a.name + ' [' + a.appId + ']'; }).join(', '), 'ok');
      return;
    }
    say('TV sends ' + JSON.stringify(m).slice(0, 400));
  }
  function chosen() { return { host: set.host, port: set.port, called: nameOf(set.name), token: set.token, wait: set.wait }; }
  function withSocket(then) {
    var key = [set.host, set.port, set.name, set.token].join();
    if (sock && sock.readyState === 1 && sockKey === key) { then(sock); return; }
    drop();
    connect(chosen(), function (ws) { if (ws) { sock = ws; sockKey = key; then(ws); } });
  }
  function send(method, params, label) {
    withSocket(function (ws) { ws.send(JSON.stringify({ method: method, params: params })); say('Sent ' + label); });
  }
  function key(k, cmd) { send('ms.remote.control', { Cmd: cmd || 'Click', DataOfCmd: k, Option: 'false', TypeOfRemote: 'SendRemoteKey' }, (cmd || 'Click') + ' ' + k); }
  function emit(event, data) { send('ms.channel.emit', { event: event, to: 'host', data: data }, event + (data ? ' ' + JSON.stringify(data) : '')); }
  function sequence(last) {
    var keys = ['KEY_GUIDE', 'KEY_COLOR', 'KEY_RIGHT', 'KEY_ENTER', last, 'KEY_ENTER'];
    withSocket(function () {
      (function next(i) { if (i < keys.length) { key(keys[i]); setTimeout(function () { next(i + 1); }, i === 0 ? 2000 : 1000); } }(0));
    });
  }

  // Every way in, one after another, and a table at the end.
  var running = false;
  function matrix(list, title) {
    if (running) { say('Already running'); return; }
    running = true; drop();
    var results = [];
    say('=== ' + title + ': ' + list.length + ' attempts ===', 'head');
    (function next(i) {
      if (i === list.length) {
        running = false;
        results.slice().reverse().forEach(function (r) { say(r.text, r.ok ? 'ok' : 'bad'); });
        say('=== ' + title + ': ' + results.filter(function (r) { return r.ok; }).length + ' of ' + list.length + ' connected ===', 'head');
        return;
      }
      var o = list[i];
      connect(o, function (ws, result) {
        results.push({ ok: !!ws, text: (o.channel ? o.channel + ' ' : '') + PORTS[o.port].scheme + ' ' + HOSTS[o.host] + ' “' + o.called + '”: ' + result });
        if (ws) { try { ws.close(); } catch (e) {} }
        setTimeout(function () { next(i + 1); }, 1500);
      }, true);
    }(0));
  }
  function everyRoute() {
    var list = [];
    [0, 1, 2].forEach(function (h) { [0, 1].forEach(function (p) { list.push({ host: h, port: p, called: 'Key Lab', token: true, wait: 8 }); }); });
    matrix(list, 'Every address and port');
  }
  function everyName() {
    var list = [];
    [0, 1, 2, 3, 4].forEach(function (n) { [0, 1].forEach(function (p) { list.push({ host: 0, port: p, called: nameOf(n), token: false, wait: 8 }); }); });
    matrix(list, 'Every name');
  }
  // If other channels connect but the remote one doesn't, the server is well
  // and only the remote is being held back.
  function otherChannels() {
    matrix(['com.pragmatic.keylab', 'com.samsung.art-app', CHANNEL].map(function (c) {
      return { host: 0, port: 0, called: 'Key Lab', token: false, wait: 8, channel: c };
    }), 'Other channels');
  }

  // ---- the TV's web API and DIAL ----

  function http(method, url, body, then) {
    var x = new XMLHttpRequest(), began = Date.now();
    var label = method + ' ' + url.replace(/^(https?:\/\/)/, '$1');
    x.open(method, url);
    x.timeout = 10000;
    x.onload = function () {
      if (then) { then(x); return; }
      say(label + ' → ' + x.status + ' ' + String(x.responseText).slice(0, 300), x.status < 300 ? 'ok' : 'bad');
    };
    x.onerror = x.ontimeout = function () { say(label + ' → failed after ' + (Date.now() - began) + ' ms (blocked, refused or bad certificate)', 'bad'); };
    attempt(label, function () { x.send(body || null); });
  }
  // Only what is useful: the full description holds the TV's hardware addresses.
  function describe(base) {
    http('GET', base + '/api/v2/', null, function (x) {
      try {
        var all = JSON.parse(x.responseText), d = all.device;
        if (d.ip && !lan) { lan = d.ip; status(); }
        say(base + ' → ' + x.status + ': ' + d.modelName + ', firmware ' + d.firmwareVersion + ', TokenAuthSupport ' + d.TokenAuthSupport +
          ', developerMode ' + d.developerMode + ', supports ' + all.isSupport, 'ok');
      } catch (e) { say(base + ' → ' + x.status + ', unreadable', 'bad'); }
    });
  }
  var APPS = [['YouTube', '111299001912'], ['Netflix', '11101200001'], ['Prime Video', '3201512006785'], ['Browser', 'org.tizen.browser']];
  function rest(method, app) { http(method, 'http://127.0.0.1:8001/api/v2/applications/' + app); }

  // ---- Tizen's own calls ----

  function fields(o) {
    var out = {};
    for (var k in o) { if (typeof o[k] !== 'function') { out[k] = o[k]; } }
    return JSON.stringify(out);
  }
  function currentChannel() {
    attempt('current channel', function () { say('Current channel: ' + fields(tizen.tvchannel.getCurrentChannel()), 'ok'); });
  }
  function channelList(mode) {
    attempt('channel list ' + mode, function () {
      tizen.tvchannel.getChannelList(function (l) {
        say(mode + ': ' + l.length + ' channels. First: ' + l.slice(0, 3).map(fields).join(' | '), 'ok');
      }, function (e) { say(mode + ': ' + why(e), 'bad'); }, mode, 0, 2000);
    });
  }
  function remember(slot) {
    attempt('remember', function () {
      var c = tizen.tvchannel.getCurrentChannel();
      localStorage.setItem('channel.' + slot, fields(c));
      say('Remembered as ' + slot + ': ' + fields(c), 'ok');
    });
  }
  // All the fields that identify a broadcast, or only the channel number.
  function tune(slot, all) {
    var c = JSON.parse(localStorage.getItem('channel.' + slot) || 'null');
    if (!c) { say('Nothing remembered as ' + slot + ' yet', 'bad'); return; }
    var option = {};
    (all ? ['major', 'minor', 'ptc', 'sourceID', 'programNumber', 'transportStreamID', 'originalNetworkID'] : ['major', 'minor'])
      .forEach(function (k) { if (c[k] !== undefined && c[k] !== null) { option[k] = c[k]; } });
    say('Tuning to ' + slot + ' with ' + JSON.stringify(option));
    attempt('tune', function () {
      var after = function () { setTimeout(currentChannel, 2000); };
      tizen.tvchannel.tune(option, {
        onsuccess: function () { say('tune: success', 'ok'); after(); },
        onnosignal: function () { say('tune: no signal', 'bad'); after(); },
        onprograminforeceived: function () {}
      }, function (e) { say('tune: ' + why(e), 'bad'); });
    });
  }
  function sources(then) {
    attempt('video sources', function () {
      tizen.systeminfo.getPropertyValue('VIDEOSOURCE', function (v) { then(v); }, function (e) { say('video sources: ' + why(e), 'bad'); });
    });
  }
  function toTv() {
    sources(function (v) {
      var tv = (v.connected || []).concat(v.disconnected || []).filter(function (s) { return s.type === 'TV'; })[0];
      if (!tv) { say('No TV source listed', 'bad'); return; }
      attempt('setSource', function () {
        tizen.tvwindow.setSource(tv, function () { say('setSource TV: done', 'ok'); }, function (e) { say('setSource TV: ' + why(e), 'bad'); });
      });
    });
  }
  function installed() {
    attempt('installed apps', function () {
      tizen.application.getAppsInfo(function (l) {
        say(l.length + ' apps: ' + l.map(function (a) { return a.name + ' [' + a.id + ']'; }).join(', '), 'ok');
      }, function (e) { say('installed apps: ' + why(e), 'bad'); });
    });
  }
  function launch(id, operation) {
    var label = (operation ? 'launchAppControl ' : 'launch ') + id;
    var ok = function () { say(label + ': accepted', 'ok'); }, no = function (e) { say(label + ': ' + why(e), 'bad'); };
    attempt(label, function () {
      if (operation) { tizen.application.launchAppControl(new tizen.ApplicationControl(operation), id, ok, no); }
      else { tizen.application.launch(id, ok, no); }
    });
  }
  function registerable() {
    attempt('keys', function () {
      say('Keys an app can receive: ' + tizen.tvinputdevice.getSupportedKeys().map(function (k) { return k.name + '=' + k.code; }).join(' '), 'ok');
    });
  }

  // ---- the secure port, certificate not checked (the background service) ----

  function unchecked(kind, address) {
    if (!address) { say('Network address unknown', 'bad'); return; }
    var label = (kind === 'api' ? 'https ' : 'wss ') + address + ', certificate not checked';
    attempt('service', function () { tizen.application.launch('PragKeyLab.service', function () {}, function (e) { say('service: ' + why(e), 'bad'); }); });
    // A moment for the service to start listening.
    setTimeout(function () {
      http('GET', 'http://127.0.0.1:47940/' + kind + '?host=' + address, null, function (x) {
        var r = JSON.parse(x.responseText);
        say(label + ' → ' + r.result, /answered 200|channel\.connect/.test(r.result) ? 'ok' : 'bad');
        if (r.certificate) { say(label + ' certificate: ' + JSON.stringify(r.certificate)); }
      });
    }, 1500);
  }
  function allUnchecked() {
    ['127.0.0.1', 'localhost', lan].forEach(function (h, i) {
      setTimeout(function () { unchecked('api', h); }, i * 3000);
      setTimeout(function () { unchecked('remote', h); }, i * 3000 + 1000);
    });
  }

  // ---- switching faster ----

  function band() {
    try { var id = tizen.tvchannel.getCurrentChannel().originalNetworkID; return id === 2 || id === 59 ? 'Freesat' : 'Saorview'; }
    catch (e) { say('current channel: ' + why(e), 'bad'); return ''; }
  }
  // Pause after GUIDE, then between the rest, in ms.
  var SPEEDS = [[2000, 1000], [1500, 700], [1000, 500], [800, 300], [600, 200]];
  var busy = false;
  function front() { attempt('front', function () { tizen.application.launch(tizen.application.getCurrentApplication().appInfo.id, function () {}, function (e) { say('front: ' + why(e), 'bad'); }); }); }
  // Switches to the other one and says whether the TV got there.
  function timed(speed, fromService, done) {
    var from = band(), began = Date.now();
    if (!from || busy) { if (done) { done(false); } return; }
    busy = true;
    var keys = ['KEY_GUIDE', 'KEY_COLOR', 'KEY_RIGHT', 'KEY_ENTER', from === 'Freesat' ? 'KEY_UP' : 'KEY_DOWN', 'KEY_ENTER'];
    var label = (fromService ? 'Service' : 'App') + ' ' + speed[0] + '/' + speed[1] + ' from ' + from;
    say(label + ': pressing. Leave the remote alone.');
    function finish(sent) {
      var pressed = Date.now() - began;
      front();
      setTimeout(function () {
        var now = band(), ok = !!now && now !== from;
        say(label + ' → ' + (ok ? 'WORKED, now ' + now : 'did not switch') + '; presses took ' + pressed + ' ms (' + sent + ')', ok ? 'ok' : 'bad');
        if (!ok) { key('KEY_RETURN'); setTimeout(function () { key('KEY_RETURN'); }, 1000); }
        setTimeout(function () { busy = false; if (done) { done(ok); } }, ok ? 0 : 2500);
      }, 4000);
    }
    if (fromService) {
      attempt('service', function () { tizen.application.launch('PragKeyLab.service', function () {}); });
      setTimeout(function () {
        began = Date.now();
        http('GET', 'http://127.0.0.1:47940/press?keys=' + keys.join() + '&guide=' + speed[0] + '&step=' + speed[1], null, function (x) { finish(JSON.parse(x.responseText).result); });
      }, 1500);
    } else {
      drop();
      withSocket(function () {
        began = Date.now();
        (function next(i) {
          if (i === keys.length) { finish('sent'); return; }
          key(keys[i]);
          setTimeout(function () { next(i + 1); }, i === 0 ? speed[0] : speed[1]);
        }(0));
      });
    }
  }
  // Each speed there and back, quicker until one fails.
  function fastest(fromService) {
    var best = null;
    (function next(i, go) {
      if (i === SPEEDS.length) { end(); return; }
      timed(SPEEDS[i], fromService, function (ok) {
        if (!ok) { end(); return; }
        if (go === 0) { setTimeout(function () { next(i, 1); }, 4000); return; }
        best = SPEEDS[i];
        setTimeout(function () { next(i + 1, 0); }, 4000);
      });
    }(0, 0));
    function end() {
      say('=== Fastest that worked both ways' + (fromService ? ' from the service: ' : ' from the app: ') + (best ? best[0] + '/' + best[1] + ' ms' : 'none') + ' ===', 'head');
    }
  }
  // Is there one button that changes over by itself?
  function oneKey() {
    var list = ['KEY_ANTENA', 'KEY_DTV', 'KEY_DTV_SIGNAL', 'KEY_TV'];
    (function next(i) {
      if (i === list.length) { say('=== One-button test finished ===', 'head'); return; }
      var from = band();
      key(list[i]);
      setTimeout(function () {
        front();
        setTimeout(function () {
          var now = band();
          say(list[i] + ': ' + (now === from ? 'still ' + now : 'CHANGED to ' + now), now === from ? '' : 'ok');
          next(i + 1);
        }, 2000);
      }, 4000);
    }(0));
  }

  // ---- the menu ----

  function cycle(field, count) { return function () { set[field] = (set[field] + 1) % count; drop(); status(); draw(); }; }
  function keyItems(names) { return names.map(function (k) { return [k, function () { key('KEY_' + k); }]; }); }
  var MENU = [
    ['1 Automatic tests', function () {
      return [['Every address and port', everyRoute], ['Every name', everyName], ['Other channels', otherChannels],
        ['TV description, all addresses', function () { ['http://127.0.0.1:8001', 'http://localhost:8001', 'https://127.0.0.1:8002'].concat(lan ? ['http://' + lan + ':8001', 'https://' + lan + ':8002'] : []).forEach(describe); }]];
    }],
    ['2 Connection', function () {
      return [['Address: ' + HOSTS[set.host], cycle('host', 3)], ['Port: ' + PORTS[set.port].scheme + ' ' + PORTS[set.port].port, cycle('port', 2)],
        ['Name: ' + NAMES[set.name], cycle('name', 5)],
        ['Use pass key: ' + (set.token ? 'yes' : 'no'), function () { set.token = !set.token; drop(); status(); draw(); }],
        ['Connect (waits 60 s)', function () { drop(); withSocket(function () {}); }],
        ['Forget pass key', function () { localStorage.removeItem('token'); drop(); status(); say('Pass key forgotten'); }]];
    }],
    ['3 Remote keys', function () {
      return [['Switch: Saorview', function () { sequence('KEY_UP'); }], ['Switch: Freesat', function () { sequence('KEY_DOWN'); }]]
        .concat(keyItems(['GUIDE', 'MENU', 'HOME', 'SOURCE', 'INFO', 'UP', 'DOWN', 'LEFT', 'RIGHT', 'ENTER', 'RETURN', 'VOLUP', 'VOLDOWN', 'CHUP', 'CHDOWN']));
    }],
    ['4 Other commands', function () {
      return [['Hold GUIDE 1 s', function () { key('KEY_GUIDE', 'Press'); setTimeout(function () { key('KEY_GUIDE', 'Release'); }, 1000); }],
        ['KEY_COLOR', function () { key('KEY_COLOR'); }], ['KEY_TV', function () { key('KEY_TV'); }], ['KEY_DTV', function () { key('KEY_DTV'); }],
        ['KEY_ANTENA', function () { key('KEY_ANTENA'); }], ['KEY_CH_LIST', function () { key('KEY_CH_LIST'); }],
        ['Ask for app list', function () { emit('ed.installedApp.get'); }],
        ['Launch YouTube (deep link)', function () { emit('ed.apps.launch', { appId: '111299001912', action_type: 'DEEP_LINK' }); }],
        ['Launch Netflix (native)', function () { emit('ed.apps.launch', { appId: '11101200001', action_type: 'NATIVE_LAUNCH' }); }]];
    }],
    ['5 Web API and DIAL', function () {
      var list = [];
      APPS.forEach(function (a) { list.push(['Status of ' + a[0], function () { rest('GET', a[1]); }]); list.push(['Open ' + a[0], function () { rest('POST', a[1]); }]); });
      list.push(['Close YouTube', function () { rest('DELETE', APPS[0][1]); }]);
      list.push(['DIAL 8001 YouTube status', function () { http('GET', 'http://127.0.0.1:8001/ws/apps/YouTube'); }]);
      list.push(['DIAL 8001 open YouTube', function () { http('POST', 'http://127.0.0.1:8001/ws/apps/YouTube', ''); }]);
      list.push(['DIAL 8080 YouTube status', function () { http('GET', 'http://127.0.0.1:8080/ws/apps/YouTube'); }]);
      return list;
    }],
    ['6 Tuner (no remote)', function () {
      return [['Current channel', currentChannel], ['Channel list: ALL', function () { channelList('ALL'); }], ['Channel list: DIGITAL', function () { channelList('DIGITAL'); }],
        ['Remember as SAORVIEW', function () { remember('saorview'); }], ['Remember as FREESAT', function () { remember('freesat'); }],
        ['Tune SAORVIEW, all details', function () { tune('saorview', true); }], ['Tune SAORVIEW, number only', function () { tune('saorview', false); }],
        ['Tune FREESAT, all details', function () { tune('freesat', true); }],
        ['Video sources', function () { sources(function (v) { say('Sources: ' + JSON.stringify(v), 'ok'); }); }], ['Set source: TV', toTv]];
    }],
    ['7 Apps and Tizen', function () {
      return [['Installed apps', installed], ['Keys an app can receive', registerable],
        ['Launch TV viewer', function () { launch('org.tizen.tv-viewer'); }], ['Launch HbbTV viewer', function () { launch('org.tizen.hbbtv'); }],
        ['Launch Browser', function () { launch('org.tizen.browser'); }],
        ['Netflix: launch', function () { launch('org.tizen.netflix-app'); }],
        ['Netflix: app control', function () { launch('org.tizen.netflix-app', 'http://tizen.org/appcontrol/operation/default'); }]];
    }],
    ['8 Certificate ignored', function () {
      return [['All three addresses', allUnchecked],
        ['https 127.0.0.1', function () { unchecked('api', '127.0.0.1'); }], ['https network address', function () { unchecked('api', lan); }],
        ['wss localhost', function () { unchecked('remote', 'localhost'); }], ['wss network address', function () { unchecked('remote', lan); }]];
    }],
    ['9 Faster switching', function () {
      var list = [['One button? (4 keys)', oneKey], ['Find fastest: from app', function () { fastest(false); }], ['Find fastest: from service', function () { fastest(true); }]];
      SPEEDS.forEach(function (sp) { list.push(['Switch ' + sp[0] + '/' + sp[1] + ': service', function () { timed(sp, true); }]); });
      return list;
    }]
  ];

  var section = 0, item = 0, column = 0, TALL = 18;
  function items() { return MENU[section][1](); }
  function draw() {
    $('menu').innerHTML = MENU.map(function (m, i) { return '<div class="b' + (i === section ? ' open' : '') + (column === 0 && i === section ? ' on' : '') + '">' + m[0] + '</div>'; }).join('');
    var list = items(), from = Math.max(0, item - TALL + 1);
    $('items').innerHTML = list.slice(from, from + TALL).map(function (m, i) { return '<div class="b' + (column === 1 && from + i === item ? ' on' : '') + '">' + m[0] + '</div>'; }).join('');
  }
  function status() {
    $('status').textContent = 'Using ' + PORTS[set.port].scheme + ' ' + (host(set.host) || '?') + ' as “' + NAMES[set.name] + '”. TV address ' + (lan || 'unknown') +
      '. Pass key ' + (localStorage.getItem('token') ? 'saved' : 'none') + '.';
  }

  // Keys sent to the TV come back to whatever is in front, often this app. They
  // are shown, and for a moment don't move the cursor.
  var sentAt = 0, raw = WebSocket.prototype.send;
  WebSocket.prototype.send = function (d) { sentAt = Date.now(); return raw.call(this, d); };
  document.addEventListener('keydown', function (e) {
    var k = e.keyCode;
    if (Date.now() - sentAt < 700) { say('The key arrived here (code ' + k + ')', 'ok'); e.preventDefault(); return; }
    var count = items().length;
    if (k === 37) { column = 0; }
    else if (k === 39) { column = 1; item = 0; }
    else if (k === 38) { if (column) { item = (item + count - 1) % count; } else { section = (section + MENU.length - 1) % MENU.length; item = 0; } }
    else if (k === 40) { if (column) { item = (item + 1) % count; } else { section = (section + 1) % MENU.length; item = 0; } }
    else if (k === 13) { if (column) { attempt('button', items()[item][1]); } else { column = 1; item = 0; } }
    else if (k === 10009) { if (column) { column = 0; } else { attempt('exit', function () { tizen.application.getCurrentApplication().exit(); }); } }
    draw();
  });
  document.addEventListener('visibilitychange', function () { say(document.hidden ? 'Something covered the app' : 'App in front again'); });

  window.onload = function () {
    draw(); status();
    say('Key Lab 2: pick a group with up/down, then right. Start with “1 Automatic tests”.', 'head');
    describe('http://127.0.0.1:8001');
  };
}());
