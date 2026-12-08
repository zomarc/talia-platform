/**
 * Point-in-time accuracy metrics for MR model paths vs named outcome.
 *
 * Outcome is final named guests — never fed into the model at earlier DTDs.
 * Long-horizon (DTD ≥ 120 / ≥ 180) is the headline lens (D021).
 */

import { sizeBand, OPEN_STATUS_FAMILY } from './mr02PeerLadder.js';

export const DEFAULT_ACCURACY_TOLERANCE = Object.freeze({
  minGuests: 5,
  pctOfOutcome: 0.1,
});

/** Far checkpoints that must be reported when present in the path (D021). */
export const FAR_DTD_CHECKPOINTS = Object.freeze([1095, 720, 540, 360, 270, 180, 150, 120]);

/** Near-departure checkpoints (secondary lens). */
export const NEAR_DTD_CHECKPOINTS = Object.freeze([90, 60, 45, 30, 21, 14, 7, 3, 0]);

export const ACCURACY_DTD_CHECKPOINTS = Object.freeze([
  ...FAR_DTD_CHECKPOINTS,
  ...NEAR_DTD_CHECKPOINTS,
]);

/** Leaderboard / portfolio lenses. */
export const ACCURACY_LENS = Object.freeze({
  FAR_120: 'far120',
  FAR_180: 'far180',
  FULL: 'full',
  NEAR: 'near',
});

/**
 * Absolute guest gap at one checkpoint.
 * @param {number} expected
 * @param {number} outcomeNamed
 */
export function absGapAtDtd(expected, outcomeNamed) {
  const e = Number(expected);
  const o = Number(outcomeNamed);
  if (!Number.isFinite(e) || !Number.isFinite(o)) return null;
  return Math.abs(e - o);
}

/**
 * Signed bias: expected − outcome (positive = over-prediction).
 */
export function signedBiasAtDtd(expected, outcomeNamed) {
  const e = Number(expected);
  const o = Number(outcomeNamed);
  if (!Number.isFinite(e) || !Number.isFinite(o)) return null;
  return e - o;
}

/**
 * Mean absolute gap across checkpoints (lower = better path).
 * @param {Array<{ expected?: number, expectedGuests?: number, outcomeNamed?: number }>} points
 */
export function pathError(points = []) {
  const gaps = (points || [])
    .map((p) => absGapAtDtd(p.expected ?? p.expectedGuests, p.outcomeNamed))
    .filter((g) => g != null);
  if (!gaps.length) return null;
  return gaps.reduce((sum, g) => sum + g, 0) / gaps.length;
}

/**
 * Mean abs gap over checkpoints with DTD ≥ minDtd (long-horizon path error).
 */
export function farPathError(points = [], minDtd = 120) {
  const min = Number(minDtd);
  const floor = Number.isFinite(min) ? min : 120;
  const far = (points || []).filter((p) => Number.isFinite(Number(p.dtd)) && Number(p.dtd) >= floor);
  return pathError(far);
}

/**
 * Mean abs gap over checkpoints with DTD &lt; 120 (near-departure lens).
 */
export function nearPathError(points = []) {
  const near = (points || []).filter((p) => Number.isFinite(Number(p.dtd)) && Number(p.dtd) < 120);
  return pathError(near);
}

/**
 * Largest DTD where abs gap ≤ tolerance (earliest accurate prediction).
 * @param {Array<{ dtd: number, expected?: number, expectedGuests?: number, outcomeNamed?: number }>} points
 * @param {{ minGuests?: number, pctOfOutcome?: number }} [tolerance]
 */
export function earliestAccurateDtd(points = [], tolerance = DEFAULT_ACCURACY_TOLERANCE) {
  const minGuests = Number.isFinite(Number(tolerance.minGuests))
    ? Number(tolerance.minGuests)
    : DEFAULT_ACCURACY_TOLERANCE.minGuests;
  const pct = Number.isFinite(Number(tolerance.pctOfOutcome))
    ? Number(tolerance.pctOfOutcome)
    : DEFAULT_ACCURACY_TOLERANCE.pctOfOutcome;

  let earliest = null;
  for (const p of points || []) {
    const dtd = Number(p.dtd);
    const outcome = Number(p.outcomeNamed);
    const expected = Number(p.expected ?? p.expectedGuests);
    if (!Number.isFinite(dtd) || !Number.isFinite(outcome) || !Number.isFinite(expected)) continue;
    const tol = Math.max(minGuests, Math.abs(outcome) * pct);
    const gap = Math.abs(expected - outcome);
    if (gap > tol) continue;
    if (earliest == null || dtd > earliest) earliest = dtd;
  }
  return earliest;
}

/**
 * Gap at an exact DTD checkpoint (null if that step is absent).
 */
export function gapAtExactDtd(points, dtd) {
  const match = (points || []).find((p) => Number(p.dtd) === Number(dtd));
  if (!match) return null;
  return absGapAtDtd(match.expected ?? match.expectedGuests, match.outcomeNamed);
}

/**
 * Signed bias at an exact DTD checkpoint.
 */
export function signedBiasAtExactDtd(points, dtd) {
  const match = (points || []).find((p) => Number(p.dtd) === Number(dtd));
  if (!match) return null;
  return signedBiasAtDtd(match.expected ?? match.expectedGuests, match.outcomeNamed);
}

/**
 * Count of path points at or beyond minDtd with a measurable gap.
 */
export function farCheckpointCoverage(points = [], minDtd = 120) {
  const floor = Number.isFinite(Number(minDtd)) ? Number(minDtd) : 120;
  return (points || []).filter((p) => {
    if (!Number.isFinite(Number(p.dtd)) || Number(p.dtd) < floor) return false;
    return absGapAtDtd(p.expected ?? p.expectedGuests, p.outcomeNamed) != null;
  }).length;
}

/**
 * Per-model accuracy summary for one group's DTD path.
 * @param {string} modelId
 * @param {Array<{ dtd: number, expected?: number, expectedGuests?: number, outcomeNamed?: number }>} points
 * @param {{ minGuests?: number, pctOfOutcome?: number }} [tolerance]
 */
export function summarizeModelAccuracy(modelId, points = [], tolerance = DEFAULT_ACCURACY_TOLERANCE) {
  const gapAt = {};
  const signedBiasAt = {};
  for (const dtd of ACCURACY_DTD_CHECKPOINTS) {
    gapAt[dtd] = gapAtExactDtd(points, dtd);
    signedBiasAt[dtd] = signedBiasAtExactDtd(points, dtd);
  }

  return {
    modelId,
    pathError: pathError(points),
    farPathError120: farPathError(points, 120),
    farPathError180: farPathError(points, 180),
    nearPathError: nearPathError(points),
    earliestAccurateDtd: earliestAccurateDtd(points, tolerance),
    coverage120: farCheckpointCoverage(points, 120),
    coverage180: farCheckpointCoverage(points, 180),
    gapAt,
    signedBiasAt,
    // Backward-compatible aliases used by Retrospect UI
    gapAt90: gapAt[90],
    gapAt30: gapAt[30],
    gapAt0: gapAt[0],
    gapAt120: gapAt[120],
    gapAt180: gapAt[180],
    gapAt270: gapAt[270],
    signedBiasAt0: signedBiasAt[0],
    signedBiasAt120: signedBiasAt[120],
    signedBiasAt180: signedBiasAt[180],
  };
}

function rankMetricForLens(row, lens) {
  if (lens === ACCURACY_LENS.FAR_180) return row.farPathError180;
  if (lens === ACCURACY_LENS.FULL) return row.pathError;
  if (lens === ACCURACY_LENS.NEAR) return row.nearPathError;
  return row.farPathError120;
}

function compareAccuracyRows(a, b, lens) {
  const ae = rankMetricForLens(a, lens);
  const be = rankMetricForLens(b, lens);
  if (ae == null && be == null) return String(a.modelId).localeCompare(String(b.modelId));
  if (ae == null) return 1;
  if (be == null) return -1;
  if (ae !== be) return ae - be;
  const ad = a.earliestAccurateDtd;
  const bd = b.earliestAccurateDtd;
  if (ad == null && bd == null) return String(a.modelId).localeCompare(String(b.modelId));
  if (ad == null) return 1;
  if (bd == null) return -1;
  return bd - ad;
}

/**
 * Leaderboard rows sorted by the active lens (default: far-path error ≥120).
 * @param {Array<{ modelId: string, points: Array }>} modelSeries
 * @param {{ minGuests?: number, pctOfOutcome?: number }} [tolerance]
 * @param {{ lens?: string }} [options]
 */
export function buildAccuracyLeaderboard(
  modelSeries = [],
  tolerance = DEFAULT_ACCURACY_TOLERANCE,
  options = {}
) {
  const lens = options.lens || ACCURACY_LENS.FAR_120;
  const rows = (modelSeries || []).map((entry) =>
    summarizeModelAccuracy(entry.modelId, entry.points, tolerance)
  );
  return rows.sort((a, b) => compareAccuracyRows(a, b, lens));
}

/**
 * Segment attributes for portfolio rollups (D021 v1).
 * @param {object} meta group / path metadata
 */
export function deriveAccuracySegmentAttrs(meta = {}) {
  const requested = Number(meta.requestedGuests ?? meta.requested ?? meta.size);
  const sailDate = String(meta.sailDateFrom || meta.sail_date_from || meta.sailDate || '').slice(0, 10);
  const sailYear = /^\d{4}/.test(sailDate) ? sailDate.slice(0, 4) : null;
  const today = String(meta.asOfDate || new Date().toISOString()).slice(0, 10);
  const bookSlice = sailDate && sailDate < today.slice(0, 10) ? 'past' : 'current';
  const status = String(meta.status || meta.currentStatus || '').trim().toUpperCase();
  let statusFamily = 'other';
  if (status === 'CX' || status === 'CA') statusFamily = 'cancelled';
  else if (OPEN_STATUS_FAMILY.includes(status)) statusFamily = 'open';
  else if (status) statusFamily = 'closed';

  return {
    sizeBand: sizeBand(requested),
    sailYear,
    bookSlice,
    shipCode: meta.shipCode || meta.ship_code || null,
    product: meta.product || null,
    market: meta.market || null,
    statusFamily,
    groupType: meta.groupType || meta.group_type || null,
  };
}

/**
 * Mean of finite numbers; null if none.
 */
function meanFinite(values) {
  const nums = (values || []).filter((v) => Number.isFinite(v));
  if (!nums.length) return null;
  return nums.reduce((sum, v) => sum + v, 0) / nums.length;
}

/**
 * Build per-group × model accuracy rows for portfolio aggregation.
 * @param {Array<{ groupId: string, segmentAttrs?: object, models: Record<string, Array> }>} groups
 * @param {{ minGuests?: number, pctOfOutcome?: number }} [tolerance]
 */
export function buildGroupModelAccuracyRows(groups = [], tolerance = DEFAULT_ACCURACY_TOLERANCE) {
  const rows = [];
  for (const group of groups || []) {
    const groupId = group.groupId;
    const segmentAttrs = group.segmentAttrs || {};
    const models = group.models || {};
    for (const [modelId, points] of Object.entries(models)) {
      rows.push({
        groupId,
        segmentAttrs,
        ...summarizeModelAccuracy(modelId, points, tolerance),
        points,
      });
    }
  }
  return rows;
}

/**
 * Aggregate group×model accuracy rows by one segment key into a segment leaderboard.
 * @param {Array<object>} groupModelRows from buildGroupModelAccuracyRows
 * @param {{ segmentKey?: string, lens?: string }} [options]
 */
export function aggregateAccuracyBySegment(groupModelRows = [], options = {}) {
  const segmentKey = options.segmentKey || 'sizeBand';
  const lens = options.lens || ACCURACY_LENS.FAR_120;
  const buckets = new Map();

  for (const row of groupModelRows || []) {
    const raw = row.segmentAttrs?.[segmentKey];
    const segmentValue = raw == null || raw === '' ? 'unknown' : String(raw);
    if (!buckets.has(segmentValue)) buckets.set(segmentValue, new Map());
    const byModel = buckets.get(segmentValue);
    if (!byModel.has(row.modelId)) {
      byModel.set(row.modelId, []);
    }
    byModel.get(row.modelId).push(row);
  }

  const segments = [];
  for (const [segmentValue, byModel] of buckets.entries()) {
    const modelStats = [];
    const groupWinners = new Map(); // groupId → best model for lens

    for (const [modelId, rows] of byModel.entries()) {
      const metrics = rows.map((r) => rankMetricForLens(r, lens));
      modelStats.push({
        modelId,
        n: rows.length,
        meanRankMetric: meanFinite(metrics),
        meanPathError: meanFinite(rows.map((r) => r.pathError)),
        meanFarPathError120: meanFinite(rows.map((r) => r.farPathError120)),
        meanFarPathError180: meanFinite(rows.map((r) => r.farPathError180)),
        meanGapAt120: meanFinite(rows.map((r) => r.gapAt120)),
        meanGapAt180: meanFinite(rows.map((r) => r.gapAt180)),
        coverage120: rows.reduce((sum, r) => sum + (Number(r.coverage120) || 0), 0),
        coverage180: rows.reduce((sum, r) => sum + (Number(r.coverage180) || 0), 0),
        groupsWithFar120: rows.filter((r) => r.farPathError120 != null).length,
        groupsWithFar180: rows.filter((r) => r.farPathError180 != null).length,
      });

      for (const r of rows) {
        const metric = rankMetricForLens(r, lens);
        if (metric == null || r.groupId == null) continue;
        const prev = groupWinners.get(r.groupId);
        if (!prev || metric < prev.metric) {
          groupWinners.set(r.groupId, { modelId, metric });
        }
      }
    }

    const winCounts = {};
    for (const { modelId } of groupWinners.values()) {
      winCounts[modelId] = (winCounts[modelId] || 0) + 1;
    }
    const winTotal = groupWinners.size || 1;
    modelStats.forEach((stat) => {
      stat.winRate = (winCounts[stat.modelId] || 0) / winTotal;
      stat.wins = winCounts[stat.modelId] || 0;
    });
    modelStats.sort((a, b) => {
      const ae = a.meanRankMetric;
      const be = b.meanRankMetric;
      if (ae == null && be == null) return String(a.modelId).localeCompare(String(b.modelId));
      if (ae == null) return 1;
      if (be == null) return -1;
      return ae - be;
    });

    segments.push({
      segmentKey,
      segmentValue,
      lens,
      nGroups: new Set(
        [...byModel.values()].flat().map((r) => r.groupId).filter(Boolean)
      ).size,
      models: modelStats,
      winnerModelId: modelStats[0]?.meanRankMetric != null ? modelStats[0].modelId : null,
    });
  }

  return segments.sort((a, b) => String(a.segmentValue).localeCompare(String(b.segmentValue)));
}

/**
 * Flat portfolio leaderboard across all groups (no segment split).
 */
export function buildPortfolioLeaderboard(groupModelRows = [], options = {}) {
  const lens = options.lens || ACCURACY_LENS.FAR_120;
  return aggregateAccuracyBySegment(
    groupModelRows,
    { segmentKey: '_all', lens }
  ).map((seg) => ({
    ...seg,
    segmentValue: 'portfolio',
  }));
}
