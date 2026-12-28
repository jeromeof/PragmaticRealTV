const test = require('node:test');
const assert = require('node:assert');
const S = require('./service/service.js');

const events = [{ st: 1000, d: 100, t: 'News', programmeuuid: 'a' }, { st: 1100, d: 100, t: 'Film', programmeuuid: 'b' }];

test('a tile says what is on now and what follows', () => {
  const tile = S.tile('RTÉ One', events, 1050 * 1000);
  assert.strictEqual(tile.title, 'News');
  assert.match(tile.subtitle, /^RTÉ One · until \d\d:\d\d, then Film$/);
  assert.deepStrictEqual(JSON.parse(tile.action_data), { key: 'RTÉ One' });
});

test('no tile when nothing is on', () => {
  assert.strictEqual(S.tile('RTÉ One', events, 5000 * 1000), null);
});
