const test = require('node:test');
const assert = require('node:assert');
const R = require('./switch.js');

test('through the guide, and the choice depends on where the TV is going', () => {
  assert.deepStrictEqual(R.keys('aerial'), ['KEY_GUIDE', 'KEY_COLOR', 'KEY_RIGHT', 'KEY_ENTER', 'KEY_UP', 'KEY_ENTER']);
  assert.deepStrictEqual(R.keys('dish').slice(-3), ['KEY_ENTER', 'KEY_DOWN', 'KEY_ENTER']);
});

test('one press to a step', () => {
  assert.ok(R.plan('aerial').every(step => step.length === 1));
  assert.deepStrictEqual([].concat(...R.plan('aerial')), R.keys('aerial'));
});
