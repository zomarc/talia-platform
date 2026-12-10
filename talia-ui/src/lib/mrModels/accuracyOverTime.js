/**
 * MR model accuracy over calendar time — scatter points, cumulative MAE, outliers (D023).
 */

import { asOfAtDtd } from '../mrRetrospect.js';
import {
  absGapAtDtd,
  deriveAccuracySegmentAttrs,
  signedBiasAtDtd,
} from './accuracy.js';
import { scoreHoldWithPeers } from './mr02Backtest.js';
import {
  scoreWithModel,
  MR00_ID,
  MR01_ID,
  MR02_ID,
  MR03_ID,
  MR04_ID,
  SR00_ID,
  SR01_ID,
  modelNeedsPeerPrior,
} from './registry.js';
import { mergeMr02Params } from './mr02Params.js';
import { mergeMr03Params } from './mr03Params.js';
import { mergeMr04Params } from './mr04Params.js';

export const OBSERVATION_DTD_OPTIONS = Object.freeze([180, 120, 90, 30, 0]);
export const DEFAULT_OBSERVATION_DTD = 180;
export const DEFAULT_OUTLIER_IQR_FACTOR = 1.5;
export const ACCURACY_OVER_TIME_MODEL_IDS = Object.freeze([
  MR00_ID,
  MR01_ID,
  MR02_ID,
  MR03_ID,
  MR04_ID,
  SR00_ID,
  SR01_ID,
]);

const dateKey = (value) => {
  const match = String(value || '').match(/\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : '';
};

/**
 * Build a single as-of hold at observation DTD from a path-days series.
 * Returns null when that checkpoint has no history (do not invent points).
 */
export function holdAtObservationDtd(series, observationDtd = DEFAULT_OBSERVATION_DTD) {
  if (!series) return null;
  const sailDate = dateKey(series.sailDateFrom || series.sail_date_from);
  const dtd = Number(observationDtd);
  if (!sailDate || !Number.isFinite(dtd) || dtd < 0) return null;
  const asOf = asOfAtDtd(series.days || [], sailDate, dtd);
  if (!asOf) return null;
  const outcomeNamed = Math.round(Number(series.namedGuests ?? series.finalNamedGuests) || 0);
  const meta = series.meta || {};
  const changeDaysRaw = Number(
    series.changeDays ?? meta.changeDays ?? series.change_days ?? meta.change_days
  );
  return {
    groupId: series.groupId,
    sailDate,
    dtd,
    status: asOf.status,
    requestedGuests: asOf.requestedGuests,
    namedGuests: asOf.namedAtHold,
    sourceMr: asOf.sourceMr,
    probability: asOf.sourceMr,
    outcomeNamed,
    finalNamedGuests: outcomeNamed,
    changeDays: Number.isFinite(changeDaysRaw) ? changeDaysRaw : null,
    shipCode: meta.shipCode || series.shipCode || null,
    product: meta.product || series.product || null,
    market: meta.market || series.market || null,
    groupType: meta.groupType || series.groupType || null,
    agencyId: meta.agencyId || series.agencyId || null,
    cancelled: Boolean(series.cancelled ?? meta.cancelled),
  };
}

/**
 * Score holds at one observation DTD into scatter points (one per group × model).
 *
 * @param {object[]} seriesList path-day series (+ optional meta)
 * @param {{
 *   observationDtd?: number,
 *   modelIds?: string[],
 *   historicHolds?: object[],
 *   mr01Params?: object,
 *   mr02Params?: object,
 * }} [options]
 */
export function buildAccuracyOverTimePoints(seriesList = [], options = {}) {
  const observationDtd = Number.isFinite(Number(options.observationDtd))
    ? Number(options.observationDtd)
    : DEFAULT_OBSERVATION_DTD;
  const modelIds = options.modelIds?.length
    ? options.modelIds
    : [...ACCURACY_OVER_TIME_MODEL_IDS];
  const historicHolds = options.historicHolds || [];
  const mr01Params = options.mr01Params || {};
  const mr02Params = mergeMr02Params(options.mr02Params || {});
  const mr03Params = mergeMr03Params({
    ...mr01Params,
    ...mr02Params,
    ...(options.mr03Params || {}),
  });
  const mr04Params = mergeMr04Params({
    ...mr01Params,
    ...mr02Params,
    ...mr03Params,
    ...(options.mr04Params || {}),
    ...(options.excludeOutliers === false ? { excludeOutliers: false } : {}),
    ...(options.excludeOutliers === true ? { excludeOutliers: true } : {}),
  });
  const outlierGroupIds = options.outlierGroupIds || null;
  const needsPeers = modelIds.some((id) => modelNeedsPeerPrior(id));

  // Precompute holds once — avoids O(n) asOf work inside model loops.
  const holds = [];
  for (const series of seriesList || []) {
    const hold = holdAtObservationDtd(series, observationDtd);
    if (hold) holds.push(hold);
  }

  // Cap peer universe for peer models so scoring stays O(n·k) not pathological on large loads.
  const peerCap = Number.isFinite(Number(options.peerCap)) ? Number(options.peerCap) : 200;
  const peerUniverse = needsPeers
    ? [...(historicHolds.length ? historicHolds : holds)]
      .sort((a, b) => String(b.sailDate || '').localeCompare(String(a.sailDate || '')))
      .slice(0, Math.max(50, peerCap))
    : [];

  const points = [];
  for (const hold of holds) {
    const segmentAttrs = deriveAccuracySegmentAttrs({
      requestedGuests: hold.requestedGuests,
      sailDateFrom: hold.sailDate,
      shipCode: hold.shipCode,
      status: hold.status,
      product: hold.product,
      market: hold.market,
      groupType: hold.groupType,
    });
    const outcomeNamed = Math.round(Number(hold.outcomeNamed ?? hold.finalNamedGuests) || 0);

    for (const modelId of modelIds) {
      let scored;
      if (modelNeedsPeerPrior(modelId)) {
        // Exclude self from peers; reuse shared capped universe.
        const peers = peerUniverse.filter(
          (row) => String(row.groupId) !== String(hold.groupId)
        );
        const peerParams = modelId === MR04_ID
          ? { ...mr04Params, outlierGroupIds }
          : modelId === MR03_ID
            ? mr03Params
            : mr02Params;
        scored = scoreHoldWithPeers(
          { ...hold, outlierGroupIds },
          peers,
          peerParams,
          modelId
        );
      } else {
        scored = scoreWithModel(modelId, {
          status: hold.status,
          requested: hold.requestedGuests ?? hold.requested,
          named: hold.namedGuests ?? hold.named,
          probability: hold.sourceMr ?? hold.probability,
        }, mr01Params);
      }
      const expected = scored.expectedGuests;
      const gapAbs = absGapAtDtd(expected, outcomeNamed);
      const gapSigned = signedBiasAtDtd(expected, outcomeNamed);
      if (gapAbs == null) continue;
      const namedAtHold = Math.round(Number(hold.namedGuests ?? hold.named) || 0);
      points.push({
        groupId: hold.groupId,
        sailDate: hold.sailDate,
        sailTime: Date.parse(`${hold.sailDate}T00:00:00Z`),
        modelId,
        dtd: observationDtd,
        expected,
        outcomeNamed,
        requested: hold.requestedGuests,
        namedAtHold,
        changeDays: hold.changeDays,
        gapAbs,
        gapSigned,
        rate: scored.rate ?? null,
        sourceMr: hold.sourceMr,
        sizeBand: segmentAttrs.sizeBand,
        groupType: segmentAttrs.groupType || 'unknown',
        bookSlice: segmentAttrs.bookSlice,
        shipCode: segmentAttrs.shipCode,
        statusFamily: segmentAttrs.statusFamily,
        cancelled: Boolean(hold.cancelled),
        outlier: false,
      });
    }
  }
  return points.filter((p) => Number.isFinite(p.sailTime));
}

/**
 * Filter scatter points by UI criteria.
 */
export function filterAccuracyOverTimePoints(points = [], filters = {}) {
  const sizeBands = filters.sizeBands?.length ? new Set(filters.sizeBands.map(String)) : null;
  const groupTypes = filters.groupTypes?.length ? new Set(filters.groupTypes.map(String)) : null;
  const modelIds = filters.modelIds?.length ? new Set(filters.modelIds.map(String)) : null;
  const dateFrom = dateKey(filters.dateFrom);
  const dateTo = dateKey(filters.dateTo);

  return (points || []).filter((p) => {
    if (modelIds && !modelIds.has(String(p.modelId))) return false;
    if (sizeBands && !sizeBands.has(String(p.sizeBand ?? 'unknown'))) return false;
    const gt = p.groupType == null || p.groupType === '' ? 'unknown' : String(p.groupType);
    if (groupTypes && !groupTypes.has(gt)) return false;
    if (dateFrom && p.sailDate < dateFrom) return false;
    if (dateTo && p.sailDate > dateTo) return false;
    return true;
  });
}

/**
 * IQR outlier mask on |gap| (or signed abs) within the provided point set.
 * Mutates copies — returns new array with `outlier` boolean.
 */
export function markOutliersIqr(points = [], options = {}) {
  const factor = Number.isFinite(Number(options.factor))
    ? Number(options.factor)
    : DEFAULT_OUTLIER_IQR_FACTOR;
  const useSigned = Boolean(options.useSigned);
  const values = (points || [])
    .map((p) => (useSigned ? Math.abs(Number(p.gapSigned)) : Number(p.gapAbs)))
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => a - b);

  if (values.length < 4) {
    return (points || []).map((p) => ({ ...p, outlier: false }));
  }

  const q1 = quantileSorted(values, 0.25);
  const q3 = quantileSorted(values, 0.75);
  const iqr = q3 - q1;
  const hi = q3 + factor * iqr;

  return (points || []).map((p) => {
    const v = useSigned ? Math.abs(Number(p.gapSigned)) : Number(p.gapAbs);
    return {
      ...p,
      outlier: Number.isFinite(v) && v > hi,
    };
  });
}

function quantileSorted(sorted, q) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const a = sorted[base];
  const b = sorted[Math.min(base + 1, sorted.length - 1)];
  return a + rest * (b - a);
}

/**
 * Cumulative mean of Y values by sail date within one model (sorted ascending).
 * @param {object[]} points single-model points
 * @param {{ yKey?: 'gapAbs'|'gapSigned', excludeOutliers?: boolean }} [options]
 * @returns {{ x: number, y: number, sailDate: string, n: number }[]}
 */
export function cumulativeMeanSeries(points = [], options = {}) {
  const yKey = options.yKey === 'gapSigned' ? 'gapSigned' : 'gapAbs';
  const excludeOutliers = Boolean(options.excludeOutliers);
  const sorted = [...(points || [])]
    .filter((p) => {
      if (excludeOutliers && p.outlier) return false;
      return Number.isFinite(p.sailTime) && Number.isFinite(Number(p[yKey]));
    })
    .sort((a, b) => a.sailTime - b.sailTime || String(a.groupId).localeCompare(String(b.groupId)));

  let sum = 0;
  const out = [];
  sorted.forEach((p, index) => {
    const y = yKey === 'gapSigned' ? Math.abs(Number(p.gapSigned)) : Number(p.gapAbs);
    sum += y;
    const n = index + 1;
    out.push({
      x: p.sailTime,
      y: sum / n,
      sailDate: p.sailDate,
      n,
      modelId: p.modelId,
    });
  });
  return out;
}

/**
 * Build Chart.js-friendly datasets: scatter per model + cumulative line per model.
 */
export function buildAccuracyOverTimeChartModel(points = [], options = {}) {
  const useSigned = Boolean(options.useSigned);
  const excludeOutliers = Boolean(options.excludeOutliers);
  const highlightOutliers = options.highlightOutliers !== false;
  const yKey = useSigned ? 'gapSigned' : 'gapAbs';
  const modelIds = options.modelIds?.length
    ? options.modelIds
    : [...new Set((points || []).map((p) => p.modelId))];

  const scatter = [];
  const cumulative = [];

  for (const modelId of modelIds) {
    const modelPoints = (points || []).filter((p) => p.modelId === modelId);
    const visible = excludeOutliers ? modelPoints.filter((p) => !p.outlier) : modelPoints;

    scatter.push({
      modelId,
      kind: 'scatter',
      data: visible.map((p) => ({
        x: p.sailTime,
        y: useSigned ? Number(p.gapSigned) : Number(p.gapAbs),
        groupId: p.groupId,
        sailDate: p.sailDate,
        outlier: Boolean(p.outlier),
        gapAbs: p.gapAbs,
        gapSigned: p.gapSigned,
        outcomeNamed: p.outcomeNamed,
        requested: p.requested,
        sizeBand: p.sizeBand,
        groupType: p.groupType,
        sourceMr: p.sourceMr,
      })),
    });

    if (highlightOutliers && !excludeOutliers) {
      const outs = modelPoints.filter((p) => p.outlier);
      if (outs.length) {
        scatter.push({
          modelId,
          kind: 'outlier',
          data: outs.map((p) => ({
            x: p.sailTime,
            y: useSigned ? Number(p.gapSigned) : Number(p.gapAbs),
            groupId: p.groupId,
            sailDate: p.sailDate,
            outlier: true,
            gapAbs: p.gapAbs,
            gapSigned: p.gapSigned,
            outcomeNamed: p.outcomeNamed,
            requested: p.requested,
            sizeBand: p.sizeBand,
            groupType: p.groupType,
            sourceMr: p.sourceMr,
          })),
        });
      }
    }

    cumulative.push({
      modelId,
      kind: 'cumulative',
      data: cumulativeMeanSeries(modelPoints, { yKey, excludeOutliers }),
    });
  }

  return { scatter, cumulative, yKey, useSigned, excludeOutliers };
}

/**
 * Snapshot stats for the filtered point set.
 */
export function summarizeAccuracyOverTime(points = []) {
  const byModel = {};
  const groups = new Set();
  let outliers = 0;
  let sr00Outliers = 0;

  for (const p of points || []) {
    if (p.groupId) groups.add(String(p.groupId));
    if (p.outlier) {
      outliers += 1;
      if (p.modelId === SR00_ID) sr00Outliers += 1;
    }
    if (!byModel[p.modelId]) byModel[p.modelId] = { sum: 0, n: 0 };
    if (Number.isFinite(Number(p.gapAbs))) {
      byModel[p.modelId].sum += Number(p.gapAbs);
      byModel[p.modelId].n += 1;
    }
  }

  const meanByModel = {};
  Object.entries(byModel).forEach(([id, agg]) => {
    meanByModel[id] = agg.n ? agg.sum / agg.n : null;
  });

  return {
    nGroups: groups.size,
    nPoints: (points || []).length,
    meanByModel,
    outlierCount: outliers,
    sr00OutlierCount: sr00Outliers,
  };
}

/**
 * SR00 outliers only — for Details improvement list.
 */
export function listSr00Outliers(points = []) {
  return (points || [])
    .filter((p) => p.modelId === SR00_ID && p.outlier)
    .sort((a, b) => Number(b.gapAbs) - Number(a.gapAbs) || String(a.sailDate).localeCompare(String(b.sailDate)));
}

/** Scatter bubble radius from requested guests (log scale, clamped). */
export const POINT_RADIUS_MIN = 3;
export const POINT_RADIUS_MAX = 16;
/** Requested guests that map to ~max radius (log scale). */
export const POINT_RADIUS_REF_REQUESTED = 200;

/**
 * Map requested guests → Chart.js point radius (px) via log scale so mid/large
 * sizes (e.g. 60 vs 200) stay visually distinct.
 * @param {number|null|undefined} requested
 * @param {{ outlier?: boolean, min?: number, max?: number, ref?: number }} [options]
 */
export function pointRadiusForRequested(requested, options = {}) {
  const min = Number.isFinite(Number(options.min)) ? Number(options.min) : POINT_RADIUS_MIN;
  const max = Number.isFinite(Number(options.max)) ? Number(options.max) : POINT_RADIUS_MAX;
  const ref = Number.isFinite(Number(options.ref)) && Number(options.ref) > 1
    ? Number(options.ref)
    : POINT_RADIUS_REF_REQUESTED;
  const n = Number(requested);
  const outlierBump = options.outlier ? 2 : 0;
  if (!Number.isFinite(n) || n <= 0) return min + outlierBump;
  const logN = Math.log(Math.max(1, n));
  const logRef = Math.log(ref);
  const scaled = min + (logN / logRef) * (max - min);
  const clamped = Math.max(min, Math.min(max, scaled));
  return Math.round((clamped + outlierBump) * 10) / 10;
}

/**
 * Human label for a SIZE_BANDS entry / band id (e.g. "1–8", "121+").
 * @param {{ band?: number, min?: number, max?: number }|number|string|null} bandOrId
 * @param {Array<{ band: number, min: number, max: number }>} [bands]
 */
export function formatSizeBandLabel(bandOrId, bands = null) {
  let entry = null;
  if (bandOrId && typeof bandOrId === 'object' && (bandOrId.min != null || bandOrId.max != null)) {
    entry = bandOrId;
  } else if (bands && (bandOrId != null && bandOrId !== '')) {
    entry = bands.find((b) => String(b.band) === String(bandOrId)) || null;
  }
  if (!entry) return bandOrId == null || bandOrId === '' ? '—' : String(bandOrId);
  const min = Number(entry.min);
  const max = Number(entry.max);
  if (!Number.isFinite(min)) return String(entry.band ?? '—');
  if (!Number.isFinite(max) || max === Infinity) {
    return min <= 0 ? '1+' : `${Math.round(min)}+`;
  }
  const lo = min <= 0 ? 1 : Math.round(min);
  return `${lo}–${Math.round(max)}`;
}

export const DEFAULT_OUTLIER_OBSERVATION_DTD = 180;

/**
 * Flag sailed groups that are IQR outliers on SR00 |gap| at observation DTD.
 * Groups without history at that DTD are not flagged.
 *
 * @param {object[]} seriesList
 * @param {{ observationDtd?: number, factor?: number, historicHolds?: object[], peerCap?: number }} [options]
 */
export function flagOutlierGroups(seriesList = [], options = {}) {
  const observationDtd = Number.isFinite(Number(options.observationDtd))
    ? Number(options.observationDtd)
    : DEFAULT_OUTLIER_OBSERVATION_DTD;
  const factor = Number.isFinite(Number(options.factor))
    ? Number(options.factor)
    : DEFAULT_OUTLIER_IQR_FACTOR;

  const raw = buildAccuracyOverTimePoints(seriesList, {
    observationDtd,
    modelIds: [SR00_ID],
    historicHolds: options.historicHolds || [],
    peerCap: options.peerCap,
  });
  const points = markOutliersIqr(raw, { factor, useSigned: false });
  const outlierGroupIds = new Set();
  for (const p of points) {
    if (p.outlier && p.groupId != null && p.groupId !== '') {
      outlierGroupIds.add(String(p.groupId));
    }
  }
  return {
    outlierGroupIds,
    points,
    observationDtd,
    factor,
  };
}

/** @returns {Set<string>} */
export function flagOutlierGroupIds(seriesList = [], options = {}) {
  return flagOutlierGroups(seriesList, options).outlierGroupIds;
}
