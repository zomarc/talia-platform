/**
 * MR lead-time accuracy — model wins vs observation DTD (D024).
 *
 * Primary chart: stacked bars (share of wins by model at each lead time).
 * Y = groups won or requested-pax weighted wins.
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

/** Chart presentation: client stack vs analyst bubble scatter. */
export const LEAD_TIME_CHART_VIEWS = Object.freeze({
  STACK: 'stack',
  BUBBLE: 'bubble',
});

export const DEFAULT_LEAD_TIME_CHART_VIEW = LEAD_TIME_CHART_VIEWS.STACK;

/** Bubble Y metrics (+ stack aliases for winner ranking). */
export const LEAD_TIME_Y_METRICS = Object.freeze({
  MAE: 'mae',
  WIN_RATE: 'winRate',
  GROUPS: 'groups',
  PAX: 'pax',
});

export const DEFAULT_LEAD_TIME_BUBBLE_Y = LEAD_TIME_Y_METRICS.MAE;

export const LEAD_TIME_STACK_Y = Object.freeze({
  GROUPS: 'groups',
  PAX: 'pax',
});

export const DEFAULT_LEAD_TIME_STACK_Y = LEAD_TIME_STACK_Y.GROUPS;

export const LEAD_TIME_STACK_MODE = Object.freeze({
  SHARE: 'share',
  ABSOLUTE: 'absolute',
});

export const DEFAULT_LEAD_TIME_STACK_MODE = LEAD_TIME_STACK_MODE.SHARE;

/** @deprecated prefer DEFAULT_LEAD_TIME_BUBBLE_Y / DEFAULT_LEAD_TIME_STACK_Y */
export const DEFAULT_LEAD_TIME_Y_METRIC = DEFAULT_LEAD_TIME_BUBBLE_Y;
export const DEFAULT_LEAD_TIME_MIN_N = 5;

/** Outcome closeness bands on finalNamed / requested at sail. */
export const OUTCOME_CLOSENESS_BANDS = Object.freeze([
  Object.freeze({ id: 'cancelled', label: 'Cancelled' }),
  Object.freeze({ id: 'lt25', label: '<25%' }),
  Object.freeze({ id: '25-50', label: '25–50%' }),
  Object.freeze({ id: '50-75', label: '50–75%' }),
  Object.freeze({ id: 'gte75', label: '≥75%' }),
]);

/** Header change-day count bands (path `changeDays`). */
export const CHANGE_FREQ_BANDS = Object.freeze([
  Object.freeze({ id: '0', label: '0', min: 0, max: 0 }),
  Object.freeze({ id: '1-5', label: '1–5', min: 1, max: 5 }),
  Object.freeze({ id: '6-15', label: '6–15', min: 6, max: 15 }),
  Object.freeze({ id: '16-40', label: '16–40', min: 16, max: 40 }),
  Object.freeze({ id: '41+', label: '41+', min: 41, max: Infinity }),
]);

/** Named ÷ requested at the observation hold (how named when scored). */
export const NAMED_RECENCY_BANDS = Object.freeze([
  Object.freeze({ id: 'none', label: 'None (0%)' }),
  Object.freeze({ id: 'early', label: 'Early (<25%)' }),
  Object.freeze({ id: 'mid', label: 'Mid (25–75%)' }),
  Object.freeze({ id: 'late', label: 'Late (≥75%)' }),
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
 * Band for path change-day count.
 * @param {number|null|undefined} changeDays
 */
export function resolveChangeFreqBand(changeDays) {
  if (changeDays == null || !Number.isFinite(Number(changeDays))) return 'unknown';
  const n = Math.max(0, Math.round(Number(changeDays)));
  for (const band of CHANGE_FREQ_BANDS) {
    if (n >= band.min && n <= band.max) return band.id;
  }
  return 'unknown';
}

/**
 * Band for named-at-hold ÷ requested at observation.
 * @param {{ namedAtHold?: number, requested?: number }} row
 */
export function resolveNamedRecencyBand(row = {}) {
  const req = Math.round(Number(row.requested) || 0);
  const named = Math.round(Number(row.namedAtHold) || 0);
  if (req <= 0) return 'unknown';
  if (named <= 0) return 'none';
  const ratio = named / req;
  if (ratio < 0.25) return 'early';
  if (ratio < 0.75) return 'mid';
  return 'late';
}

/**
 * Score each series × model at every present DTD checkpoint.
 * Reuses single-DTD scorer; does not invent missing checkpoints.
 */
export function buildLeadTimeAccuracyPoints(seriesList = [], options = {}) {
  const checkpoints = (options.checkpoints?.length
    ? options.checkpoints
    : ACCURACY_DTD_CHECKPOINTS
  ).map(Number).filter((n) => Number.isFinite(n) && n >= 0);

  const modelIds = options.modelIds?.length
    ? options.modelIds
    : [...LEAD_TIME_MODEL_IDS];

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
      const namedAtHold = Math.round(Number(p.namedAtHold) || 0);
      const requested = Math.round(Number(p.requested) || 0);
      points.push({
        ...p,
        namedAtHold,
        changeDays: p.changeDays,
        changeFreqBand: resolveChangeFreqBand(p.changeDays),
        namedRecencyBand: resolveNamedRecencyBand({ namedAtHold, requested }),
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
  const changeFreq = filters.changeFreqBands?.length
    ? new Set(filters.changeFreqBands.map(String))
    : null;
  const namedRecency = filters.namedRecencyBands?.length
    ? new Set(filters.namedRecencyBands.map(String))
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
    const freq = p.changeFreqBand || resolveChangeFreqBand(p.changeDays);
    if (changeFreq && !changeFreq.has(String(freq))) return false;
    const recency = p.namedRecencyBand
      || resolveNamedRecencyBand({
        namedAtHold: p.namedAtHold,
        requested: p.requested,
      });
    if (namedRecency && !namedRecency.has(String(recency))) return false;
    if (dateFrom && p.sailDate < dateFrom) return false;
    if (dateTo && p.sailDate > dateTo) return false;
    return true;
  });
}

/**
 * Aggregate filtered points into one bubble per (modelId, dtd) — MAE / win-rate.
 */
export function aggregateLeadTimeBubbles(points = [], filters = {}) {
  const stacks = aggregateLeadTimeWinStacks(points, filters);
  return stacks.map((s) => ({
    modelId: s.modelId,
    dtd: s.dtd,
    mae: s.mae,
    winRate: s.winRate,
    n: s.n,
    wins: s.winsGroups,
    coverage: s.n,
    belowMinN: s.belowMinN,
    winsGroups: s.winsGroups,
    winsPax: s.winsPax,
    shareGroups: s.shareGroups,
    sharePax: s.sharePax,
  }));
}

/**
 * Per model × DTD win stacks (groups + requested-pax weight). Ties split fractionally.
 *
 * @returns {Array<{
 *   modelId: string,
 *   dtd: number,
 *   winsGroups: number,
 *   winsPax: number,
 *   n: number,
 *   mae: number|null,
 *   winRate: number|null,
 *   shareGroups: number|null,
 *   sharePax: number|null,
 *   belowMinN: boolean,
 * }>}
 */
export function aggregateLeadTimeWinStacks(points = [], filters = {}) {
  const filtered = filterLeadTimeAccuracyPoints(points, filters);
  const minN = Number.isFinite(Number(filters.minN))
    ? Math.max(1, Math.round(Number(filters.minN)))
    : DEFAULT_LEAD_TIME_MIN_N;

  /** @type {Map<number, Map<string, { gapAbs: number, modelId: string, requested: number }[]>>} */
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
      requested: Math.max(0, Math.round(Number(p.requested) || 0)),
    });
  }

  /** @type {Map<string, { sum: number, n: number, winsGroups: number, winsPax: number }>} */
  const stats = new Map();
  /** @type {Map<number, { groups: number, pax: number }>} */
  const totals = new Map();
  const keyOf = (modelId, dtd) => `${modelId}@@${dtd}`;

  for (const [dtd, groups] of byDtdGroup.entries()) {
    let dtdGroups = 0;
    let dtdPax = 0;
    for (const rows of groups.values()) {
      if (!rows.length) continue;
      const requested = rows[0].requested;
      dtdGroups += 1;
      dtdPax += requested;

      let bestGap = Infinity;
      const winners = new Set();
      for (const row of rows) {
        const sk = keyOf(row.modelId, dtd);
        if (!stats.has(sk)) stats.set(sk, { sum: 0, n: 0, winsGroups: 0, winsPax: 0 });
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
      const share = winners.size ? 1 / winners.size : 0;
      for (const modelId of winners) {
        const s = stats.get(keyOf(modelId, dtd));
        if (!s) continue;
        s.winsGroups += share;
        s.winsPax += share * requested;
      }
    }
    totals.set(dtd, { groups: dtdGroups, pax: dtdPax });
  }

  const stacks = [];
  for (const [sk, s] of stats.entries()) {
    const [modelId, dtdStr] = sk.split('@@');
    const dtd = Number(dtdStr);
    const tot = totals.get(dtd) || { groups: 0, pax: 0 };
    const mae = s.n > 0 ? s.sum / s.n : null;
    const winRate = s.n > 0 ? s.winsGroups / s.n : null;
    stacks.push({
      modelId,
      dtd,
      winsGroups: s.winsGroups,
      winsPax: s.winsPax,
      n: s.n,
      mae,
      winRate,
      shareGroups: tot.groups > 0 ? s.winsGroups / tot.groups : null,
      sharePax: tot.pax > 0 ? s.winsPax / tot.pax : null,
      belowMinN: s.n < minN,
      totalGroups: tot.groups,
      totalPax: tot.pax,
    });
  }

  return stacks
    .sort((a, b) => b.dtd - a.dtd || String(a.modelId).localeCompare(String(b.modelId)));
}

/**
 * Winner model per DTD from bubbles or stacks.
 * Stack Y: groups → max winsGroups; pax → max winsPax; else MAE / winRate.
 */
export function winnerByDtd(bubbles = [], options = {}) {
  const yMetric = options.yMetric || options.stackY || LEAD_TIME_Y_METRICS.MAE;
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
      if (yMetric === LEAD_TIME_STACK_Y.GROUPS || yMetric === LEAD_TIME_Y_METRICS.GROUPS) {
        const aw = Number(a.winsGroups ?? a.wins ?? 0);
        const bw = Number(b.winsGroups ?? b.wins ?? 0);
        if (bw !== aw) return bw - aw;
      } else if (yMetric === LEAD_TIME_STACK_Y.PAX || yMetric === LEAD_TIME_Y_METRICS.PAX) {
        const aw = Number(a.winsPax ?? 0);
        const bw = Number(b.winsPax ?? 0);
        if (bw !== aw) return bw - aw;
      } else if (yMetric === LEAD_TIME_Y_METRICS.WIN_RATE) {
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
      winsGroups: top.winsGroups ?? top.wins ?? null,
      winsPax: top.winsPax ?? null,
      shareGroups: top.shareGroups ?? null,
      sharePax: top.sharePax ?? null,
      nextModelId: next?.modelId ?? null,
      nextMae: next?.mae ?? null,
      nextWinRate: next?.winRate ?? null,
      nextWinsGroups: next?.winsGroups ?? next?.wins ?? null,
      nextWinsPax: next?.winsPax ?? null,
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
 * Bubble / scatter chart model — MAE or win-rate vs DTD (size = n).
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
 * Chart.js stacked bar model — one dataset per model, categories = DTDs (high → low).
 *
 * @param {object[]} stacks from aggregateLeadTimeWinStacks
 * @param {{
 *   modelIds?: string[],
 *   stackY?: string,
 *   stackMode?: string,
 *   minN?: number,
 *   hideBelowMinN?: boolean,
 * }} [options]
 */
export function buildLeadTimeWinStackChartModel(stacks = [], options = {}) {
  const stackY = options.stackY === LEAD_TIME_STACK_Y.PAX
    ? LEAD_TIME_STACK_Y.PAX
    : LEAD_TIME_STACK_Y.GROUPS;
  const stackMode = options.stackMode === LEAD_TIME_STACK_MODE.ABSOLUTE
    ? LEAD_TIME_STACK_MODE.ABSOLUTE
    : LEAD_TIME_STACK_MODE.SHARE;
  const minN = Number.isFinite(Number(options.minN))
    ? Math.max(1, Math.round(Number(options.minN)))
    : DEFAULT_LEAD_TIME_MIN_N;
  const hideBelowMinN = options.hideBelowMinN !== false;

  const modelIds = options.modelIds?.length
    ? options.modelIds
    : [...new Set((stacks || []).map((s) => s.modelId))];

  const visible = (stacks || []).filter((s) => {
    if (!modelIds.includes(s.modelId)) return false;
    if (hideBelowMinN && Number(s.n) < minN) return false;
    return true;
  });

  const dtds = [...new Set(visible.map((s) => Number(s.dtd)))]
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => b - a);

  const byKey = new Map(visible.map((s) => [`${s.modelId}@@${s.dtd}`, s]));

  const valueOf = (row) => {
    if (!row) return 0;
    if (stackMode === LEAD_TIME_STACK_MODE.SHARE) {
      const share = stackY === LEAD_TIME_STACK_Y.PAX ? row.sharePax : row.shareGroups;
      return Number.isFinite(Number(share)) ? Number(share) * 100 : 0;
    }
    return stackY === LEAD_TIME_STACK_Y.PAX
      ? Number(row.winsPax) || 0
      : Number(row.winsGroups) || 0;
  };

  const datasets = modelIds.map((modelId) => ({
    label: modelId,
    modelId,
    stack: 'wins',
    data: dtds.map((dtd) => {
      const row = byKey.get(`${modelId}@@${dtd}`);
      return {
        x: String(dtd),
        y: valueOf(row),
        modelId,
        dtd,
        mae: row?.mae ?? null,
        winRate: row?.winRate ?? null,
        winsGroups: row?.winsGroups ?? 0,
        winsPax: row?.winsPax ?? 0,
        shareGroups: row?.shareGroups ?? null,
        sharePax: row?.sharePax ?? null,
        n: row?.n ?? 0,
        totalGroups: row?.totalGroups ?? 0,
        totalPax: row?.totalPax ?? 0,
      };
    }),
  })).filter((ds) => ds.data.some((p) => Number(p.y) > 0 || Number(p.n) > 0));

  const yLabel = stackMode === LEAD_TIME_STACK_MODE.SHARE
    ? (stackY === LEAD_TIME_STACK_Y.PAX
      ? 'Share of requested guests won (%)'
      : 'Share of groups won (%)')
    : (stackY === LEAD_TIME_STACK_Y.PAX
      ? 'Requested guests in groups won'
      : 'Number of groups won');

  return {
    type: 'bar',
    labels: dtds.map(String),
    dtds,
    datasets,
    stackY,
    stackMode,
    yLabel,
    stacked: true,
    max100: stackMode === LEAD_TIME_STACK_MODE.SHARE,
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
      ? {
        dtd,
        modelId: w.modelId,
        mae: w.mae,
        winRate: w.winRate,
        n: w.n,
        winsGroups: w.winsGroups,
        winsPax: w.winsPax,
      }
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
  aggregateLeadTimeWinStacks,
  winnerByDtd,
  buildLeadTimeAccuracyChartModel,
  buildLeadTimeWinStackChartModel,
  summarizeLeadTimeAccuracy,
  resolveChangeFreqBand,
  resolveNamedRecencyBand,
};
