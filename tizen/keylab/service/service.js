// Tries the TV's secure port with the certificate not checked, which a page
// can't do. Only ever to the TV's own addresses, and it sends no keys.
'use strict';
var net = require('net'), http = require('http'), https = require('https'), tls = require('tls'), crypto = require('crypto'), os = require('os'), url = require('url');
var PORT = 47940, server = null;

function ours(host) {
  if (host === '127.0.0.1' || host === 'localhost') { return true; }
  var all = os.networkInterfaces();
  return Object.keys(all).some(function (n) { return all[n].some(function (a) { return a.address === host; }); });
}

// What the certificate says it is for: the likely reason a page refuses it.
function certificate(socket) {
  var c = socket.getPeerCertificate() || {};
  return { name: c.subject && c.subject.CN, also: c.subjectaltname || '', issuer: c.issuer && c.issuer.CN,
    until: c.valid_to, checked: socket.authorized ? 'passes' : String(socket.authorizationError) };
}

function api(host, done) {
  var request = https.get({ host: host, port: 8002, path: '/api/v2/', rejectUnauthorized: false, agent: false }, function (res) {
    var cert = certificate(res.socket);
    res.resume();
    done({ result: 'answered ' + res.statusCode, certificate: cert });
  });
  request.setTimeout(8000, function () { request.abort(); });
  request.on('error', function (e) { done({ result: 'failed: ' + e.message }); });
}

// Just enough of a WebSocket to read the TV's first message.
function remote(host, done) {
  var got = new Buffer(0), cert = null, over = false;
  var socket = tls.connect({ host: host, port: 8002, rejectUnauthorized: false }, function () {
    cert = certificate(socket);
    socket.write('GET /api/v2/channels/samsung.remote.control?name=' + new Buffer('Key Lab').toString('base64') + ' HTTP/1.1\r\n' +
      'Host: ' + host + ':8002\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\n' +
      'Sec-WebSocket-Key: ' + crypto.randomBytes(16).toString('base64') + '\r\n\r\n');
  });
  function end(result) {
    if (over) { return; }
    over = true;
    socket.destroy();
    done({ result: result, certificate: cert });
  }
  socket.setTimeout(8000, function () { end('no answer'); });
  socket.on('error', function (e) { end('failed: ' + e.message); });
  socket.on('close', function () { end('closed'); });
  socket.on('data', function (d) {
    got = Buffer.concat([got, d]);
    // Only the event's name is taken: the message can hold a pass key.
    var found = /"event"\s*:\s*"([A-Za-z.]+)"/.exec(got.toString('utf8'));
    if (found) { end('TV says ' + found[1]); }
  });
}

// Presses a row of keys through the TV's remote, timed here: a page is slowed
// to about one step a second while the TV's menus cover it.
function frame(text) {
  var data = new Buffer(text), mask = crypto.randomBytes(4), i;
  var head = data.length < 126 ? new Buffer([0x81, 0x80 | data.length]) : new Buffer([0x81, 0xfe, data.length >> 8, data.length & 255]);
  for (i = 0; i < data.length; i++) { data[i] ^= mask[i % 4]; }
  return Buffer.concat([head, mask, data]);
}
function press(keys, guide, step, done) {
  var got = '', started = false, over = false, began = 0;
  var socket = net.connect(8001, '127.0.0.1', function () {
    socket.write('GET /api/v2/channels/samsung.remote.control?name=' + new Buffer('Real TV').toString('base64') + ' HTTP/1.1\r\n' +
      'Host: 127.0.0.1:8001\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\n' +
      'Sec-WebSocket-Key: ' + crypto.randomBytes(16).toString('base64') + '\r\n\r\n');
  });
  function end(result) {
    if (over) { return; }
    over = true;
    socket.destroy();
    done({ result: result, ms: began ? Date.now() - began : 0 });
  }
  socket.setTimeout(20000, function () { end('no answer'); });
  socket.on('error', function (e) { end('failed: ' + e.message); });
  socket.on('close', function () { end('closed early'); });
  socket.on('data', function (d) {
    if (started) { return; }
    got += d.toString('utf8');
    if (/ms\.channel\.(timeOut|unauthorized)/.test(got)) { end('refused'); return; }
    if (got.indexOf('ms.channel.connect') < 0) { return; }
    started = true;
    began = Date.now();
    (function next(i) {
      if (over) { return; }
      if (i === keys.length) { end('sent'); return; }
      socket.write(frame(JSON.stringify({ method: 'ms.remote.control', params: { Cmd: 'Click', DataOfCmd: keys[i], Option: 'false', TypeOfRemote: 'SendRemoteKey' } })));
      setTimeout(function () { next(i + 1); }, i === 0 ? guide : step);
    }(0));
  });
}

module.exports.onStart = function () {
  if (server) { return; }
  server = http.createServer(function (req, res) {
    var u = url.parse(req.url, true), host = String(u.query.host || '');
    function reply(o) {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      res.end(JSON.stringify(o));
    }
    if (u.pathname === '/press') {
      var keys = String(u.query.keys || '').split(',').filter(function (k) { return /^KEY_[A-Z_]+$/.test(k); }).slice(0, 12);
      press(keys, +u.query.guide || 2000, +u.query.step || 1000, reply);
      return;
    }
    if (!ours(host)) { reply({ result: 'only the TV’s own addresses' }); return; }
    if (u.pathname === '/api') { api(host, reply); } else if (u.pathname === '/remote') { remote(host, reply); } else { reply({ result: 'unknown' }); }
  });
  server.on('error', function () { server = null; });
  server.listen(PORT, '127.0.0.1');
};
module.exports.onRequest = function () { module.exports.onStart(); };
module.exports.onExit = function () { if (server) { server.close(); server = null; } };
