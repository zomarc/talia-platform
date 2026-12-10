/**
 * MR02 backtest harness — sweep min-sample / recency and compare path error vs peers.
 */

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
import { mergeMr03Params } from './mr03Params.js';
import { mergeMr04Params } from './mr04Params.js';
import { excludeOutlierRows } from './mrOutliers.js';

/**
 * Score one as-of hold with peer resolution (MR02 / MR03 / MR04).
 * @param {object} hold
 * @param {object[]} historicHolds
 * @param {object} [params]
 * @param {string} [modelId=MR02]
 */
export function scoreHoldWithPeers(hold, historicHolds, params = {}, modelId = MR02_ID) {
  const id = String(modelId || MR02_ID).trim().toUpperCase();
  const outlierIds = hold.outlierGroupIds || params.outlierGroupIds || null;
  const exclude = id === MR04_ID && params.excludeOutliers !== false;
  const peerUniverse = exclude && outlierIds
    ? excludeOutlierRows(historicHolds || [], outlierIds)
    : (historicHolds || []);
  const droppedPeerCount = exclude && outlierIds
    ? Math.max(0, (historicHolds || []).length - peerUniverse.length)
    : 0;
  const resolved = peerPriorForHold(hold, peerUniverse, params);
  return scoreWithModel(id, {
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
    outlierGroupIds: outlierIds,
    // Already cleaned upstream — avoid double-clear of peerPrior in MR04.
    droppedPeerCount,
  }, {
    ...params,
    ...(exclude ? { excludeOutliers: false } : {}),
    ...(exclude ? { _outliersPreFiltered: true, _droppedPeerCount: droppedPeerCount } : {}),
  });
}

const paramsForModel = (modelId, options = {}) => {
  const id = String(modelId || '').trim().toUpperCase();
  if (id === MR04_ID) {
    return mergeMr04Params({
      ...(options.mr01Params || {}),
      ...(options.mr02Params || {}),
      ...(options.mr03Params || {}),
      ...(options.mr04Params || {}),
      ...(options.excludeOutliers === false ? { excludeOutliers: false } : {}),
      ...(options.excludeOutliers === true ? { excludeOutliers: true } : {}),
    });
  }
  if (id === MR03_ID) {
    return mergeMr03Params({
      ...(options.mr01Params || {}),
      ...(options.mr02Params || {}),
      ...(options.mr03Params || {}),
    });
  }
  if (id === MR02_ID) return mergeMr02Params(options.mr02Params || {});
  return options.mr01Params || {};
};

/**
 * Build DTD accuracy points for a group path under a model.
 * @param {object[]} holds chronological or DTD-tagged holds with outcomeNamed
 * @param {string} modelId
 * @param {object} [params]
 * @param {object[]} [historicHolds] for peer models
 */
export function buildModelPathPoints(holds, modelId, params = {}, historicHolds = []) {
  return (holds || []).map((hold) => {
    let scored;
    if (modelNeedsPeerPrior(modelId)) {
      scored = scoreHoldWithPeers(hold, historicHolds, params, modelId);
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
 * Compare models on one group window.
 */
export function compareModelsOnHolds(holds, historicHolds = [], options = {}) {
  const ids = options.modelIds || [MR00_ID, MR01_ID, MR02_ID, MR03_ID, MR04_ID, SR00_ID, SR01_ID];
  return ids.map((modelId) => {
    const points = buildModelPathPoints(
      holds,
      modelId,
      paramsForModel(modelId, options),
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
  const ids = options.modelIds || [MR00_ID, MR01_ID, MR02_ID, MR03_ID, MR04_ID, SR00_ID, SR01_ID];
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
        paramsForModel(modelId, options),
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
