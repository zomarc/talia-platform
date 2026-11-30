import assert from 'node:assert/strict';
import test from 'node:test';

import {
  dtdBand,
  sizeBand,
  departurePeriodBand,
  deriveMatchKeys,
  resolvePeerPrior,
  weightedPeerRate,
  productsCompatible,
} from './mr02PeerLadder.js';
import { mergeMr02Params } from './mr02Params.js';
import {
  observationFromHistoricHold,
  buildPeerPool,
  peerPriorForHold,
} from './mr02PeerPool.js';
import { assessReviewPriority, rankReviewQueue } from './mr02Prioritisation.js';
import { assessStepCDeviation, buildStepCFlags } from './mr02StepC.js';
import {
  cabinPhaseReadiness,
  recommendedUnnamedPr,
  seawareExpectedCabins,
} from './mr02CabinPhase.js';
import { scoreWithModel, MR02_ID, listMrModels } from './index.js';
import { sweepMr02MinSample, compareModelsOnHolds } from './mr02Backtest.js';

test('DTD / size / departure bands match spec', () => {
  assert.equal(dtdBand(367), 9);
  assert.equal(dtdBand(0), 1);
  assert.equal(dtdBand(720), 11);
  assert.equal(sizeBand(30), 3);
  assert.equal(sizeBand(121), 6);
  assert.equal(departurePeriodBand('2027-11-01'), 5);
  assert.equal(departurePeriodBand('2027-11-20'), 1);
  assert.equal(departurePeriodBand('2027-07-15'), 4);
});

test('Expedition Travel worked example reaches Level 3 with synthetic peers', () => {
  const target = {
    accountId: 'EXPEDITION',
    market: 'USA',
    bookingType: 'GROUP',
    groupType: 'RELIGIOUS',
    product: 'Iconic 4-night',
    sailDate: '2027-11-01',
    status: 'OF',
    dtd: 367,
    size: 30,
    asOfDate: '2026-10-30',
  };
  const keys = deriveMatchKeys(target);
  assert.equal(keys.dtdBand, 9);
  assert.equal(keys.departurePeriod, 5);
  assert.equal(keys.sizeBand, 3);

  // L1/L2 insufficient; L3 (size band) has 5 peers — mirrors illustrative table
  const peers = [
    { id: 'A', accountId: 'EXPEDITION', market: 'USA', bookingType: 'GROUP', groupType: 'RELIGIOUS', product: 'Iconic 4-night', sailDate: '2025-11-05', status: 'OF', dtd: 370, exactSize: 30, requestedAtHold: 30, finalNamed: 24, volume: 30, rate: 0.8 },
    { id: 'B', accountId: 'EXPEDITION', market: 'USA', bookingType: 'GROUP', groupType: 'RELIGIOUS', product: 'Iconic 4-night', sailDate: '2024-11-10', status: 'OF', dtd: 365, exactSize: 30, requestedAtHold: 30, finalNamed: 18, volume: 30, rate: 0.6 },
    // L2 adds period-band peers with different exact month but same period — still only 3 at L2 if exact size required
    { id: 'C', accountId: 'EXPEDITION', market: 'USA', bookingType: 'GROUP', groupType: 'RELIGIOUS', product: 'Iconic 4-night', sailDate: '2025-09-20', status: 'OF', dtd: 380, exactSize: 30, requestedAtHold: 30, finalNamed: 21, volume: 30, rate: 0.7 },
    // L3 size-band peers (21–40) different exact sizes
    { id: 'D', accountId: 'EXPEDITION', market: 'USA', bookingType: 'GROUP', groupType: 'RELIGIOUS', product: 'Iconic 4-night', sailDate: '2025-10-01', status: 'OF', dtd: 400, exactSize: 28, requestedAtHold: 28, finalNamed: 20, volume: 28, rate: 20 / 28 },
    { id: 'E', accountId: 'EXPEDITION', market: 'USA', bookingType: 'GROUP', groupType: 'RELIGIOUS', product: 'Iconic 4-night', sailDate: '2024-09-15', status: 'OF', dtd: 390, exactSize: 35, requestedAtHold: 35, finalNamed: 25, volume: 35, rate: 25 / 35 },
  ].map((p) => ({
    ...p,
    departureMonth: Number(p.sailDate.slice(5, 7)),
    departurePeriod: departurePeriodBand(p.sailDate),
    sizeBand: sizeBand(p.exactSize),
    dtdBand: dtdBand(p.dtd),
  }));

  const result = resolvePeerPrior(target, peers, { minSample: 4 });
  assert.equal(result.matchLevel, 3);
  assert.ok(result.sampleSize >= 4);
  assert.ok(result.rate > 0.5 && result.rate < 0.9);
  assert.equal(result.insufficient, false);
});

test('volume × recency weighting prefers recent large peers', () => {
  const { rate, weightsExplain } = weightedPeerRate([
    { id: 'old-small', sailDate: '2023-11-01', volume: 50, rate: 0.5 },
    { id: 'new-large', sailDate: '2025-11-01', volume: 100, rate: 1.0 },
  ], mergeMr02Params(), '2026-10-30');
  assert.ok(rate > 0.7);
  const large = weightsExplain.find((w) => w.id === 'new-large');
  const small = weightsExplain.find((w) => w.id === 'old-small');
  assert.ok(large.weight > small.weight);
});

test('productsCompatible handles 3/4 night kinship', () => {
  assert.equal(productsCompatible('Iconic 4-night', 'Iconic 3-night'), true);
  assert.equal(productsCompatible('Heavenly', 'Idyllic', [['Heavenly', 'Idyllic']]), true);
  assert.equal(productsCompatible('Iconic 4-night', 'West Med 7-night'), false);
});

test('L6+ open-status family matches BK target to OF-at-DTD peers', () => {
  const target = {
    accountId: 'A1',
    market: 'USA',
    bookingType: 'GROUP',
    status: 'BK',
    dtd: 90,
    size: 30,
    sailDate: '2027-11-01',
    asOfDate: '2026-10-30',
  };
  const peers = Array.from({ length: 5 }, (_, i) => ({
    id: `P${i}`,
    accountId: 'A1',
    market: 'USA',
    bookingType: 'GROUP',
    sailDate: `202${4 + (i % 2)}-0${9 + (i % 2)}-15`,
    status: 'OF',
    dtd: 90,
    dtdBand: 4,
    exactSize: 28 + i,
    sizeBand: 3,
    departureMonth: 9 + (i % 2),
    departurePeriod: 5,
    requestedAtHold: 30,
    finalNamed: 20 + i,
    volume: 30,
    rate: (20 + i) / 30,
  }));
  // Strict L1–L5 cannot match BK↔OF; functional ladder should stop at L6+
  const result = resolvePeerPrior(target, peers, { minSample: 4 });
  assert.ok(result.matchLevel >= 6, `expected L6+, got L${result.matchLevel}`);
  assert.equal(result.insufficient, false);
  assert.ok(result.rate > 0.5 && result.rate < 0.95);
});

test('L9 functional terminal finds DTD-band peers when season/status block earlier levels', () => {
  const target = {
    accountId: 'RARE',
    market: 'JAPAN',
    bookingType: 'GROUP',
    groupType: 'SPECIAL',
    product: 'Unique-Itinerary',
    status: 'CX',
    dtd: 90,
    size: 200,
    sailDate: '2027-07-01',
    asOfDate: '2026-10-30',
  };
  const peers = Array.from({ length: 5 }, (_, i) => ({
    id: `X${i}`,
    accountId: `OTHER${i}`,
    market: 'USA',
    bookingType: 'GROUP',
    sailDate: `2024-0${3 + (i % 4)}-10`,
    status: 'OF',
    dtd: 95,
    dtdBand: 4,
    exactSize: 20,
    sizeBand: 2,
    departureMonth: 3 + (i % 4),
    departurePeriod: 2,
    requestedAtHold: 20,
    finalNamed: 10 + i,
    volume: 20,
    rate: (10 + i) / 20,
  }));
  const result = resolvePeerPrior(target, peers, { minSample: 4 });
  assert.equal(result.matchLevel, 9);
  assert.equal(result.functional, true);
  assert.equal(result.insufficient, false);
  assert.ok(result.rate != null);
});

test('MR02 scoreHold uses peer prior; cancel zeros', () => {
  const scored = scoreWithModel(MR02_ID, {
    status: 'OF',
    requested: 40,
    named: 0,
    probability: 0.9,
    peerPrior: 0.72,
    peerMatchLevel: 3,
    peerSampleSize: 5,
  });
  assert.equal(scored.priorRate, 0.72);
  assert.equal(scored.rate, 0.72); // Step A — forward = prior
  assert.equal(scored.expectedGuests, 29);
  assert.ok(scored.peer?.matchLevel === 3);

  const cancelled = scoreWithModel(MR02_ID, {
    status: 'CX',
    requested: 40,
    named: 0,
    peerPrior: 0.72,
  });
  assert.equal(cancelled.expectedGuests, 0);
  assert.equal(cancelled.cancelled, true);
});

test('MR02 Forward MR% floors on named even when Prior is low', () => {
  const scored = scoreWithModel(MR02_ID, {
    status: 'BK',
    requested: 100,
    named: 100,
    probability: 1,
    peerPrior: 0,
    peerMatchLevel: 6,
    peerSampleSize: 5,
  });
  assert.equal(scored.priorRate, 0);
  assert.equal(scored.expectedGuests, 100);
  assert.equal(scored.rate, 1);
});

test('all-zero peer set is skipped so Prior is not published as 0%', () => {
  const target = {
    accountId: 'A1',
    market: 'USA',
    bookingType: 'GROUP',
    status: 'OF',
    dtd: 90,
    size: 30,
    sailDate: '2027-11-01',
    asOfDate: '2026-10-30',
  };
  const zeros = Array.from({ length: 5 }, (_, i) => ({
    id: `Z${i}`,
    accountId: 'A1',
    market: 'USA',
    bookingType: 'GROUP',
    sailDate: `2024-0${9 + (i % 2)}-15`,
    status: 'OF',
    dtd: 90,
    dtdBand: 4,
    exactSize: 28 + i,
    sizeBand: 3,
    departureMonth: 9 + (i % 2),
    departurePeriod: 5,
    requestedAtHold: 30,
    finalNamed: 0,
    volume: 30,
    rate: 0,
  }));
  const healthy = Array.from({ length: 5 }, (_, i) => ({
    id: `H${i}`,
    accountId: 'OTHER',
    market: 'UK',
    bookingType: 'GROUP',
    sailDate: `2024-0${3 + (i % 4)}-10`,
    status: 'OF',
    dtd: 95,
    dtdBand: 4,
    exactSize: 20,
    sizeBand: 2,
    departureMonth: 3 + (i % 4),
    departurePeriod: 2,
    requestedAtHold: 20,
    finalNamed: 14,
    volume: 20,
    rate: 0.7,
  }));
  const result = resolvePeerPrior(target, [...zeros, ...healthy], { minSample: 4 });
  assert.ok(result.rate != null && result.rate > 0.05, `expected usable prior, got ${result.rate}`);
  assert.ok(
    result.reasons.some((r) => /zero-outcome/i.test(r)),
    'should record zero-outcome skip'
  );
});

test('MR02 without peers falls back to provisional prior', () => {
  const scored = scoreWithModel(MR02_ID, {
    status: 'OF',
    requested: 20,
    named: 0,
  });
  assert.equal(scored.rate, 0.5);
  assert.ok(scored.reasons.some((r) => /provisional|peer/i.test(r)));
});

test('listMrModels includes MR02', () => {
  const ids = listMrModels().map((m) => m.id);
  assert.ok(ids.includes(MR02_ID));
});

test('peer pool observation + prior for hold', () => {
  const holds = [
    { group_id: 'G1', agency_id: 'A1', market: 'USA', status: 'OF', sail_date_from: '2025-11-01', requestedGuests: 30, finalNamedGuests: 24, dtd: 360 },
    { group_id: 'G2', agency_id: 'A1', market: 'USA', status: 'OF', sail_date_from: '2025-10-01', requestedGuests: 28, finalNamedGuests: 20, dtd: 360 },
    { group_id: 'G3', agency_id: 'A1', market: 'USA', status: 'OF', sail_date_from: '2024-11-01', requestedGuests: 32, finalNamedGuests: 22, dtd: 360 },
    { group_id: 'G4', agency_id: 'A1', market: 'USA', status: 'OF', sail_date_from: '2024-09-15', requestedGuests: 35, finalNamedGuests: 25, dtd: 360 },
  ];
  const pool = buildPeerPool(holds, { dtd: 360 });
  assert.equal(pool.length, 4);
  assert.ok(observationFromHistoricHold(holds[0], { dtd: 360 }).rate === 0.8);

  const prior = peerPriorForHold({
    groupId: 'NEW',
    accountId: 'A1',
    market: 'USA',
    status: 'OF',
    sailDate: '2027-11-01',
    dtd: 360,
    size: 30,
    asOfDate: '2026-10-30',
  }, holds);
  assert.ok(prior.rate != null);
  assert.ok(prior.sampleSize >= 4);
});

test('prioritisation ranks CRITICAL above LOW', () => {
  const queue = rankReviewQueue([
    { id: 'a', recommendedRate: 0.5, sourceRate: 0.55, unnamedAllocation: 5, dtd: 200 },
    { id: 'b', recommendedRate: 0.4, sourceRate: 0.9, unnamedAllocation: 80, dtd: 14, occupancy: 0.96 },
  ]);
  assert.equal(queue[0].id, 'b');
  assert.equal(queue[0].priority.level, 'CRITICAL');
  assert.equal(assessReviewPriority({
    recommendedRate: 0.5,
    sourceRate: 0.52,
    unnamedAllocation: 2,
    dtd: 200,
  }).level, 'LOW');
});

test('Step C flags do not apply to PR', () => {
  const flags = buildStepCFlags([
    { dimension: 'account', key: 'EXPEDITION', currentRate: 0.6, historicRate: 0.75 },
  ]);
  assert.equal(flags.length, 1);
  assert.equal(flags[0].applyToPr, false);
  assert.ok(flags[0].severity);
  assert.equal(assessStepCDeviation({
    dimension: 'market',
    key: 'USA',
    currentRate: 0.7,
    historicRate: 0.71,
  }).flag, false);
});

test('cabin phase readiness and Seaware conversion', () => {
  const blocked = cabinPhaseReadiness({});
  assert.equal(blocked.ready, false);
  assert.ok(blocked.missing.includes('cabins_blocked_at_dtd'));

  const ready = cabinPhaseReadiness({
    cabins_blocked_at_dtd: true,
    named_cabins: true,
    unnamed_cabins: true,
    final_materialised_cabins: true,
    group_type: true,
    booking_type: true,
  });
  assert.equal(ready.ready, true);

  const neu = recommendedUnnamedPr({
    expectedFinalCabins: 24,
    namedCabins: 0,
    allocatedCabins: 30,
  });
  assert.equal(neu.unnamedPr, 0.8);

  const partial = recommendedUnnamedPr({
    expectedFinalCabins: 24,
    namedCabins: 10,
    unnamedCabins: 20,
  });
  assert.equal(partial.unnamedPr, 0.7);
  assert.equal(seawareExpectedCabins({
    namedCabins: 10,
    unnamedCabins: 20,
    unnamedPr: 0.7,
  }), 24);
});

test('backtest sweep and compare include MR02', () => {
  const holds = [
    { groupId: 'T', status: 'OF', requestedGuests: 30, namedGuests: 0, sourceMr: 0.8, dtd: 90, outcomeNamed: 22, sailDate: '2025-11-01', agencyId: 'A1', market: 'USA' },
    { groupId: 'T', status: 'BK', requestedGuests: 30, namedGuests: 10, sourceMr: 0.8, dtd: 30, outcomeNamed: 22, sailDate: '2025-11-01', agencyId: 'A1', market: 'USA' },
  ];
  const historic = [
    { group_id: 'H1', agency_id: 'A1', market: 'USA', status: 'OF', sail_date_from: '2024-11-01', requestedGuests: 30, finalNamedGuests: 24, dtd: 90 },
    { group_id: 'H2', agency_id: 'A1', market: 'USA', status: 'OF', sail_date_from: '2024-10-01', requestedGuests: 28, finalNamedGuests: 20, dtd: 90 },
    { group_id: 'H3', agency_id: 'A1', market: 'USA', status: 'OF', sail_date_from: '2023-11-01', requestedGuests: 32, finalNamedGuests: 22, dtd: 90 },
    { group_id: 'H4', agency_id: 'A1', market: 'USA', status: 'OF', sail_date_from: '2023-09-15', requestedGuests: 35, finalNamedGuests: 25, dtd: 90 },
  ];
  const sweep = sweepMr02MinSample(holds, historic, [3, 4, 5]);
  assert.equal(sweep.length, 3);
  const board = compareModelsOnHolds(holds, historic);
  assert.ok(board.some((row) => row.modelId === 'MR02'));
  assert.ok(board.some((row) => row.modelId === 'MR01'));
});
