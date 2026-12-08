import assert from 'node:assert/strict';
import test from 'node:test';
import { getMrModelColor } from './display.js';
import { MR01_ID, MR02_ID, MR03_ID, scoreWithModel } from './registry.js';
import { mergeMr03Params, MR03_PRESETS } from './mr03Params.js';

test('mergeMr03Params combines peer and step knobs', () => {
  const p = mergeMr03Params({ minSample: 5, useSourceNudge: false, priorWeight: 0.4 });
  assert.equal(p.minSample, 5);
  assert.equal(p.useSourceNudge, false);
  assert.equal(p.priorWeight, 0.4);
  assert.equal(p.fallbackPrior, 0.5);
});

test('MR03 presets expose noNudge and strictPrior', () => {
  assert.equal(MR03_PRESETS.noNudge.params.useSourceNudge, false);
  assert.equal(MR03_PRESETS.strictPrior.params.priorWeight, 0.5);
  const scored = scoreWithModel(MR03_ID, {
    status: 'QT',
    requested: 20,
    named: 0,
    probability: 0.95,
    peerPrior: 0.6,
  }, MR03_PRESETS.noNudge.params);
  assert.equal(scored.params.useSourceNudge, false);
});

test('MR03 display colour is distinct from MR01 and MR02', () => {
  const c03 = getMrModelColor(MR03_ID);
  assert.notEqual(c03, getMrModelColor(MR01_ID));
  assert.notEqual(c03, getMrModelColor(MR02_ID));
  assert.match(c03, /^(#|rgb)/i);
});
