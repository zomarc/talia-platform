/**
 * MR03 — MR02 peer prior + MR01 in-season steps.
 *
 * Starting prior = peer-ladder rate when available (else MR01 flat 0.5).
 * Then full Talia materialisation steps: named blend, offer cut, named lift,
 * optional source nudge, distress.
 */

import {
  explainTaliaMaterialisation,
  isCancelledStatus,
  normalizeMr,
  resolveAsOfNamed,
} from '../../components/focus-panels/GroupsExplorer/groupsMaterialisation.js';
import { mergeMr03Params } from './mr03Params.js';
import { resolvePriorFromContext } from './mr02ResolvePrior.js';

export const MR03_ID = 'MR03';

export const mr03Model = {
  id: MR03_ID,
  label: 'MR03 · Peer + in-season',
  description:
    'Hybrid: MR02 peer-match prior as the starting estimate, then MR01 named/offer/source in-season steps.',
  version: 1,
  paramsSchema: 'MR03',
  scoreHold(ctx = {}, params = {}) {
    const p = mergeMr03Params(params);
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
        modelId: MR03_ID,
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

    const peer = resolvePriorFromContext(ctx, p);
    const peerUsable = peer
      && peer.rate != null
      && Number.isFinite(peer.rate)
      && !peer.insufficient;
    const priorRate = peerUsable
      ? Math.min(1, Math.max(0, Number(peer.rate)))
      : (Number.isFinite(Number(p.prior)) ? Number(p.prior) : 0.5);

    const peerSteps = [];
    const peerReasons = [];
    if (peerUsable) {
      peerReasons.push(
        ...(peer.reasons || []),
        `MR03 prior from peers ${(priorRate * 100).toFixed(1)}%`
          + (peer.matchLevel != null ? ` (L${peer.matchLevel}` : '')
          + (peer.sampleSize != null ? `, n=${peer.sampleSize}` : '')
          + (peer.matchLevel != null ? ')' : '')
      );
      peerSteps.push({
        id: 'peer-prior',
        title: peer.matchLabel || 'Peer prior → MR01',
        rate: priorRate,
        applied: true,
        sentence: `MR03 starts from peer Prior PR% ${(priorRate * 100).toFixed(1)}%`
          + ` (L${peer.matchLevel ?? '—'}, n=${peer.sampleSize ?? 0}), then applies MR01 in-season steps.`,
        matchLevel: peer.matchLevel,
        sampleSize: peer.sampleSize,
        peerIds: peer.peerIds,
      });
    } else {
      peerReasons.push(
        ...(peer?.reasons || ['No peer pool supplied']),
        `MR03 provisional prior ${(priorRate * 100).toFixed(0)}% (peer match unavailable — MR01 default)`
      );
      peerSteps.push({
        id: 'peer-prior-fallback',
        title: 'Provisional prior → MR01',
        rate: priorRate,
        applied: true,
        sentence: `No usable peer match — MR03 falls back to prior ${(priorRate * 100).toFixed(0)}% then MR01 steps.`,
        matchLevel: null,
        sampleSize: 0,
      });
    }

    const explained = explainTaliaMaterialisation({
      requestedPax: requested,
      reservedPax: named,
      sourceMr: ctx.probability ?? ctx.sourceMr,
      hasNamedBooked: named > 0,
      offerHeavy: (status === 'QT' || status === 'OF') && named === 0,
      distressedSailing: Boolean(ctx.distressedSailing),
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
      modelId: MR03_ID,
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
        }
        : {
          priorRate,
          insufficient: true,
          matchLevel: null,
          sampleSize: 0,
        },
    };
  },
};

export default mr03Model;
