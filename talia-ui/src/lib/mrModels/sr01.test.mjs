import assert from 'node:assert/strict';
import test from 'node:test';

import { scoreWithModel, SR01_ID } from './index.js';

test('SR01 unnamed-only equals SR00-style source × requested', () => {
  const scored = scoreWithModel(SR01_ID, {
    status: 'OF',
    requested: 100,
    named: 0,
    probability: 0.6,
  });
  assert.equal(scored.expectedGuests, 60);
  assert.equal(scored.rate, 0.6);
  assert.equal(scored.cancelled, false);
});

test('SR01 named-only is fully certain', () => {
  const scored = scoreWithModel(SR01_ID, {
    status: 'BK',
    requested: 40,
    named: 40,
    probability: 0.2,
  });
  assert.equal(scored.expectedGuests, 40);
  assert.equal(scored.rate, 1);
});

test('SR01 blends named at 100% with unnamed × source', () => {
  // named 30 + unnamed 70 × 0.5 = 30 + 35 = 65
  const scored = scoreWithModel(SR01_ID, {
    status: 'BK',
    requested: 100,
    named: 30,
    probability: 0.5,
  });
  assert.equal(scored.expectedGuests, 65);
  assert.equal(scored.rate, 0.65);
});

test('SR01 missing source still counts named', () => {
  const scored = scoreWithModel(SR01_ID, {
    status: 'QT',
    requested: 50,
    named: 20,
    probability: null,
  });
  assert.equal(scored.expectedGuests, 20);
  assert.equal(scored.rate, 0.4);
});

test('SR01 clamps named above requested', () => {
  const scored = scoreWithModel(SR01_ID, {
    status: 'BK',
    requested: 10,
    named: 25,
    probability: 0.9,
  });
  assert.equal(scored.expectedGuests, 10);
  assert.equal(scored.rate, 1);
});

test('SR01 cancel zeros expected', () => {
  const scored = scoreWithModel(SR01_ID, {
    status: 'CX',
    requested: 80,
    named: 40,
    probability: 0.7,
  });
  assert.equal(scored.expectedGuests, 0);
  assert.equal(scored.cancelled, true);
});
