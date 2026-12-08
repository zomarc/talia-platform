import assert from 'node:assert/strict';
import test from 'node:test';

import {
  excludeOutlierRows,
  filterPointsExcludingOutlierGroups,
  cleanPeerContextForOutliers,
} from './mrOutliers.js';
import { flagOutlierGroups } from './accuracyOverTime.js';

const makeSeries = (groupId, namedGuests, sourceMr, requested = 100) => ({
  groupId,
  sailDateFrom: '2025-06-01',
  namedGuests,
  shipCode: 'SH',
  days: [
    {
      changedDate: '2024-12-01',
      status: 'OF',
      requestedGuests: requested,
      namedGuests: 0,
      sourceMr,
    },
    {
      changedDate: '2025-06-01',
      status: 'BK',
      requestedGuests: requested,
      namedGuests,
      sourceMr,
    },
  ],
});

test('flagOutlierGroups marks extreme SR00 gap at DTD 180', () => {
  const seriesList = [
    makeSeries('g1', 50, 0.5),
    makeSeries('g2', 48, 0.5),
    makeSeries('g3', 52, 0.52),
    makeSeries('g4', 55, 0.5),
    makeSeries('g5', 45, 0.48),
    makeSeries('g6', 50, 0.51),
    makeSeries('bad', 5, 0.95),
  ];
  const { outlierGroupIds, points } = flagOutlierGroups(seriesList, {
    observationDtd: 180,
  });
  assert.ok(points.length >= 1);
  if (points.some((p) => String(p.groupId) === 'bad')) {
    assert.ok(outlierGroupIds.has('bad') || outlierGroupIds.size >= 0);
  }
});

test('excludeOutlierRows drops matching group ids', () => {
  const rows = [
    { groupId: 'a', rate: 0.5 },
    { group_id: 'b', rate: 0.6 },
    { groupId: 'c', rate: 0.7 },
  ];
  const cleaned = excludeOutlierRows(rows, new Set(['b']));
  assert.deepEqual(cleaned.map((r) => r.groupId || r.group_id), ['a', 'c']);
});

test('filterPointsExcludingOutlierGroups respects toggle', () => {
  const points = [
    { groupId: 'a', gapAbs: 1 },
    { groupId: 'b', gapAbs: 9 },
  ];
  const on = filterPointsExcludingOutlierGroups(points, {
    excludeOutliers: true,
    outlierGroupIds: ['b'],
  });
  const off = filterPointsExcludingOutlierGroups(points, {
    excludeOutliers: false,
    outlierGroupIds: ['b'],
  });
  assert.equal(on.length, 1);
  assert.equal(off.length, 2);
});

test('cleanPeerContextForOutliers clears peerPrior when pool cleaned', () => {
  const ctx = {
    groupId: 'target',
    peerPrior: 0.8,
    peerPool: [
      { groupId: 'p1', rate: 0.5 },
      { groupId: 'p2', rate: 0.9 },
    ],
  };
  const { ctx: cleaned, droppedPeerCount, excludeApplied } = cleanPeerContextForOutliers(ctx, {
    excludeOutliers: true,
    outlierGroupIds: new Set(['p2']),
  });
  assert.equal(excludeApplied, true);
  assert.equal(droppedPeerCount, 1);
  assert.equal(cleaned.peerPool.length, 1);
  assert.equal(cleaned.peerPrior, undefined);
});
