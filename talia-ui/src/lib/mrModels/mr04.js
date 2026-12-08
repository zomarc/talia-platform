/**
 * MR04 — outlier-robust peer prior + MR01 in-season (far-horizon).
 *
 * Same maths as MR03, but peer pool is cleaned of IQR outliers (SR00 |gap|
 * at DTD 180) when excludeOutliers is on (default).
 */

import {
  explainTaliaMaterialisation,
  isCancelledStatus,
  normalizeMr,
  resolveAsOfNamed,
} from '../../components/focus-panels/GroupsExplorer/groupsMaterialisation.js';
import { mergeMr04Params } from './mr04Params.js';
import { resolvePriorFromContext } from './mr02ResolvePrior.js';
import { cleanPeerContextForOutliers } from './mrOutliers.js';

export const MR04_ID = 'MR04';

export const mr04Model = {
  id: MR04_ID,
  label: 'MR04 · Robust peers',
  description:
    'MR03 peer + in-season steps with IQR-outlier historic peers excluded (DTD ≥180 clean pool). Toggleable.',
  version: 1,
  paramsSchema: 'MR04',
  scoreHold(ctx = {}, params = {}) {
    const p = mergeMr04Params(params);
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
        modelId: MR04_ID,
        rate: 0,
        priorRate: null,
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

    const preFiltered = Boolean(params._outliersPreFiltered);
    const cleaned = preFiltered
      ? {
        ctx,
        droppedPeerCount: Number(params._droppedPeerCount || ctx.droppedPeerCount || 0),
        excludeApplied: true,
      }
      : cleanPeerContextForOutliers(ctx, {
        excludeOutliers: p.excludeOutliers !== false,
        outlierGroupIds: ctx.outlierGroupIds || params.outlierGroupIds || null,
      });
    const scoreCtx = cleaned.ctx;
    // When callers pre-filter peers (backtest / accuracy), keep excludeOutliers semantics for explain.
    const excludeOn = preFiltered || p.excludeOutliers !== false;

    const peerSteps = [];
    const peerReasons = [];
    if (cleaned.excludeApplied && excludeOn) {
      peerReasons.push(
        cleaned.droppedPeerCount > 0
          ? `Excluded ${cleaned.droppedPeerCount} outlier peer(s) from pool (IQR @ DTD ${p.outlierObservationDtd})`
          : 'Outlier exclusion on — no flagged peers in supplied pool'
      );
      peerSteps.push({
        id: 'peer-outliers-excluded',
        title: 'Outlier peers excluded',
        rate: null,
        applied: true,
        sentence: cleaned.droppedPeerCount > 0
          ? `Dropped ${cleaned.droppedPeerCount} IQR-outlier historic group(s) before peer ladder (far-horizon clean pool).`
          : 'Exclude-outliers on; pool had no flagged outlier groups.',
        droppedPeerCount: cleaned.droppedPeerCount,
      });
    }

    const peer = resolvePriorFromContext(scoreCtx, p);
    const peerUsable = peer
      && peer.rate != null
      && Number.isFinite(peer.rate)
      && !peer.insufficient;
    const priorRate = peerUsable
      ? Math.min(1, Math.max(0, Number(peer.rate)))
      : (Number.isFinite(Number(p.prior)) ? Number(p.prior) : 0.5);

    if (peerUsable) {
      peerReasons.push(
        ...(peer.reasons || []),
        `MR04 prior from cleaned peers ${(priorRate * 100).toFixed(1)}%`
          + (peer.matchLevel != null ? ` (L${peer.matchLevel}` : '')
          + (peer.sampleSize != null ? `, n=${peer.sampleSize}` : '')
          + (peer.matchLevel != null ? ')' : '')
      );
      peerSteps.push({
        id: 'peer-prior',
        title: peer.matchLabel || 'Robust peer prior → MR01',
        rate: priorRate,
        applied: true,
        sentence: `MR04 starts from outlier-cleaned Prior PR% ${(priorRate * 100).toFixed(1)}%`
          + ` (L${peer.matchLevel ?? '—'}, n=${peer.sampleSize ?? 0}), then applies MR01 in-season steps.`,
        matchLevel: peer.matchLevel,
        sampleSize: peer.sampleSize,
        peerIds: peer.peerIds,
      });
    } else {
      peerReasons.push(
        ...(peer?.reasons || ['No peer pool supplied']),
        `MR04 provisional prior ${(priorRate * 100).toFixed(0)}% (peer match unavailable — MR01 default)`
      );
      peerSteps.push({
        id: 'peer-prior-fallback',
        title: 'Provisional prior → MR01',
        rate: priorRate,
        applied: true,
        sentence: `No usable peer match after outlier filter — MR04 falls back to prior ${(priorRate * 100).toFixed(0)}% then MR01 steps.`,
        matchLevel: null,
        sampleSize: 0,
      });
    }

    const explained = explainTaliaMaterialisation({
      requestedPax: requested,
      reservedPax: named,
      sourceMr: scoreCtx.probability ?? scoreCtx.sourceMr,
      hasNamedBooked: named > 0,
      offerHeavy: (status === 'QT' || status === 'OF') && named === 0,
      distressedSailing: Boolean(scoreCtx.distressedSailing),
      prior: priorRate,
      priorWeight: p.priorWeight,
      namedWeight: p.namedWeight,
      offerCut: p.offerCut,
      namedLift: p.namedLift,
      useSourceNudge: p.useSourceNudge !== false,
      sourceNudgeStrength: p.sourceNudgeStrength,
      sourceNudgeMinGap: p.sourceNudgeMinGap,
      distressCut: p.distressCut,
      largeGroupPax: p.largeGroupPax,
    });

    const rate = explained.talia_mr;
    const expected = Math.round(requested * (rate || 0));
    return {
      modelId: MR04_ID,
      rate,
      priorRate,
      talia_mr: rate,
      source_mr: explained.source_mr,
      expectedGuests: expected,
      taliaExpectedGuests: expected,
      sourceExpectedGuests: sourceMr == null ? 0 : Math.round(requested * sourceMr),
      namedGuests: named,
      reasons: [...peerReasons, ...(explained.reasons || [])],
      steps: [...peerSteps, ...(explained.steps || [])],
      cancelled: false,
      params: p,
      outliersExcluded: cleaned.excludeApplied && excludeOn,
      droppedPeerCount: cleaned.droppedPeerCount || 0,
      peer: peerUsable
        ? {
          matchLevel: peer.matchLevel,
          matchLabel: peer.matchLabel,
          sampleSize: peer.sampleSize,
          peerIds: peer.peerIds,
          weightsExplain: peer.weightsExplain,
          grain: peer.grain || p.grain,
          insufficient: false,
          priorRate,
          outliersExcluded: cleaned.excludeApplied && excludeOn,
          droppedPeerCount: cleaned.droppedPeerCount || 0,
        }
        : {
          priorRate,
          insufficient: true,
          matchLevel: null,
          sampleSize: 0,
          outliersExcluded: cleaned.excludeApplied && excludeOn,
          droppedPeerCount: cleaned.droppedPeerCount || 0,
        },
    };
  },
};

export default mr04Model;
