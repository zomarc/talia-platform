/**
 * MR02 review prioritisation — separate from the rate engine (D006 / MSh).
 * Scores LOW / MEDIUM / HIGH / CRITICAL for controller review queues.
 * Advise only — never writes to Seaware.
 */

export const PRIORITY_LEVELS = Object.freeze(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);

export const PRIORITY_DEFAULT_THRESHOLDS = Object.freeze({
  /** |MR02 − Source| in rate points (0–1). */
  prDiffMedium: 0.1,
  prDiffHigh: 0.2,
  prDiffCritical: 0.35,
  /** Expected guest/cabin impact on unnamed remainder. */
  impactMedium: 10,
  impactHigh: 25,
  impactCritical: 50,
  /** DTD urgency. */
  dtdHigh: 45,
  dtdCritical: 21,
  /** Occupancy proximity to full (0–1). */
  overbookWarn: 0.9,
  overbookCritical: 0.95,
  /** Sample reliability. */
  minReliableSample: 4,
  weakMatchLevel: 6,
});

/**
 * @param {object} input
 * @param {number|null} [input.recommendedRate] MR02 / recommended unnamed PR (0–1)
 * @param {number|null} [input.sourceRate] Seaware PR% (0–1)
 * @param {number} [input.unnamedAllocation] remaining unnamed cabins/guests
 * @param {number} [input.dtd]
 * @param {number|null} [input.occupancy] sailing occupancy 0–1
 * @param {number|null} [input.sampleSize]
 * @param {number|null} [input.matchLevel]
 * @param {number} [input.allocationDelta] recent size change (absolute)
 * @param {boolean} [input.namingBehindPeers]
 * @param {boolean} [input.deadlineSoon]
 * @param {boolean} [input.highConcentration]
 * @param {'increase'|'decrease'|null} [input.adjustmentDirection]
 * @param {boolean} [input.priorUserDecision] existing accept/reject — dampen re-queue
 * @param {object} [thresholds]
 */
export function assessReviewPriority(input = {}, thresholds = {}) {
  const t = { ...PRIORITY_DEFAULT_THRESHOLDS, ...thresholds };
  const reasons = [];
  let score = 0; // 0 LOW … 3 CRITICAL

  const rec = input.recommendedRate == null ? null : Number(input.recommendedRate);
  const src = input.sourceRate == null ? null : Number(input.sourceRate);
  const unnamed = Math.max(0, Number(input.unnamedAllocation) || 0);
  const dtd = Number(input.dtd);
  const occ = input.occupancy == null ? null : Number(input.occupancy);

  let prDiff = null;
  if (rec != null && src != null && Number.isFinite(rec) && Number.isFinite(src)) {
    prDiff = Math.abs(rec - src);
    if (prDiff >= t.prDiffCritical) {
      score = Math.max(score, 3);
      reasons.push(`PR% gap ${(prDiff * 100).toFixed(0)} pts (critical)`);
    } else if (prDiff >= t.prDiffHigh) {
      score = Math.max(score, 2);
      reasons.push(`PR% gap ${(prDiff * 100).toFixed(0)} pts (high)`);
    } else if (prDiff >= t.prDiffMedium) {
      score = Math.max(score, 1);
      reasons.push(`PR% gap ${(prDiff * 100).toFixed(0)} pts`);
    }
  }

  const impact = (prDiff != null && unnamed > 0) ? prDiff * unnamed : 0;
  if (impact >= t.impactCritical) {
    score = Math.max(score, 3);
    reasons.push(`Expected impact ~${Math.round(impact)} units (critical)`);
  } else if (impact >= t.impactHigh) {
    score = Math.max(score, 2);
    reasons.push(`Expected impact ~${Math.round(impact)} units`);
  } else if (impact >= t.impactMedium) {
    score = Math.max(score, 1);
    reasons.push(`Expected impact ~${Math.round(impact)} units`);
  }

  if (Number.isFinite(dtd)) {
    if (dtd <= t.dtdCritical && prDiff != null && prDiff >= t.prDiffMedium) {
      score = Math.max(score, 3);
      reasons.push(`DTD ${dtd} — time-sensitive`);
    } else if (dtd <= t.dtdHigh && prDiff != null && prDiff >= t.prDiffMedium) {
      score = Math.max(score, 2);
      reasons.push(`DTD ${dtd} — elevated urgency`);
    }
  }

  if (occ != null && Number.isFinite(occ)) {
    if (occ >= t.overbookCritical) {
      score = Math.max(score, 3);
      reasons.push(`Occupancy ${(occ * 100).toFixed(0)}% — overbook exposure`);
    } else if (occ >= t.overbookWarn) {
      score = Math.max(score, 2);
      reasons.push(`Occupancy ${(occ * 100).toFixed(0)}% — near full`);
    }
  }

  const allocDelta = Math.abs(Number(input.allocationDelta) || 0);
  if (allocDelta >= 20) {
    score = Math.max(score, 2);
    reasons.push(`Allocation changed by ${Math.round(allocDelta)}`);
  } else if (allocDelta >= 8) {
    score = Math.max(score, 1);
    reasons.push(`Allocation changed by ${Math.round(allocDelta)}`);
  }

  if (input.namingBehindPeers) {
    score = Math.max(score, 1);
    reasons.push('Naming behind historic peers at this DTD');
  }
  if (input.deadlineSoon) {
    score = Math.max(score, 2);
    reasons.push('Contractual naming/payment/release deadline soon');
  }
  if (input.highConcentration) {
    score = Math.max(score, 1);
    reasons.push('High group/account concentration on sailing');
  }

  const sample = input.sampleSize == null ? null : Number(input.sampleSize);
  const matchLevel = input.matchLevel == null ? null : Number(input.matchLevel);
  if (sample != null && sample < t.minReliableSample) {
    reasons.push(`Low sample reliability (n=${sample})`);
  } else if (matchLevel != null && matchLevel >= t.weakMatchLevel) {
    reasons.push(`Broad match only (L${matchLevel})`);
  }

  if (input.adjustmentDirection === 'increase' && occ != null && occ >= t.overbookWarn) {
    score = Math.max(score, 2);
    reasons.push('Increasing PR% on near-full sailing');
  }

  // Prior decisions dampen re-queue (monitoring only unless material change)
  if (input.priorUserDecision && score <= 1) {
    reasons.push('Prior user decision on file — monitoring only');
    score = 0;
  }

  const level = PRIORITY_LEVELS[Math.min(3, Math.max(0, score))];
  return {
    level,
    score,
    prDiff,
    expectedImpact: impact,
    reasons: reasons.length ? reasons : ['Within monitoring thresholds'],
    adviseOnly: true,
  };
}

/**
 * Rank a list of group assessments for a review queue.
 */
export function rankReviewQueue(items = [], thresholds = {}) {
  const scored = (items || []).map((item) => ({
    ...item,
    priority: assessReviewPriority(item, thresholds),
  }));
  const order = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
  scored.sort((a, b) => {
    const d = (order[a.priority.level] ?? 9) - (order[b.priority.level] ?? 9);
    if (d !== 0) return d;
    return (b.priority.expectedImpact || 0) - (a.priority.expectedImpact || 0);
  });
  return scored;
}
