// Puts what's on Saorview's main channels in the row above the app's icon on
// the TV's home bar. The TV starts this every ten minutes, app open or not.
var https = require('https');

// The name each channel has on the aerial, and Sky's id for its listings.
var CHANNELS = [
  ['RTÉ One', 2816], ['RTÉ2', 1270], ['Virgin Media 1', 3881], ['TG4', 4034],
  ['Virgin Media 2', 1046], ['Virgin Media 3', 2817], ['Virgin Media 4', 1316], ['RTÉ News', 2804]
];

// Drawn by icon.py. They must be web addresses: one picture inside the app, or
// inside the data, and the TV rejects the whole row without saying so.
var ART = 'https://raw.githubusercontent.com/jeromeof/PragmaticRealTV/main/tizen/tiles/';

// Changes the TV's aerial without staying in the app.
function switches() {
  // Only Freesat: opening the app, or picking a channel, already goes to
  // Saorview.
  return [{ title: 'Freesat', subtitle: 'Switch to Freesat', image_url: ART + 'wide_dish.jpg', image_ratio: '16by9',
    action_data: JSON.stringify({ key: 'switch:dish' }), is_playable: true }];
}

// build.sh REPORT=1 has it say what the TV made of the tiles.
var REPORT = '__REPORT__';
function log(text, done) {
  if (REPORT.indexOf('http') !== 0) { if (done) { done(); } return; }
  try {
    var to = require('url').parse(REPORT);
    to.method = 'POST';
    var req = require('http').request(to, function (res) { res.resume(); if (done) { done(true); } });
    req.on('error', function () { if (done) { done(); } });
    req.end('realtv service: ' + text);
  } catch (e) { if (done) { done(); } }
}

log('loaded, node ' + (typeof process !== 'undefined' ? process.version : '?'));
process.on && process.on('uncaughtException', function (e) { log('crashed: ' + e.message); });

function two(n) { return ('0' + n).slice(-2); }
function time(at) { var d = new Date(at); return two(d.getHours()) + ':' + two(d.getMinutes()); }
function day(at) { var d = new Date(at); return '' + d.getFullYear() + two(d.getMonth() + 1) + two(d.getDate()); }

// The tile for a channel, from its listings. Null when nothing is on.
function tile(name, events, now) {
  var i, e, next;
  for (i = 0; i < events.length; i++) {
    e = events[i];
    if (e.st * 1000 <= now && (e.st + e.d) * 1000 > now) {
      next = events[i + 1];
      return {
        title: e.t,
        subtitle: name + ' · until ' + time((e.st + e.d) * 1000) + (next ? ', then ' + next.t : ''),
        image_url: 'https://images.metadata.sky.com/pd-image/' + e.programmeuuid + '/16-9/456',
        image_ratio: '16by9',
        action_data: JSON.stringify({ key: name }),
        is_playable: true
      };
    }
  }
  return null;
}

// A request that fails is tried once more: a channel without listings has no
// tile, and the row would then start at the next one.
function get(path, done, again) {
  var over = false;
  function end(value) {
    if (over) { return; }
    over = true;
    if (value) { done(value); }
    else if (again) { log('no listings from ' + path); done([]); }
    else { get(path, done, true); }
  }
  try {
    var req = https.get('https://awk.epgsky.com/hawk/linear/' + path, function (res) {
      var parts = [];
      res.on('data', function (d) { parts.push(d); });
      res.on('end', function () {
        try { end(JSON.parse(Buffer.concat(parts).toString('utf8')).schedule[0].events); } catch (e) { end(null); }
      });
    });
    req.on('error', function () { end(null); });
    req.setTimeout(15000, function () { req.abort(); end(null); });
  } catch (e) { end(null); }
}

// Yesterday's listings too: what's on just after midnight started then.
function events(sid, now, done) {
  get('schedule/' + day(now - 86400000) + '/' + sid, function (before) {
    get('schedule/' + day(now) + '/' + sid, function (today) { done(before.concat(today)); });
  });
}

var busy = false;
function publish() {
  if (busy) { return; }
  busy = true;
  listings();
}
function listings() {
  log('started');
  var now = Date.now(), tiles = [], left = CHANNELS.length;
  function finish() {
    busy = false;
    try { tizen.application.getCurrentApplication().exit(); } catch (e) {}
  }
  CHANNELS.forEach(function (c, i) {
    events(c[1], now, function (list) {
      tiles[i] = tile(c[0], list, now);
      if (--left) { return; }
      var shown = tiles.filter(Boolean);
      // The switches are there even when the listings can't be fetched.
      var sections = [{ title: 'Switch to', tiles: switches() }];
      if (shown.length) { sections.push({ title: 'On Saorview at ' + time(now), tiles: shown }); }
      try {
        webapis.preview.setPreviewData(JSON.stringify({ sections: sections }),
          function () { log('tiles set, ' + shown.length + ' on now', finish); },
          function (e) { log('tiles refused: ' + e.name + ' ' + e.message, finish); });
      } catch (e) { log('tiles failed: ' + e.message, finish); }
    });
  });
}

if (typeof module !== 'undefined') {
  module.exports.onStart = publish;
  module.exports.onRequest = publish;
  module.exports.onExit = function () {};
  module.exports.tile = tile;
}
