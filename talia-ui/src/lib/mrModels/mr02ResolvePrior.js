/**
 * Shared peer-prior resolution for MR02 / MR03.
 * Prefers precomputed ctx/params.peerPrior; else ladder on peerPool.
 */

import { resolvePeerPrior } from './mr02PeerLadder.js';

/**
 * @param {object} [ctx]
 * @param {object} [params] merged MR02-style peer params
 * @returns {object|null} peer prior result or null when unavailable
 */
export function resolvePriorFromContext(ctx = {}, params = {}) {
  if (ctx.peerPrior != null && Number.isFinite(Number(ctx.peerPrior))) {
    return {
      rate: Math.min(1, Math.max(0, Number(ctx.peerPrior))),
      matchLevel: ctx.peerMatchLevel ?? params.peerMatchLevel ?? null,
      matchLabel: ctx.peerMatchLabel ?? params.peerMatchLabel ?? 'Precomputed peer prior',
      sampleSize: ctx.peerSampleSize ?? params.peerSampleSize ?? null,
      peerIds: ctx.peerIds || params.peerIds || [],
      weightsExplain: ctx.weightsExplain || params.weightsExplain || [],
      reasons: ctx.peerReasons || ['Using precomputed peer prior'],
      insufficient: false,
      grain: params.grain || 'guest',
    };
  }
  if (params.peerPrior != null && Number.isFinite(Number(params.peerPrior))) {
    return {
      rate: Math.min(1, Math.max(0, Number(params.peerPrior))),
      matchLevel: params.peerMatchLevel ?? null,
      matchLabel: params.peerMatchLabel ?? 'Precomputed peer prior',
      sampleSize: params.peerSampleSize ?? null,
      peerIds: params.peerIds || [],
      weightsExplain: params.weightsExplain || [],
      reasons: params.peerReasons || ['Using precomputed peer prior'],
      insufficient: false,
      grain: params.grain || 'guest',
    };
  }
  const pool = ctx.peerPool || params.peerPool || null;
  if (Array.isArray(pool) && pool.length) {
    return resolvePeerPrior({
      groupId: ctx.groupId ?? ctx.group_id,
      accountId: ctx.accountId ?? ctx.agency_id ?? ctx.agencyId,
      market: ctx.market,
      bookingType: ctx.bookingType,
      groupType: ctx.groupType,
      product: ctx.product,
      sailDate: ctx.sailDate ?? ctx.sail_date_from,
      status: ctx.status,
      dtd: ctx.dtd,
      size: ctx.size ?? ctx.requestedCabins ?? ctx.requested,
      requested: ctx.requested,
      requestedCabins: ctx.requestedCabins,
      requestedGuests: ctx.requested,
      asOfDate: ctx.asOfDate,
    }, pool, params);
  }
  return null;
}

export default resolvePriorFromContext;
