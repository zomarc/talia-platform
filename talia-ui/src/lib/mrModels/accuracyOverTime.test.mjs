import assert from 'node:assert/strict';
import test from 'node:test';

import {
  holdAtObservationDtd,
  buildAccuracyOverTimePoints,
  filterAccuracyOverTimePoints,
  markOutliersIqr,
  cumulativeMeanSeries,
  buildAccuracyOverTimeChartModel,
  summarizeAccuracyOverTime,
  listSr00Outliers,
  pointRadiusForRequested,
  formatSizeBandLabel,
  POINT_RADIUS_MIN,
  POINT_RADIUS_MAX,
  DEFAULT_OBSERVATION_DTD,
  MR00_ID,
  SR00_ID,
  SIZE_BANDS,
} from './index.js';

const seriesNear = {
  groupId: 'G-NEAR',
  sailDateFrom: '2024-06-01',
  namedGuests: 40,
  days: [
    { changedDate: '2024-05-02', status: 'BK', requestedGuests: 40, namedGuests: 10, sourceMr: 0.5 },
  ],
};

const seriesFar = {
  groupId: 'G-FAR',
  sailDateFrom: '2024-09-01',
  namedGuests: 50,
  meta: { shipCode: 'CD', groupType: 'GROUP' },
  days: [
    {
      changedDate: '2024-03-05',
      status: 'OF',
      requestedGuests: 50,
      namedGuests: 0,
      sourceMr: 0.9,
    },
    {
      changedDate: '2024-08-01',
      status: 'BK',
      requestedGuests: 50,
      namedGuests: 40,
      sourceMr: 0.8,
    },
  ],
};

test('holdAtObservationDtd requires real history at that DTD', () => {
  assert.equal(holdAtObservationDtd(seriesNear, 180), null);
  const hold = holdAtObservationDtd(seriesFar, 180);
  assert.ok(hold);
  assert.equal(hold.dtd, 180);
  assert.equal(hold.groupId, 'G-FAR');
  assert.equal(hold.outcomeNamed, 50);
  assert.equal(DEFAULT_OBSERVATION_DTD, 180);
});

test('buildAccuracyOverTimePoints drops missing far checkpoints', () => {
  const points = buildAccuracyOverTimePoints([seriesNear, seriesFar], {
    observationDtd: 180,
    modelIds: [MR00_ID, SR00_ID],
  });
  assert.ok(points.every((p) => p.groupId === 'G-FAR'));
  assert.ok(points.some((p) => p.modelId === MR00_ID));
  assert.ok(points.some((p) => p.modelId === SR00_ID));
});

test('cumulativeMeanSeries and IQR outliers', () => {
  const base = [
    { modelId: 'MR00', sailDate: '2024-01-01', sailTime: Date.parse('2024-01-01T00:00:00Z'), gapAbs: 2, gapSigned: 2, groupId: 'a' },
    { modelId: 'MR00', sailDate: '2024-02-01', sailTime: Date.parse('2024-02-01T00:00:00Z'), gapAbs: 4, gapSigned: 4, groupId: 'b' },
    { modelId: 'MR00', sailDate: '2024-03-01', sailTime: Date.parse('2024-03-01T00:00:00Z'), gapAbs: 3, gapSigned: 3, groupId: 'c' },
    { modelId: 'MR00', sailDate: '2024-04-01', sailTime: Date.parse('2024-04-01T00:00:00Z'), gapAbs: 5, gapSigned: 5, groupId: 'd' },
    { modelId: 'MR00', sailDate: '2024-05-01', sailTime: Date.parse('2024-05-01T00:00:00Z'), gapAbs: 100, gapSigned: 100, groupId: 'e' },
  ];
  const marked = markOutliersIqr(base, { factor: 1.5 });
  assert.equal(marked.filter((p) => p.outlier).length, 1);
  assert.equal(marked.find((p) => p.groupId === 'e').outlier, true);

  const cum = cumulativeMeanSeries(marked, { excludeOutliers: true });
  assert.equal(cum.length, 4);
  assert.equal(cum[0].y, 2);
  assert.equal(cum[3].y, (2 + 4 + 3 + 5) / 4);

  const chart = buildAccuracyOverTimeChartModel(marked, {
    modelIds: ['MR00'],
    excludeOutliers: false,
    highlightOutliers: true,
  });
  assert.ok(chart.scatter.some((d) => d.kind === 'outlier'));
  assert.ok(chart.cumulative[0].data.length >= 4);

  const filtered = filterAccuracyOverTimePoints(marked, { modelIds: ['MR00'] });
  const summary = summarizeAccuracyOverTime(filtered);
  assert.equal(summary.nGroups, 5);
  assert.equal(summary.outlierCount, 1);
});

test('listSr00Outliers sorts by gap', () => {
  const points = markOutliersIqr([
    { modelId: SR00_ID, sailDate: '2024-01-01', sailTime: 1, gapAbs: 5, gapSigned: 5, groupId: 's1' },
    { modelId: SR00_ID, sailDate: '2024-02-01', sailTime: 2, gapAbs: 6, gapSigned: 6, groupId: 's2' },
    { modelId: SR00_ID, sailDate: '2024-03-01', sailTime: 3, gapAbs: 7, gapSigned: 7, groupId: 's3' },
    { modelId: SR00_ID, sailDate: '2024-04-01', sailTime: 4, gapAbs: 8, gapSigned: 8, groupId: 's4' },
    { modelId: SR00_ID, sailDate: '2024-05-01', sailTime: 5, gapAbs: 200, gapSigned: 200, groupId: 's5' },
  ]);
  const sr = listSr00Outliers(points);
  assert.ok(sr.length >= 1);
  assert.equal(sr[0].modelId, SR00_ID);
  assert.equal(sr[0].groupId, 's5');
});

test('pointRadiusForRequested uses log scale and clamps', () => {
  assert.equal(pointRadiusForRequested(null), POINT_RADIUS_MIN);
  assert.equal(pointRadiusForRequested(0), POINT_RADIUS_MIN);
  assert.equal(pointRadiusForRequested(-5), POINT_RADIUS_MIN);
  const small = pointRadiusForRequested(20);
  const mid = pointRadiusForRequested(60);
  const large = pointRadiusForRequested(200);
  const huge = pointRadiusForRequested(5000);
  assert.ok(small > POINT_RADIUS_MIN);
  assert.ok(mid > small);
  assert.ok(large > mid);
  // 60 vs 200 must stay visually distinct on log scale (not crushed together).
  assert.ok(large - mid >= 2);
  assert.equal(large, POINT_RADIUS_MAX);
  assert.equal(huge, POINT_RADIUS_MAX);
  assert.equal(pointRadiusForRequested(null, { outlier: true }), POINT_RADIUS_MIN + 2);
  assert.ok(pointRadiusForRequested(200, { outlier: true }) > POINT_RADIUS_MAX);
});

test('formatSizeBandLabel shows guest ranges without band index', () => {
  assert.equal(formatSizeBandLabel({ band: 1, min: 0, max: 8 }), '1–8');
  assert.equal(formatSizeBandLabel({ band: 6, min: 121, max: Infinity }), '121+');
  assert.equal(formatSizeBandLabel(3, SIZE_BANDS), '21–40');
  assert.equal(formatSizeBandLabel(null), '—');
});
