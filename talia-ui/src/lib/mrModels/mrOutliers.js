/**
 * Shared MR outlier helpers — peer-pool cleaning + point filters (D025 / MR04).
 *
 * IQR group flagging lives in accuracyOverTime.js (`flagOutlierGroups`) to avoid
 * a registry ↔ accuracyOverTime import cycle via MR04.
 */

/**
 * Drop peer-pool / series rows whose groupId is in the outlier set.
 * @param {object[]} rows
 * @param {Set<string>|string[]|null} outlierGroupIds
 * @param {{ idKeys?: string[] }} [options]
 */
export function excludeOutlierRows(rows = [], outlierGroupIds = null, options = {}) {
  if (!outlierGroupIds) return Array.isArray(rows) ? [...rows] : [];
  const set = outlierGroupIds instanceof Set
    ? outlierGroupIds
    : new Set((outlierGroupIds || []).map(String));
  if (!set.size) return Array.isArray(rows) ? [...rows] : [];
  const keys = options.idKeys?.length
    ? options.idKeys
    : ['groupId', 'group_id', 'id'];
  return (rows || []).filter((row) => {
    if (!row || typeof row !== 'object') return true;
    for (const key of keys) {
      if (row[key] != null && set.has(String(row[key]))) return false;
    }
    return true;
  });
}

/**
 * Filter accuracy / lead-time points by outlier group ids when exclude is on.
 * @param {object[]} points
 * @param {{ excludeOutliers?: boolean, outlierGroupIds?: Set<string>|string[] }} [options]
 */
export function filterPointsExcludingOutlierGroups(points = [], options = {}) {
  if (options.excludeOutliers === false) return points || [];
  const ids = options.outlierGroupIds;
  if (!ids) return points || [];
  const set = ids instanceof Set ? ids : new Set((ids || []).map(String));
  if (!set.size) return points || [];
  return (points || []).filter((p) => !set.has(String(p.groupId)));
}

/**
 * Build a cleaned ctx for peer scoring: strip outlier peers from peerPool;
 * clear precomputed peerPrior when pool will be re-resolved.
 *
 * @param {object} ctx
 * @param {{ excludeOutliers?: boolean, outlierGroupIds?: Set<string>|string[] }} [options]
 * @returns {{ ctx: object, droppedPeerCount: number, excludeApplied: boolean }}
 */
export function cleanPeerContextForOutliers(ctx = {}, options = {}) {
  const exclude = options.excludeOutliers !== false;
  const ids = options.outlierGroupIds || ctx.outlierGroupIds || null;
  if (!exclude || !ids) {
    return { ctx, droppedPeerCount: 0, excludeApplied: false };
  }
  const set = ids instanceof Set ? ids : new Set((ids || []).map(String));
  if (!set.size) {
    return { ctx, droppedPeerCount: 0, excludeApplied: false };
  }

  const pool = ctx.peerPool || null;
  let droppedPeerCount = 0;
  let nextPool = pool;
  if (Array.isArray(pool) && pool.length) {
    const before = pool.length;
    nextPool = excludeOutlierRows(pool, set);
    droppedPeerCount = before - nextPool.length;
  }

  const selfId = ctx.groupId ?? ctx.group_id;
  const selfIsOutlier = selfId != null && set.has(String(selfId));

  const nextCtx = {
    ...ctx,
    peerPool: nextPool,
    outlierGroupIds: set,
  };
  if (Array.isArray(nextPool) && nextPool.length && (droppedPeerCount > 0 || ctx.peerPrior != null)) {
    delete nextCtx.peerPrior;
    delete nextCtx.peerMatchLevel;
    delete nextCtx.peerSampleSize;
    delete nextCtx.peerMatchLabel;
    delete nextCtx.peerReasons;
    delete nextCtx.peerIds;
  }

  return {
    ctx: nextCtx,
    droppedPeerCount,
    excludeApplied: true,
    selfIsOutlier,
  };
}

export default {
  excludeOutlierRows,
  filterPointsExcludingOutlierGroups,
  cleanPeerContextForOutliers,
};
