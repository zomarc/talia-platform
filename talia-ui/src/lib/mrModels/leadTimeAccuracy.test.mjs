import assert from 'node:assert/strict';
import test from 'node:test';

import {
  aggregateLeadTimeBubbles,
  aggregateLeadTimeWinStacks,
  buildLeadTimeAccuracyChartModel,
  buildLeadTimeAccuracyPoints,
  buildLeadTimeWinStackChartModel,
  filterLeadTimeAccuracyPoints,
  LEAD_TIME_STACK_MODE,
  LEAD_TIME_STACK_Y,
  LEAD_TIME_X_SCALES,
  LEAD_TIME_Y_METRICS,
  leadTimeAxisX,
  resolveChangeFreqBand,
  resolveNamedRecencyBand,
  resolveOutcomeCloseness,
  summarizeLeadTimeAccuracy,
  winnerByDtd,
} from './leadTimeAccuracy.js';
import { MR00_ID, MR01_ID, MR02_ID } from './registry.js';

test('leadTimeAxisX maps departure for log scale', () => {
  assert.equal(leadTimeAxisX(0, LEAD_TIME_X_SCALES.LINEAR), 0);
  assert.equal(leadTimeAxisX(120, LEAD_TIME_X_SCALES.LINEAR), 120);
  assert.equal(leadTimeAxisX(0, LEAD_TIME_X_SCALES.LOG, 1), 1);
  assert.equal(leadTimeAxisX(120, LEAD_TIME_X_SCALES.LOG, 1), 120);
});

test('resolveOutcomeCloseness bands', () => {
  assert.equal(resolveOutcomeCloseness({ cancelled: true }), 'cancelled');
  assert.equal(resolveOutcomeCloseness({ requested: 100, outcomeNamed: 10 }), 'lt25');
  assert.equal(resolveOutcomeCloseness({ requested: 100, outcomeNamed: 40 }), '25-50');
  assert.equal(resolveOutcomeCloseness({ requested: 100, outcomeNamed: 60 }), '50-75');
  assert.equal(resolveOutcomeCloseness({ requested: 100, outcomeNamed: 80 }), 'gte75');
});

test('filterLeadTimeAccuracyPoints by outcome closeness and size', () => {
  const points = [
    { modelId: MR01_ID, dtd: 180, groupId: 'a', sizeBand: '1', groupType: 'unknown', sailDate: '2025-01-01', gapAbs: 5, requested: 100, outcomeNamed: 80, outcomeCloseness: 'gte75' },
    { modelId: MR01_ID, dtd: 180, groupId: 'b', sizeBand: '2', groupType: 'unknown', sailDate: '2025-01-01', gapAbs: 20, requested: 100, outcomeNamed: 10, outcomeCloseness: 'lt25' },
  ];
  const filtered = filterLeadTimeAccuracyPoints(points, {
    outcomeCloseness: ['gte75'],
    sizeBands: ['1'],
  });
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].groupId, 'a');
});

test('aggregateLeadTimeBubbles computes MAE and win-rate', () => {
  const points = [
    { modelId: MR01_ID, dtd: 180, groupId: 'g1', gapAbs: 10, requested: 50, outcomeNamed: 40, sailDate: '2024-06-01', sizeBand: '1', groupType: 'unknown' },
    { modelId: MR02_ID, dtd: 180, groupId: 'g1', gapAbs: 4, requested: 50, outcomeNamed: 40, sailDate: '2024-06-01', sizeBand: '1', groupType: 'unknown' },
    { modelId: MR01_ID, dtd: 180, groupId: 'g2', gapAbs: 8, requested: 40, outcomeNamed: 30, sailDate: '2024-07-01', sizeBand: '1', groupType: 'unknown' },
    { modelId: MR02_ID, dtd: 180, groupId: 'g2', gapAbs: 12, requested: 40, outcomeNamed: 30, sailDate: '2024-07-01', sizeBand: '1', groupType: 'unknown' },
    { modelId: MR01_ID, dtd: 90, groupId: 'g1', gapAbs: 2, requested: 50, outcomeNamed: 40, sailDate: '2024-06-01', sizeBand: '1', groupType: 'unknown' },
    { modelId: MR02_ID, dtd: 90, groupId: 'g1', gapAbs: 6, requested: 50, outcomeNamed: 40, sailDate: '2024-06-01', sizeBand: '1', groupType: 'unknown' },
  ];
  const bubbles = aggregateLeadTimeBubbles(points, { minN: 1 });
  const m2_180 = bubbles.find((b) => b.modelId === MR02_ID && b.dtd === 180);
  const m1_180 = bubbles.find((b) => b.modelId === MR01_ID && b.dtd === 180);
  assert.ok(m2_180 && m1_180);
  assert.equal(m2_180.mae, (4 + 12) / 2);
  assert.equal(m1_180.mae, (10 + 8) / 2);
  // g1: MR02 wins; g2: MR01 wins → each 50%
  assert.equal(m2_180.winRate, 0.5);
  assert.equal(m1_180.winRate, 0.5);

  const winners = winnerByDtd(bubbles, { yMetric: LEAD_TIME_Y_METRICS.MAE, minN: 1 });
  assert.equal(winners.get(180).modelId, MR02_ID);
  assert.equal(winners.get(90).modelId, MR01_ID);
});

test('winnerByDtd prefers win-rate when metric is winRate', () => {
  const bubbles = [
    { modelId: MR00_ID, dtd: 120, mae: 20, winRate: 0.8, n: 10 },
    { modelId: MR01_ID, dtd: 120, mae: 10, winRate: 0.2, n: 10 },
  ];
  const byMae = winnerByDtd(bubbles, { yMetric: LEAD_TIME_Y_METRICS.MAE, minN: 5 });
  const byWin = winnerByDtd(bubbles, { yMetric: LEAD_TIME_Y_METRICS.WIN_RATE, minN: 5 });
  assert.equal(byMae.get(120).modelId, MR01_ID);
  assert.equal(byWin.get(120).modelId, MR00_ID);
});

test('buildLeadTimeAccuracyChartModel encodes bubbles', () => {
  const bubbles = [
    { modelId: MR01_ID, dtd: 180, mae: 12, winRate: 0.6, n: 20 },
    { modelId: MR02_ID, dtd: 180, mae: 8, winRate: 0.4, n: 20 },
    { modelId: MR01_ID, dtd: 90, mae: 5, winRate: 0.7, n: 3, belowMinN: true },
  ];
  const model = buildLeadTimeAccuracyChartModel(bubbles, {
    yMetric: LEAD_TIME_Y_METRICS.MAE,
    minN: 5,
    hideBelowMinN: true,
  });
  assert.equal(model.yMetric, 'mae');
  assert.ok(model.datasets.every((ds) => ds.data.every((p) => p.x !== 90)));
  const m2 = model.datasets.find((ds) => ds.modelId === MR02_ID);
  assert.equal(m2.data[0].y, 8);
  assert.equal(m2.data[0].x, 180);
});

test('buildLeadTimeAccuracyPoints scores present checkpoints only', () => {
  const series = {
    groupId: 'g1',
    sailDateFrom: '2025-06-01',
    namedGuests: 40,
    shipCode: 'SH',
    days: [
      {
        changedDate: '2024-12-01',
        status: 'OF',
        requestedGuests: 50,
        namedGuests: 0,
        sourceMr: 0.7,
      },
      {
        changedDate: '2025-03-01',
        status: 'BK',
        requestedGuests: 50,
        namedGuests: 20,
        sourceMr: 0.75,
      },
      {
        changedDate: '2025-06-01',
        status: 'BK',
        requestedGuests: 50,
        namedGuests: 40,
        sourceMr: 0.8,
      },
    ],
  };
  const points = buildLeadTimeAccuracyPoints([series], {
    modelIds: [MR01_ID],
    checkpoints: [180, 90, 0, 9999],
  });
  const dtds = [...new Set(points.map((p) => p.dtd))].sort((a, b) => b - a);
  // 9999 has no history; 180/90/0 should exist depending on asOfAtDtd coverage
  assert.ok(!dtds.includes(9999));
  assert.ok(points.every((p) => p.modelId === MR01_ID));
  assert.ok(points.every((p) => p.outcomeCloseness));
});

test('summarizeLeadTimeAccuracy exposes far winners', () => {
  const bubbles = [
    { modelId: MR02_ID, dtd: 180, mae: 5, winRate: 0.7, n: 12 },
    { modelId: MR01_ID, dtd: 180, mae: 9, winRate: 0.3, n: 12 },
    { modelId: MR01_ID, dtd: 120, mae: 4, winRate: 0.6, n: 12 },
    { modelId: MR02_ID, dtd: 120, mae: 6, winRate: 0.4, n: 12 },
  ];
  const summary = summarizeLeadTimeAccuracy(bubbles, { minN: 5 });
  assert.equal(summary.farWinners.find((r) => r.dtd === 180).modelId, MR02_ID);
  assert.equal(summary.farWinners.find((r) => r.dtd === 120).modelId, MR01_ID);
});

test('resolveChangeFreqBand and resolveNamedRecencyBand', () => {
  assert.equal(resolveChangeFreqBand(0), '0');
  assert.equal(resolveChangeFreqBand(3), '1-5');
  assert.equal(resolveChangeFreqBand(10), '6-15');
  assert.equal(resolveChangeFreqBand(20), '16-40');
  assert.equal(resolveChangeFreqBand(50), '41+');
  assert.equal(resolveNamedRecencyBand({ requested: 100, namedAtHold: 0 }), 'none');
  assert.equal(resolveNamedRecencyBand({ requested: 100, namedAtHold: 10 }), 'early');
  assert.equal(resolveNamedRecencyBand({ requested: 100, namedAtHold: 50 }), 'mid');
  assert.equal(resolveNamedRecencyBand({ requested: 100, namedAtHold: 80 }), 'late');
});

test('filterLeadTimeAccuracyPoints by change freq and named recency', () => {
  const points = [
    {
      modelId: MR01_ID, dtd: 180, groupId: 'a', sizeBand: '1', groupType: 'unknown',
      sailDate: '2025-01-01', gapAbs: 5, requested: 100, namedAtHold: 0,
      changeDays: 2, changeFreqBand: '1-5', namedRecencyBand: 'none', outcomeCloseness: 'gte75',
    },
    {
      modelId: MR01_ID, dtd: 180, groupId: 'b', sizeBand: '1', groupType: 'unknown',
      sailDate: '2025-01-01', gapAbs: 8, requested: 100, namedAtHold: 80,
      changeDays: 50, changeFreqBand: '41+', namedRecencyBand: 'late', outcomeCloseness: 'gte75',
    },
  ];
  const filtered = filterLeadTimeAccuracyPoints(points, {
    changeFreqBands: ['1-5'],
    namedRecencyBands: ['none'],
  });
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].groupId, 'a');
});

test('aggregateLeadTimeWinStacks weights pax and splits ties', () => {
  const points = [
    { modelId: MR01_ID, dtd: 180, groupId: 'g1', gapAbs: 4, requested: 100, sailDate: '2024-06-01', sizeBand: '1', groupType: 'unknown' },
    { modelId: MR02_ID, dtd: 180, groupId: 'g1', gapAbs: 4, requested: 100, sailDate: '2024-06-01', sizeBand: '1', groupType: 'unknown' },
    { modelId: MR01_ID, dtd: 180, groupId: 'g2', gapAbs: 10, requested: 40, sailDate: '2024-07-01', sizeBand: '1', groupType: 'unknown' },
    { modelId: MR02_ID, dtd: 180, groupId: 'g2', gapAbs: 2, requested: 40, sailDate: '2024-07-01', sizeBand: '1', groupType: 'unknown' },
  ];
  const stacks = aggregateLeadTimeWinStacks(points, { minN: 1 });
  const m1 = stacks.find((s) => s.modelId === MR01_ID && s.dtd === 180);
  const m2 = stacks.find((s) => s.modelId === MR02_ID && s.dtd === 180);
  assert.ok(m1 && m2);
  // g1 tie 0.5 each; g2 MR02 wins → MR01 groups 0.5, MR02 groups 1.5
  assert.equal(m1.winsGroups, 0.5);
  assert.equal(m2.winsGroups, 1.5);
  // g1 pax 0.5*100; g2 pax 40 → MR01 50, MR02 90
  assert.equal(m1.winsPax, 50);
  assert.equal(m2.winsPax, 90);
  assert.ok(Math.abs((m1.winsGroups + m2.winsGroups) - 2) < 1e-9);
  assert.ok(Math.abs((m1.winsPax + m2.winsPax) - 140) < 1e-9);

  const byGroups = winnerByDtd(stacks, { yMetric: LEAD_TIME_STACK_Y.GROUPS, minN: 1 });
  assert.equal(byGroups.get(180).modelId, MR02_ID);
  const byPax = winnerByDtd(stacks, { yMetric: LEAD_TIME_STACK_Y.PAX, minN: 1 });
  assert.equal(byPax.get(180).modelId, MR02_ID);
});

test('buildLeadTimeWinStackChartModel share stacks to 100', () => {
  const stacks = [
    { modelId: MR01_ID, dtd: 180, winsGroups: 30, winsPax: 300, n: 50, mae: 8, winRate: 0.6, shareGroups: 0.6, sharePax: 0.5, belowMinN: false },
    { modelId: MR02_ID, dtd: 180, winsGroups: 20, winsPax: 300, n: 50, mae: 10, winRate: 0.4, shareGroups: 0.4, sharePax: 0.5, belowMinN: false },
  ];
  const share = buildLeadTimeWinStackChartModel(stacks, {
    stackY: LEAD_TIME_STACK_Y.GROUPS,
    stackMode: LEAD_TIME_STACK_MODE.SHARE,
    minN: 5,
  });
  assert.equal(share.max100, true);
  assert.deepEqual(share.labels, ['180']);
  const m1 = share.datasets.find((d) => d.modelId === MR01_ID);
  assert.equal(m1.data[0].y, 60);
  const abs = buildLeadTimeWinStackChartModel(stacks, {
    stackY: LEAD_TIME_STACK_Y.PAX,
    stackMode: LEAD_TIME_STACK_MODE.ABSOLUTE,
    minN: 5,
  });
  assert.equal(abs.max100, false);
  const m2 = abs.datasets.find((d) => d.modelId === MR02_ID);
  assert.equal(m2.data[0].y, 300);
});
