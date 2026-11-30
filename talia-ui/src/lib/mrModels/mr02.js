/**
 * MR02 — peer-match prior (D006 Step A/B baseline, guest-grain proxy).
 *
 * Prior PR%  = peer ladder baseline (Step A; refreshed match set in Step B).
 * Forward MR% = expectation at this observation: named guests are certain, so
 *   expectedGuests = max(named, round(requested × prior)); forwardRate = expected / requested.
 * When named = 0, forward = prior (pure Step A).
 *
 * Pass `ctx.peerPrior` / `params.peerPrior` when precomputed, or
 * `ctx.peerPool` / `params.peerPool` for on-the-fly ladder resolution.
 */

import {
  isCancelledStatus,
  normalizeMr,
  resolveAsOfNamed,
} from '../../components/focus-panels/GroupsExplorer/groupsMaterialisation.js';
import { mergeMr02Params } from './mr02Params.js';
import { resolvePeerPrior } from './mr02PeerLadder.js';

export const MR02_ID = 'MR02';

function resolvePriorFromContext(ctx = {}, params = {}) {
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

export const mr02Model = {
  id: MR02_ID,
  label: 'MR02 · Peer prior',
  description:
    'D006 peer-match prior (guest proxy): historical fallback ladder sets the baseline rate for new and selling groups.',
  version: 1,
  paramsSchema: 'MR02',
  scoreHold(ctx = {}, params = {}) {
    const p = mergeMr02Params(params);
    const status = String(ctx.status || '').trim().toUpperCase();
    const requested = Math.round(Number(ctx.requested) || 0);
    const named = resolveAsOfNamed({
      status,
      requested,
      named: ctx.named,
    });
    const sourceMr = normalizeMr(ctx.probability ?? ctx.sourceMr);

    if (isCancelledStatus(status)) {
      return {
        modelId: MR02_ID,
        rate: 0,
        talia_mr: 0,
        source_mr: sourceMr,
        expectedGuests: 0,
        taliaExpectedGuests: 0,
        sourceExpectedGuests: 0,
        namedGuests: named,
        reasons: ['Cancelled — forward expected guests are 0'],
        steps: [],
        cancelled: true,
        params: p,
        peer: null,
      };
    }

    const peer = resolvePriorFromContext(ctx, p);
    let priorRate;
    const reasons = [];
    const steps = [];

    if (peer && peer.rate != null && Number.isFinite(peer.rate)) {
      priorRate = peer.rate;
      reasons.push(
        ...(peer.reasons || []),
        `Prior PR% ${(priorRate * 100).toFixed(1)}%`
          + (peer.matchLevel != null ? ` (L${peer.matchLevel}` : '')
          + (peer.sampleSize != null ? `, n=${peer.sampleSize}` : '')
          + (peer.matchLevel != null ? ')' : '')
      );
      steps.push({
        id: 'peer-prior',
        title: peer.matchLabel || 'Prior PR%',
        rate: priorRate,
        applied: true,
        sentence: named > 0
          ? `Step B — match set refreshed; Prior PR% ${(priorRate * 100).toFixed(1)}% from L${peer.matchLevel ?? '—'} (n=${peer.sampleSize ?? 0}, ${p.grain} grain). Forward MR% floors on named progress.`
          : `Step A — new/empty group Prior PR% ${(priorRate * 100).toFixed(1)}% from L${peer.matchLevel ?? '—'} (n=${peer.sampleSize ?? 0}, ${p.grain} grain).`,
        matchLevel: peer.matchLevel,
        sampleSize: peer.sampleSize,
        peerIds: peer.peerIds,
      });
    } else {
      priorRate = p.fallbackPrior;
      reasons.push(
        ...(peer?.reasons || ['No peer pool supplied']),
        `Provisional Prior PR% ${(priorRate * 100).toFixed(0)}% (peer match unavailable)`
      );
      steps.push({
        id: 'peer-prior-fallback',
        title: 'Provisional Prior PR%',
        rate: priorRate,
        applied: true,
        sentence: `No usable peer match — provisional Prior PR% ${(priorRate * 100).toFixed(0)}%. Supply peerPool or peerPrior for Step A/B.`,
        matchLevel: null,
        sampleSize: 0,
      });
    }

    // Forward MR%: Step A (no named) keeps rate = prior; Step B floors on named certainty
    let expected;
    let forwardRate;
    if (named <= 0) {
      forwardRate = priorRate || 0;
      expected = Math.round(requested * forwardRate);
    } else {
      const priorExpected = Math.round(requested * (priorRate || 0));
      expected = requested > 0
        ? Math.min(requested, Math.max(named, priorExpected))
        : 0;
      forwardRate = requested > 0
        ? Math.min(1, Math.max(0, expected / requested))
        : (priorRate || 0);
    }

    if (named > 0 && forwardRate > (priorRate || 0) + 1e-9) {
      reasons.push(
        `Forward MR% ${(forwardRate * 100).toFixed(1)}% — named ${named} floors expectation above Prior PR% ${(priorRate * 100).toFixed(1)}%`
      );
      steps.push({
        id: 'forward-named-floor',
        title: 'Forward MR% (named floor)',
        rate: forwardRate,
        applied: true,
        sentence: `Named ${named} of ${requested} are certain → expected ${expected}, Forward MR% ${(forwardRate * 100).toFixed(1)}%.`,
      });
    }

    return {
      modelId: MR02_ID,
      rate: forwardRate,
      priorRate,
      talia_mr: forwardRate,
      source_mr: sourceMr,
      expectedGuests: expected,
      taliaExpectedGuests: expected,
      sourceExpectedGuests: sourceMr == null ? 0 : Math.round(requested * sourceMr),
      namedGuests: named,
      reasons,
      steps,
      cancelled: false,
      params: p,
      peer: peer
        ? {
          matchLevel: peer.matchLevel,
          matchLabel: peer.matchLabel,
          sampleSize: peer.sampleSize,
          peerIds: peer.peerIds,
          weightsExplain: peer.weightsExplain,
          grain: peer.grain || p.grain,
          insufficient: Boolean(peer.insufficient),
          priorRate,
        }
        : { priorRate, insufficient: true },
    };
  },
};
