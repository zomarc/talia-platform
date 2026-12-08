/**
 * MR lead-time accuracy — aggregate model MAE / win-rate vs observation DTD (D024).
 *
 * X = lead time (DTD), Y = accuracy (MAE or win-rate), one bubble per model × checkpoint.
 */

import {
  ACCURACY_DTD_CHECKPOINTS,
} from './accuracy.js';
import {
  ACCURACY_OVER_TIME_MODEL_IDS,
  buildAccuracyOverTimePoints,
  holdAtObservationDtd,
} from './accuracyOverTime.js';

export const LEAD_TIME_MODEL_IDS = ACCURACY_OVER_TIME_MODEL_IDS;

export const LEAD_TIME_Y_METRICS = Object.freeze({
  MAE: 'mae',
  WIN_RATE: 'winRate',
});

export const DEFAULT_LEAD_TIME_Y_METRIC = LEAD_TIME_Y_METRICS.MAE;
export const DEFAULT_LEAD_TIME_MIN_N = 5;

/** Outcome closeness bands on finalNamed / requested at sail. */
export const OUTCOME_CLOSENESS_BANDS = Object.freeze([
  Object.freeze({ id: 'cancelled', label: 'Cancelled' }),
  Object.freeze({ id: 'lt25', label: '<25%' }),
  Object.freeze({ id: '25-50', label: '25–50%' }),
  Object.freeze({ id: '50-75', label: '50–75%' }),
  Object.freeze({ id: 'gte75', label: '≥75%' }),
]);

const dateKey = (value) => {
  const match = String(value || '').match(/\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : '';
};

/**
 * Band id for how close final named got to requested.
 * @param {{ outcomeNamed?: number, requested?: number, cancelled?: boolean }} row
 */
export function resolveOutcomeCloseness(row = {}) {
  if (row.cancelled) return 'cancelled';
  const req = Math.round(Number(row.requested) || 0);
  const out = Math.round(Number(row.outcomeNamed) || 0);
  if (req <= 0) return 'unknown';
  const ratio = out / req;
  if (ratio < 0.25) return 'lt25';
  if (ratio < 0.5) return '25-50';
  if (ratio < 0.75) return '50-75';
  return 'gte75';
}

/**
 * Score each series × model at every present DTD checkpoint.
 * Reuses single-DTD scorer; does not invent missing checkpoints.
 *
 * @param {object[]} seriesList
 * @param {{
 *   modelIds?: string[],
 *   checkpoints?: number[],
 *   historicHolds?: object[],
 *   peerCap?: number,
 *   mr01Params?: object,
 *   mr02Params?: object,
 *   mr03Params?: object,
 * }} [options]
 */
export function buildLeadTimeAccuracyPoints(seriesList = [], options = {}) {
  const checkpoints = (options.checkpoints?.length
    ? options.checkpoints
    : ACCURACY_DTD_CHECKPOINTS
  ).map(Number).filter((n) => Number.isFinite(n) && n >= 0);

  const modelIds = options.modelIds?.length
    ? options.modelIds
    : [...LEAD_TIME_MODEL_IDS];

  // Prefer a mid-horizon peer universe when caller did not supply holds.
  const historicHolds = options.historicHolds?.length
    ? options.historicHolds
    : (seriesList || [])
      .map((series) => holdAtObservationDtd(series, 180))
      .filter(Boolean);

  const points = [];
  for (const dtd of checkpoints) {
    const built = buildAccuracyOverTimePoints(seriesList, {
      ...options,
      observationDtd: dtd,
      modelIds,
      historicHolds,
    });
    for (const p of built) {
      points.push({
        ...p,
        outcomeCloseness: resolveOutcomeCloseness({
          outcomeNamed: p.outcomeNamed,
          requested: p.requested,
          cancelled: Boolean(p.cancelled),
        }),
      });
    }
  }
  return points;
}

/**
 * Filter per-group×model×dtd points before aggregation.
 */
export function filterLeadTimeAccuracyPoints(points = [], filters = {}) {
  const sizeBands = filters.sizeBands?.length ? new Set(filters.sizeBands.map(String)) : null;
  const groupTypes = filters.groupTypes?.length ? new Set(filters.groupTypes.map(String)) : null;
  const modelIds = filters.modelIds?.length ? new Set(filters.modelIds.map(String)) : null;
  const closeness = filters.outcomeCloseness?.length
    ? new Set(filters.outcomeCloseness.map(String))
    : null;
  const dateFrom = dateKey(filters.dateFrom);
  const dateTo = dateKey(filters.dateTo);

  return (points || []).filter((p) => {
    if (modelIds && !modelIds.has(String(p.modelId))) return false;
    if (sizeBands && !sizeBands.has(String(p.sizeBand ?? 'unknown'))) return false;
    const gt = p.groupType == null || p.groupType === '' ? 'unknown' : String(p.groupType);
    if (groupTypes && !groupTypes.has(gt)) return false;
    const band = p.outcomeCloseness
      || resolveOutcomeCloseness({
        outcomeNamed: p.outcomeNamed,
        requested: p.requested,
        cancelled: Boolean(p.cancelled),
      });
    if (closeness && !closeness.has(String(band))) return false;
    if (dateFrom && p.sailDate < dateFrom) return false;
    if (dateTo && p.sailDate > dateTo) return false;
    return true;
  });
}

/**
 * Aggregate filtered points into one bubble per (modelId, dtd).
 * @returns {Array<{
 *   modelId: string,
 *   dtd: number,
 *   mae: number|null,
 *   winRate: number|null,
 *   n: number,
 *   wins: number,
 *   coverage: number,
 * }>}
 */
export function aggregateLeadTimeBubbles(points = [], filters = {}) {
  const filtered = filterLeadTimeAccuracyPoints(points, filters);
  const minN = Number.isFinite(Number(filters.minN))
    ? Math.max(1, Math.round(Number(filters.minN)))
    : DEFAULT_LEAD_TIME_MIN_N;

  /** @type {Map<string, Map<string, { gapAbs: number, modelId: string }[]>>} */
  const byDtdGroup = new Map();
  for (const p of filtered) {
    const dtd = Number(p.dtd);
    if (!Number.isFinite(dtd) || !Number.isFinite(Number(p.gapAbs))) continue;
    const groupKey = String(p.groupId);
    if (!byDtdGroup.has(dtd)) byDtdGroup.set(dtd, new Map());
    const groups = byDtdGroup.get(dtd);
    if (!groups.has(groupKey)) groups.set(groupKey, []);
    groups.get(groupKey).push({
      modelId: String(p.modelId),
      gapAbs: Number(p.gapAbs),
    });
  }

  /** @type {Map<string, { sum: number, n: number, wins: number }>} */
  const stats = new Map();
  const keyOf = (modelId, dtd) => `${modelId}@@${dtd}`;

  for (const [dtd, groups] of byDtdGroup.entries()) {
    for (const rows of groups.values()) {
      if (!rows.length) continue;
      let bestGap = Infinity;
      const winners = new Set();
      for (const row of rows) {
        const sk = keyOf(row.modelId, dtd);
        if (!stats.has(sk)) stats.set(sk, { sum: 0, n: 0, wins: 0 });
        const s = stats.get(sk);
        s.sum += row.gapAbs;
        s.n += 1;
        if (row.gapAbs < bestGap - 1e-9) {
          bestGap = row.gapAbs;
          winners.clear();
          winners.add(row.modelId);
        } else if (Math.abs(row.gapAbs - bestGap) <= 1e-9) {
          winners.add(row.modelId);
        }
      }
      // Ties: each tied model gets a fractional win so win-rates still sum sensibly.
      const share = winners.size ? 1 / winners.size : 0;
      for (const modelId of winners) {
        const s = stats.get(keyOf(modelId, dtd));
        if (s) s.wins += share;
      }
    }
  }

  const bubbles = [];
  for (const [sk, s] of stats.entries()) {
    const [modelId, dtdStr] = sk.split('@@');
    const dtd = Number(dtdStr);
    const mae = s.n > 0 ? s.sum / s.n : null;
    const winRate = s.n > 0 ? s.wins / s.n : null;
    bubbles.push({
      modelId,
      dtd,
      mae,
      winRate,
      n: s.n,
      wins: s.wins,
      coverage: s.n,
      belowMinN: s.n < minN,
    });
  }

  return bubbles
    .sort((a, b) => b.dtd - a.dtd || String(a.modelId).localeCompare(String(b.modelId)));
}

/**
 * Winner model per DTD (ignores bubbles below minN when any qualifying exist).
 * @param {object[]} bubbles
 * @param {{ yMetric?: string, minN?: number }} [options]
 * @returns {Map<number, { modelId: string, mae: number|null, winRate: number|null, n: number, nextModelId: string|null, nextMae: number|null, nextWinRate: number|null }>}
 */
export function winnerByDtd(bubbles = [], options = {}) {
  const yMetric = options.yMetric === LEAD_TIME_Y_METRICS.WIN_RATE
    ? LEAD_TIME_Y_METRICS.WIN_RATE
    : LEAD_TIME_Y_METRICS.MAE;
  const minN = Number.isFinite(Number(options.minN))
    ? Math.max(1, Math.round(Number(options.minN)))
    : DEFAULT_LEAD_TIME_MIN_N;

  /** @type {Map<number, object[]>} */
  const byDtd = new Map();
  for (const b of bubbles || []) {
    const dtd = Number(b.dtd);
    if (!Number.isFinite(dtd)) continue;
    if (!byDtd.has(dtd)) byDtd.set(dtd, []);
    byDtd.get(dtd).push(b);
  }

  /** @type {Map<number, object>} */
  const winners = new Map();
  for (const [dtd, rows] of byDtd.entries()) {
    const qualifying = rows.filter((r) => Number(r.n) >= minN);
    const pool = qualifying.length ? qualifying : rows;
    if (!pool.length) continue;

    const ranked = [...pool].sort((a, b) => {
      if (yMetric === LEAD_TIME_Y_METRICS.WIN_RATE) {
        const aw = Number(a.winRate);
        const bw = Number(b.winRate);
        if (bw !== aw) return (bw || 0) - (aw || 0);
      } else {
        const am = Number(a.mae);
        const bm = Number(b.mae);
        if (am !== bm) return (am || Infinity) - (bm || Infinity);
      }
      return String(a.modelId).localeCompare(String(b.modelId));
    });

    const top = ranked[0];
    const next = ranked[1] || null;
    winners.set(dtd, {
      modelId: top.modelId,
      mae: top.mae,
      winRate: top.winRate,
      n: top.n,
      nextModelId: next?.modelId ?? null,
      nextMae: next?.mae ?? null,
      nextWinRate: next?.winRate ?? null,
    });
  }
  return winners;
}

export const LEAD_TIME_X_SCALES = Object.freeze({
  LINEAR: 'linear',
  LOG: 'log',
});

export const DEFAULT_LEAD_TIME_X_SCALE = LEAD_TIME_X_SCALES.LINEAR;

/**
 * Map a DTD onto the chart X value (log cannot plot 0).
 * @param {number} dtd
 * @param {'linear'|'log'} [xScale]
 * @param {number} [logFloor]
 */
export function leadTimeAxisX(dtd, xScale = LEAD_TIME_X_SCALES.LINEAR, logFloor = 1) {
  const n = Number(dtd);
  if (!Number.isFinite(n) || n < 0) return null;
  if (xScale === LEAD_TIME_X_SCALES.LOG) {
    const floor = Number.isFinite(Number(logFloor)) && Number(logFloor) > 0
      ? Number(logFloor)
      : 1;
    return Math.max(n, floor);
  }
  return n;
}

/**
 * Chart.js scatter datasets — one dataset per model.
 * X = dtd (or log-mapped), Y = mae or winRate×100, r scaled from n.
 *
 * @param {object[]} bubbles
 * @param {{
 *   modelIds?: string[],
 *   yMetric?: string,
 *   xScale?: string,
 *   logFloor?: number,
 *   minN?: number,
 *   hideBelowMinN?: boolean,
 *   radiusMin?: number,
 *   radiusMax?: number,
 * }} [options]
 */
export function buildLeadTimeAccuracyChartModel(bubbles = [], options = {}) {
  const yMetric = options.yMetric === LEAD_TIME_Y_METRICS.WIN_RATE
    ? LEAD_TIME_Y_METRICS.WIN_RATE
    : LEAD_TIME_Y_METRICS.MAE;
  const xScale = options.xScale === LEAD_TIME_X_SCALES.LOG
    ? LEAD_TIME_X_SCALES.LOG
    : LEAD_TIME_X_SCALES.LINEAR;
  const minN = Number.isFinite(Number(options.minN))
    ? Math.max(1, Math.round(Number(options.minN)))
    : DEFAULT_LEAD_TIME_MIN_N;
  const hideBelowMinN = options.hideBelowMinN !== false;
  const radiusMin = Number.isFinite(Number(options.radiusMin)) ? Number(options.radiusMin) : 6;
  const radiusMax = Number.isFinite(Number(options.radiusMax)) ? Number(options.radiusMax) : 22;
  const logFloor = Number.isFinite(Number(options.logFloor)) && Number(options.logFloor) > 0
    ? Number(options.logFloor)
    : 1;

  const modelIds = options.modelIds?.length
    ? options.modelIds
    : [...new Set((bubbles || []).map((b) => b.modelId))];

  const visible = (bubbles || []).filter((b) => {
    if (!modelIds.includes(b.modelId)) return false;
    if (hideBelowMinN && Number(b.n) < minN) return false;
    const y = yMetric === LEAD_TIME_Y_METRICS.WIN_RATE ? b.winRate : b.mae;
    return Number.isFinite(Number(y));
  });

  const ns = visible.map((b) => Number(b.n)).filter((n) => Number.isFinite(n) && n > 0);
  const nMin = ns.length ? Math.min(...ns) : 1;
  const nMax = ns.length ? Math.max(...ns) : 1;

  const radiusFor = (n) => {
    const v = Number(n) || 0;
    if (nMax <= nMin) return (radiusMin + radiusMax) / 2;
    const t = Math.sqrt((v - nMin) / (nMax - nMin));
    return radiusMin + t * (radiusMax - radiusMin);
  };

  // Scatter points with `r` for pointRadius (Chart.js bubble + parsing:false ignores r).
  const datasets = modelIds.map((modelId) => {
    const rows = visible.filter((b) => b.modelId === modelId);
    return {
      label: modelId,
      modelId,
      type: 'scatter',
      data: rows.map((b) => ({
        x: leadTimeAxisX(b.dtd, xScale, logFloor),
        y: yMetric === LEAD_TIME_Y_METRICS.WIN_RATE
          ? Number(b.winRate) * 100
          : Number(b.mae),
        r: radiusFor(b.n),
        modelId: b.modelId,
        dtd: b.dtd,
        mae: b.mae,
        winRate: b.winRate,
        n: b.n,
      })),
    };
  }).filter((ds) => ds.data.length);

  const dtds = [...new Set(visible.map((b) => Number(b.dtd)))]
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => b - a);

  return {
    datasets,
    dtds,
    yMetric,
    xScale,
    logFloor,
    yLabel: yMetric === LEAD_TIME_Y_METRICS.WIN_RATE
      ? 'Win rate (%) — share of groups this model got closest'
      : 'Average error in guests (MAE) — lower is better',
  };
}

/**
 * Snapshot summary for the report strip.
 */
export function summarizeLeadTimeAccuracy(bubbles = [], options = {}) {
  const winners = winnerByDtd(bubbles, options);
  const far = [180, 120].map((dtd) => {
    const w = winners.get(dtd);
    return w
      ? { dtd, modelId: w.modelId, mae: w.mae, winRate: w.winRate, n: w.n }
      : { dtd, modelId: null, mae: null, winRate: null, n: 0 };
  });
  const modelIds = [...new Set((bubbles || []).map((b) => b.modelId))];
  const nBubbles = (bubbles || []).filter((b) => !b.belowMinN).length;
  return {
    nBubbles,
    nModels: modelIds.length,
    farWinners: far,
    winners,
  };
}

export default {
  buildLeadTimeAccuracyPoints,
  filterLeadTimeAccuracyPoints,
  aggregateLeadTimeBubbles,
  winnerByDtd,
  buildLeadTimeAccuracyChartModel,
  summarizeLeadTimeAccuracy,
};
