/**
 * MR02 backtest harness — sweep min-sample / recency and compare path error vs peers.
 */

import { scoreWithModel, MR00_ID, MR01_ID, MR02_ID, SR00_ID } from './registry.js';
import {
  ACCURACY_LENS,
  aggregateAccuracyBySegment,
  buildGroupModelAccuracyRows,
  deriveAccuracySegmentAttrs,
  earliestAccurateDtd,
  farPathError,
  pathError,
  summarizeModelAccuracy,
} from './accuracy.js';
import { peerPriorForHold } from './mr02PeerPool.js';
import { mergeMr02Params } from './mr02Params.js';

/**
 * Score one as-of hold under MR02 with peer resolution from historic holds.
 */
export function scoreHoldWithPeers(hold, historicHolds, params = {}) {
  const resolved = peerPriorForHold(hold, historicHolds, params);
  return scoreWithModel(MR02_ID, {
    status: hold.status,
    requested: hold.requestedGuests ?? hold.requested,
    named: hold.namedGuests ?? hold.named,
    probability: hold.sourceMr ?? hold.probability,
    groupId: hold.groupId,
    agency_id: hold.agencyId ?? hold.agency_id,
    market: hold.market,
    product: hold.product,
    sailDate: hold.sailDate ?? hold.sail_date_from,
    dtd: hold.dtd,
    peerPrior: resolved.rate,
    peerMatchLevel: resolved.matchLevel,
    peerSampleSize: resolved.sampleSize,
    peerMatchLabel: resolved.matchLabel,
    peerReasons: resolved.reasons,
    peerIds: resolved.peerIds,
  }, params);
}

/**
 * Build DTD accuracy points for a group path under a model.
 * @param {object[]} holds chronological or DTD-tagged holds with outcomeNamed
 * @param {string} modelId
 * @param {object} [params]
 * @param {object[]} [historicHolds] for MR02
 */
export function buildModelPathPoints(holds, modelId, params = {}, historicHolds = []) {
  return (holds || []).map((hold) => {
    let scored;
    if (modelId === MR02_ID) {
      scored = scoreHoldWithPeers(hold, historicHolds, params);
    } else {
      scored = scoreWithModel(modelId, {
        status: hold.status,
        requested: hold.requestedGuests ?? hold.requested,
        named: hold.namedGuests ?? hold.named,
        probability: hold.sourceMr ?? hold.probability,
      }, params);
    }
    const outcomeNamed = Math.round(Number(hold.outcomeNamed ?? hold.finalNamedGuests) || 0);
    return {
      dtd: Number(hold.dtd),
      expected: scored.expectedGuests,
      outcomeNamed,
      rate: scored.rate,
      matchLevel: scored.peer?.matchLevel ?? null,
      sampleSize: scored.peer?.sampleSize ?? null,
    };
  }).filter((row) => Number.isFinite(row.dtd));
}

/**
 * Compare MR00 / MR01 / MR02 / SR00 on one group window.
 */
export function compareModelsOnHolds(holds, historicHolds = [], options = {}) {
  const mr02Params = mergeMr02Params(options.mr02Params || {});
  const ids = options.modelIds || [MR00_ID, MR01_ID, MR02_ID, SR00_ID];
  return ids.map((modelId) => {
    const points = buildModelPathPoints(
      holds,
      modelId,
      modelId === MR02_ID ? mr02Params : (options.mr01Params || {}),
      historicHolds
    );
    return {
      ...summarizeModelAccuracy(modelId, points),
      points,
    };
  });
}

/**
 * Sweep MR02 minSample values and return path-error summary.
 * @param {object[]} holds target group DTD holds
 * @param {object[]} historicHolds peer universe
 * @param {number[]} [minSamples]
 */
export function sweepMr02MinSample(holds, historicHolds, minSamples = [3, 4, 5]) {
  return (minSamples || []).map((minSample) => {
    const params = mergeMr02Params({ minSample });
    const points = buildModelPathPoints(holds, MR02_ID, params, historicHolds);
    return {
      minSample,
      pathError: pathError(points),
      farPathError120: farPathError(points, 120),
      farPathError180: farPathError(points, 180),
      earliestAccurateDtd: earliestAccurateDtd(points),
      points,
    };
  });
}

/**
 * Sweep recency weight triples.
 */
export function sweepMr02Recency(holds, historicHolds, weightSets = [
  [0.2, 0.3, 0.5],
  [1 / 3, 1 / 3, 1 / 3],
  [0.1, 0.2, 0.7],
]) {
  return (weightSets || []).map((recencyWeights) => {
    const params = mergeMr02Params({ recencyWeights });
    const points = buildModelPathPoints(holds, MR02_ID, params, historicHolds);
    return {
      recencyWeights: [...recencyWeights],
      pathError: pathError(points),
      farPathError120: farPathError(points, 120),
      farPathError180: farPathError(points, 180),
      earliestAccurateDtd: earliestAccurateDtd(points),
    };
  });
}

/**
 * Batch-compare models across many sailed groups (portfolio backtest).
 * Each entry supplies that group's DTD holds; historicHolds is the shared peer universe.
 *
 * @param {Array<{ groupId: string, holds: object[], segmentAttrs?: object }>} groups
 * @param {object[]} [historicHolds]
 * @param {{ modelIds?: string[], mr01Params?: object, mr02Params?: object, segmentKey?: string, lens?: string }} [options]
 */
export function compareModelsOnGroups(groups = [], historicHolds = [], options = {}) {
  const mr02Params = mergeMr02Params(options.mr02Params || {});
  const ids = options.modelIds || [MR00_ID, MR01_ID, MR02_ID, SR00_ID];
  const lens = options.lens || ACCURACY_LENS.FAR_120;
  const segmentKey = options.segmentKey || 'sizeBand';

  const groupInputs = (groups || []).map((group) => {
    const holds = group.holds || [];
    const metaHold = holds[0] || {};
    const models = {};
    ids.forEach((modelId) => {
      models[modelId] = buildModelPathPoints(
        holds,
        modelId,
        modelId === MR02_ID ? mr02Params : (options.mr01Params || {}),
        historicHolds
      );
    });
    return {
      groupId: group.groupId,
      segmentAttrs: group.segmentAttrs || deriveAccuracySegmentAttrs({
        requestedGuests: metaHold.requestedGuests ?? metaHold.requested,
        sailDateFrom: metaHold.sailDate ?? metaHold.sail_date_from ?? metaHold.sailDateFrom,
        shipCode: metaHold.shipCode ?? metaHold.ship_code,
        status: metaHold.status,
        product: metaHold.product,
        market: metaHold.market,
        groupType: metaHold.groupType ?? metaHold.group_type,
      }),
      models,
    };
  });

  const rows = buildGroupModelAccuracyRows(groupInputs);
  return {
    rows,
    segments: aggregateAccuracyBySegment(rows, { segmentKey, lens }),
    lens,
    segmentKey,
    modelIds: ids,
  };
}
