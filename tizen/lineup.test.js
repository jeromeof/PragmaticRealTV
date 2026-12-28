const test = require('node:test');
const assert = require('node:assert');
const R = require('./lineup.js');

const ch = (major, channelName, originalNetworkID) => ({ major, minor: 65534, channelName, originalNetworkID, programNumber: major });

test('the aerial list is known by RTÉ, and keeps only television', () => {
  const read = R.read([ch(840, 'RTÉ Radio 1', 8564), ch(837, 'RTÉ One', 8564), ch(848, 'TG4', 8564), ch(824, '2rn', 8564)]);
  assert.strictEqual(read.band, 'aerial');
  assert.deepStrictEqual(read.channels.map(c => c.major), [837, 848]);
});

test('the dish list drops radio and nameless entries', () => {
  const read = R.read([ch(101, 'BBC ONE NI HD', 2), ch(750, 'RTE Radio 1', 2), ch(801, '', 2), ch(999, 'Freesat Info', 59)]);
  assert.strictEqual(read.band, 'dish');
  assert.deepStrictEqual(read.channels.map(c => c.major), [101]);
});

test('Saorview comes first in its own order', () => {
  const rows = R.build([ch(848, 'TG4', 8564), ch(837, 'RTÉ One', 8564)], [ch(200, 'BBC NEWS HD', 2), ch(101, 'BBC ONE NI HD', 2)]);
  assert.deepStrictEqual(rows.map(r => [r.number, r.name, r.section]), [
    [1, 'RTÉ One', 'Saorview'], [2, 'TG4', 'Saorview'], [101, 'BBC ONE NI HD', 'Entertainment'], [200, 'BBC NEWS HD', 'News']]);
});

test('names match Sky’s', () => {
  assert.strictEqual(R.sid({ rteone: '1', virginone: '2', itv1: '3' }, 'RTÉ One'), '1');
  assert.strictEqual(R.sid({ virginone: '2' }, 'Virgin Media 1'), '2');
  assert.strictEqual(R.sid({ itv1: '3' }, 'UTV HD'), '3');
});
