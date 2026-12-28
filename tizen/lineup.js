// Which channels to show and in what order, and matching them to Sky's
// listings. No TV calls here, so it can be tested on the Mac.
(function (root) {
  'use strict';
  var R = root.RealTV || (root.RealTV = {});

  // Saorview's television, in the order its own numbers go.
  var SAORVIEW = [/^RT[EÉ] One$/i, /^RT[EÉ] ?2$/i, /^Virgin Media (1|One)$/i, /^TG4$/i, /^Virgin Media (2|Two)$/i,
    /^Virgin Media (3|Three)$/i, /^RT[EÉ] News/i, /^RT[EÉ] ?(Jr|Junior)/i, /^Virgin Media (4|Four|More)$/i,
    /^C[uú]la ?4$/i, /^RT[EÉ] One ?\+1$/i, /^RT[EÉ] ?2 ?\+1$/i, /^TG4 ?\+1$/i, /Oireachta/i];

  var SECTIONS = [[101, 'Entertainment'], [170, 'One hour later'], [200, 'News'], [300, 'Films'], [500, 'Music'],
    [600, 'Children and more'], [800, 'Shopping'], [900, 'Regions']];

  function keep(c) {
    return { major: c.major, minor: c.minor, channelName: (c.channelName || '').trim(),
      originalNetworkID: c.originalNetworkID, programNumber: c.programNumber };
  }

  function place(name) {
    for (var i = 0; i < SAORVIEW.length; i++) { if (SAORVIEW[i].test(name)) { return i; } }
    return -1;
  }

  // The list the TV gave, as {band, channels}: 'aerial' if it holds RTÉ's
  // television, else 'dish'.
  R.read = function (found) {
    var all = [].map.call(found, keep);
    var aerial = all.filter(function (c) { return place(c.channelName) >= 0; });
    if (aerial.length) { return { band: 'aerial', channels: aerial }; }
    // The dish: no radio (700 to 799), nameless or information channels.
    return { band: 'dish', channels: all.filter(function (c) {
      return c.channelName && c.originalNetworkID === 2 && c.major > 0 && !(c.major >= 700 && c.major < 800);
    }) };
  };

  // Saorview first, then satellite, each row saying which aerial it needs.
  R.build = function (aerial, dish) {
    var out = aerial.slice().sort(function (a, b) { return place(a.channelName) - place(b.channelName); })
      .map(function (c, i) { return row(c, 'aerial', i + 1, 'Saorview'); });
    dish.slice().sort(function (a, b) { return a.major - b.major; }).forEach(function (c) {
      var section = 'Satellite';
      SECTIONS.forEach(function (s) { if (c.major >= s[0]) { section = s[1]; } });
      out.push(row(c, 'dish', c.major, section));
    });
    return out;
  };

  function row(c, band, number, section) {
    return { band: band, number: number, section: section, name: c.channelName, tune: c };
  }

  // A name as both the TV and Sky would write it.
  R.key = function (name) {
    var k = name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9+]/g, '').replace(/hd/g, '');
    return k.replace(/^channel5/, '5');
  };

  // Sky's id for a channel, from a map of keys to ids.
  R.sid = function (services, name) {
    var k = R.key(name);
    return services[k] || services[k.replace('virginmedia1', 'virginone').replace('virginmedia2', 'virgintwo')
      .replace('virginmedia3', 'virginthree').replace('virginmedia4', 'virginfour')] ||
      (k === 'rte2' ? services.rtetwo || services.rte2 : undefined) ||
      (k.indexOf('utv') === 0 ? services[k.replace('utv', 'itv1')] : undefined);
  };

  if (typeof module !== 'undefined') { module.exports = R; }
}(typeof window !== 'undefined' ? window : global));
