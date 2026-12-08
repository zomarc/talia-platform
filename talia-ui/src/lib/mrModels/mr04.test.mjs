import assert from 'node:assert/strict';
import test from 'node:test';

import { getMrModelColor } from './display.js';
import {
  listMrModels,
  MR01_ID,
  MR03_ID,
  MR04_ID,
  scoreWithModel,
  modelNeedsPeerPrior,
} from './registry.js';
import { mergeMr04Params, MR04_PRESETS } from './mr04Params.js';

test('registry lists MR04 and needs peer prior', () => {
  assert.ok(listMrModels().some((m) => m.id === MR04_ID));
  assert.equal(modelNeedsPeerPrior(MR04_ID), true);
});

test('mergeMr04Params defaults excludeOutliers on', () => {
  assert.equal(mergeMr04Params().excludeOutliers, true);
  assert.equal(mergeMr04Params({ excludeOutliers: false }).excludeOutliers, false);
  assert.equal(MR04_PRESETS.includeOutliers.params.excludeOutliers, false);
});

test('MR04 without peers falls back like MR03 / MR01 prior', () => {
  const hold = {
    status: 'OF',
    requested: 20,
    named: 0,
    probability: 0.9,
  };
  const a = scoreWithModel(MR04_ID, hold, { excludeOutliers: true });
  const b = scoreWithModel(MR03_ID, hold);
  assert.equal(a.modelId, MR04_ID);
  assert.equal(a.rate, b.rate);
  assert.ok(a.steps.some((s) => s.id === 'peer-prior-fallback' || s.id === 'peer-outliers-excluded'));
});

test('MR04 drops outlier peers from pool before prior', () => {
  // Synthetic peerPool rows — resolvePriorFromContext uses resolvePeerPrior when pool present.
  // Minimal: precomputed peerPrior cleared when pool cleaned; with empty cleaned pool → fallback.
  const hold = {
    status: 'BK',
    requested: 40,
    named: 10,
    probability: 0.6,
    peerPrior: 0.8,
    peerPool: [
      { groupId: 'good', rate: 0.7 },
      { groupId: 'bad', rate: 0.2 },
    ],
    outlierGroupIds: new Set(['bad', 'good']), // drop all → no ladder peers
  };
  const scored = scoreWithModel(MR04_ID, hold, { excludeOutliers: true });
  assert.equal(scored.modelId, MR04_ID);
  assert.ok(scored.steps.some((s) => s.id === 'peer-outliers-excluded'));
  assert.ok(scored.droppedPeerCount >= 1);
});

test('MR04 with excludeOutliers false keeps precomputed prior like MR03', () => {
  const hold = {
    status: 'BK',
    requested: 40,
    named: 10,
    probability: 0.6,
    peerPrior: 0.7,
    peerMatchLevel: 2,
    peerSampleSize: 8,
  };
  const robust = scoreWithModel(MR04_ID, hold, { excludeOutliers: false });
  const hybrid = scoreWithModel(MR03_ID, hold);
  assert.equal(robust.rate, hybrid.rate);
  assert.equal(robust.priorRate, 0.7);
});

test('MR04 display colour is distinct', () => {
  const c = getMrModelColor(MR04_ID);
  assert.notEqual(c, getMrModelColor(MR01_ID));
  assert.notEqual(c, getMrModelColor(MR03_ID));
});

test('cancels zero MR04', () => {
  const scored = scoreWithModel(MR04_ID, {
    status: 'CX',
    requested: 50,
    named: 10,
    peerPrior: 0.7,
  });
  assert.equal(scored.expectedGuests, 0);
  assert.equal(scored.cancelled, true);
});
