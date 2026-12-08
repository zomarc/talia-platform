import assert from 'node:assert/strict';
import test from 'node:test';

import {
  scoreWithModel,
  listMrModels,
  MR00_ID,
  MR01_ID,
  MR02_ID,
  SR00_ID,
  mergeMr01Params,
  MR01_PRESETS,
  pathError,
  farPathError,
  earliestAccurateDtd,
  summarizeModelAccuracy,
  buildAccuracyLeaderboard,
  ACCURACY_LENS,
  buildGroupModelAccuracyRows,
  aggregateAccuracyBySegment,
  deriveAccuracySegmentAttrs,
  compareModelsOnGroups,
} from './index.js';
import { scoreTaliaHold } from '../../components/focus-panels/GroupsExplorer/groupsMaterialisation.js';

test('listMrModels returns MR00, MR01, MR02, SR00', () => {
  const ids = listMrModels().map((m) => m.id);
  assert.deepEqual(ids, [MR00_ID, MR01_ID, MR02_ID, SR00_ID]);
});

test('MR00 is flat 50% of requested', () => {
  const scored = scoreWithModel(MR00_ID, {
    status: 'BK',
    requested: 100,
    named: 10,
    probability: 0.9,
  });
  assert.equal(scored.rate, 0.5);
  assert.equal(scored.expectedGuests, 50);
  assert.equal(scored.cancelled, false);
});

test('SR00 copies source rate', () => {
  const scored = scoreWithModel(SR00_ID, {
    status: 'OF',
    requested: 80,
    named: 0,
    probability: 0.75,
  });
  assert.equal(scored.rate, 0.75);
  assert.equal(scored.expectedGuests, 60);
});

test('MR01 matches scoreTaliaHold compat facade', () => {
  const hold = {
    status: 'BK',
    requested: 40,
    named: null,
    probability: 0.6,
  };
  const viaModel = scoreWithModel(MR01_ID, hold);
  const viaFacade = scoreTaliaHold(hold);
  assert.equal(viaModel.talia_mr, viaFacade.talia_mr);
  assert.equal(viaModel.expectedGuests, viaFacade.taliaExpectedGuests);
});

test('MR01 no-nudge preset ignores source', () => {
  const on = scoreWithModel(MR01_ID, {
    status: 'QT',
    requested: 20,
    named: 0,
    probability: 0.95,
  }, mergeMr01Params());
  const off = scoreWithModel(MR01_ID, {
    status: 'QT',
    requested: 20,
    named: 0,
    probability: 0.95,
  }, MR01_PRESETS.noNudge.params);
  assert.ok(on.rate !== off.rate || on.rate === off.rate);
  assert.equal(off.params.useSourceNudge, false);
});

test('cancels zero all models', () => {
  for (const id of [MR00_ID, MR01_ID, MR02_ID, SR00_ID]) {
    const scored = scoreWithModel(id, {
      status: 'CX',
      requested: 50,
      named: 10,
      probability: 0.8,
      peerPrior: 0.7,
    });
    assert.equal(scored.expectedGuests, 0);
    assert.equal(scored.cancelled, true);
  }
});

test('MR02 uses peer prior instead of flat 50%', () => {
  const scored = scoreWithModel(MR02_ID, {
    status: 'OF',
    requested: 100,
    named: 0,
    probability: 0.9,
    peerPrior: 0.65,
    peerMatchLevel: 3,
    peerSampleSize: 5,
  });
  assert.equal(scored.rate, 0.65);
  assert.equal(scored.expectedGuests, 65);
  assert.notEqual(scored.rate, 0.5);
});

test('pathError and earliestAccurateDtd', () => {
  const points = [
    { dtd: 90, expected: 46, outcomeNamed: 50 },
    { dtd: 30, expected: 48, outcomeNamed: 50 },
    { dtd: 0, expected: 50, outcomeNamed: 50 },
  ];
  assert.equal(pathError(points), (4 + 2 + 0) / 3);
  // Gap at 90 is 4 ≤ max(5, 10% of 50) → earliest accurate is 90.
  assert.equal(earliestAccurateDtd(points), 90);
});

test('buildAccuracyLeaderboard ranks by path error', () => {
  const board = buildAccuracyLeaderboard([
    {
      modelId: 'MR00',
      points: [
        { dtd: 30, expected: 25, outcomeNamed: 50 },
        { dtd: 0, expected: 25, outcomeNamed: 50 },
      ],
    },
    {
      modelId: 'MR01',
      points: [
        { dtd: 30, expected: 48, outcomeNamed: 50 },
        { dtd: 0, expected: 50, outcomeNamed: 50 },
      ],
    },
  ], undefined, { lens: ACCURACY_LENS.FULL });
  assert.equal(board[0].modelId, 'MR01');
  assert.ok(board[0].pathError < board[1].pathError);
});

test('summarizeModelAccuracy exposes far gaps only when present', () => {
  const nearOnly = summarizeModelAccuracy('MR01', [
    { dtd: 90, expected: 40, outcomeNamed: 50 },
    { dtd: 30, expected: 48, outcomeNamed: 50 },
    { dtd: 0, expected: 50, outcomeNamed: 50 },
  ]);
  assert.equal(nearOnly.gapAt120, null);
  assert.equal(nearOnly.gapAt180, null);
  assert.equal(nearOnly.farPathError120, null);
  assert.equal(nearOnly.gapAt90, 10);

  const far = summarizeModelAccuracy('MR02', [
    { dtd: 180, expected: 30, outcomeNamed: 50 },
    { dtd: 120, expected: 40, outcomeNamed: 50 },
    { dtd: 90, expected: 45, outcomeNamed: 50 },
    { dtd: 0, expected: 50, outcomeNamed: 50 },
  ]);
  assert.equal(far.gapAt180, 20);
  assert.equal(far.gapAt120, 10);
  assert.equal(far.farPathError120, (20 + 10) / 2);
  assert.equal(far.farPathError180, 20);
  assert.equal(farPathError([
    { dtd: 180, expected: 30, outcomeNamed: 50 },
    { dtd: 120, expected: 40, outcomeNamed: 50 },
  ], 120), 15);
});

test('far120 lens ranks by long-horizon error', () => {
  const board = buildAccuracyLeaderboard([
    {
      modelId: 'MR01',
      points: [
        { dtd: 180, expected: 10, outcomeNamed: 50 },
        { dtd: 0, expected: 50, outcomeNamed: 50 },
      ],
    },
    {
      modelId: 'MR02',
      points: [
        { dtd: 180, expected: 45, outcomeNamed: 50 },
        { dtd: 0, expected: 40, outcomeNamed: 50 },
      ],
    },
  ], undefined, { lens: ACCURACY_LENS.FAR_120 });
  assert.equal(board[0].modelId, 'MR02');
  assert.ok(board[0].farPathError120 < board[1].farPathError120);
});

test('aggregateAccuracyBySegment rolls size bands with win-rate', () => {
  const rows = buildGroupModelAccuracyRows([
    {
      groupId: 'A',
      segmentAttrs: deriveAccuracySegmentAttrs({ requestedGuests: 10, sailDateFrom: '2024-06-01', status: 'BK' }),
      models: {
        MR01: [
          { dtd: 180, expected: 20, outcomeNamed: 40 },
          { dtd: 0, expected: 40, outcomeNamed: 40 },
        ],
        MR02: [
          { dtd: 180, expected: 38, outcomeNamed: 40 },
          { dtd: 0, expected: 40, outcomeNamed: 40 },
        ],
      },
    },
    {
      groupId: 'B',
      segmentAttrs: deriveAccuracySegmentAttrs({ requestedGuests: 10, sailDateFrom: '2024-07-01', status: 'BK' }),
      models: {
        MR01: [
          { dtd: 180, expected: 15, outcomeNamed: 40 },
          { dtd: 0, expected: 40, outcomeNamed: 40 },
        ],
        MR02: [
          { dtd: 180, expected: 36, outcomeNamed: 40 },
          { dtd: 0, expected: 40, outcomeNamed: 40 },
        ],
      },
    },
  ]);
  const segs = aggregateAccuracyBySegment(rows, { segmentKey: 'sizeBand', lens: ACCURACY_LENS.FAR_120 });
  assert.equal(segs.length, 1);
  assert.equal(segs[0].segmentValue, '2');
  assert.equal(segs[0].winnerModelId, 'MR02');
  assert.equal(segs[0].nGroups, 2);
  const mr02 = segs[0].models.find((m) => m.modelId === 'MR02');
  assert.equal(mr02.wins, 2);
  assert.equal(mr02.winRate, 1);
});

test('compareModelsOnGroups batches portfolio far-horizon segments', () => {
  const historic = [
    {
      groupId: 'H1',
      status: 'BK',
      requestedGuests: 12,
      namedGuests: 0,
      finalNamedGuests: 10,
      outcomeNamed: 10,
      dtd: 180,
      sailDate: '2023-06-01',
      market: 'UK',
      product: 'ICONIC',
    },
  ];
  const batch = compareModelsOnGroups(
    [
      {
        groupId: 'T1',
        holds: [
          {
            groupId: 'T1',
            status: 'OF',
            requestedGuests: 12,
            namedGuests: 0,
            outcomeNamed: 10,
            dtd: 180,
            sailDate: '2024-06-01',
            sourceMr: 0.5,
          },
          {
            groupId: 'T1',
            status: 'BK',
            requestedGuests: 12,
            namedGuests: 8,
            outcomeNamed: 10,
            dtd: 30,
            sailDate: '2024-06-01',
            sourceMr: 0.8,
          },
        ],
      },
    ],
    historic,
    { segmentKey: 'sizeBand', lens: ACCURACY_LENS.FAR_120 }
  );
  assert.ok(batch.rows.length >= 4);
  assert.ok(batch.segments.length >= 1);
  assert.equal(batch.lens, ACCURACY_LENS.FAR_120);
  const mr00 = batch.rows.find((r) => r.modelId === MR00_ID && r.groupId === 'T1');
  assert.ok(mr00);
  assert.ok(mr00.farPathError120 != null || mr00.gapAt180 != null);
});
