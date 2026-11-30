/**
 * MR02 (peer-match prior) tunable parameters — D006 Step A/B baseline.
 * Guest-grain proxy until cabin @ DTD snapshots land.
 */

export const MR02_DEFAULT_PARAMS = Object.freeze({
  /** Provisional min unique historical IDs (spec: validate via backtest). */
  minSample: 4,
  /** Trailing history window in months. */
  historyMonths: 36,
  /** Recency weights across three trailing 12-month buckets (oldest → newest). */
  recencyWeights: Object.freeze([0.2, 0.3, 0.5]),
  /**
   * When no peer pool / prior is supplied, use this provisional prior.
   * Controllers should see the "no peers" reason in explainability.
   */
  fallbackPrior: 0.5,
  /** Guest-grain proxy label for UI / Method. */
  grain: 'guest',
});

export const MR02_PRESETS = Object.freeze({
  default: {
    id: 'default',
    label: 'MR02 default (min 4)',
    params: { ...MR02_DEFAULT_PARAMS },
  },
  min3: {
    id: 'min3',
    label: 'MR02 · min sample 3',
    params: { ...MR02_DEFAULT_PARAMS, minSample: 3 },
  },
  min5: {
    id: 'min5',
    label: 'MR02 · min sample 5',
    params: { ...MR02_DEFAULT_PARAMS, minSample: 5 },
  },
  equalRecency: {
    id: 'equalRecency',
    label: 'MR02 · equal recency',
    params: {
      ...MR02_DEFAULT_PARAMS,
      recencyWeights: Object.freeze([1 / 3, 1 / 3, 1 / 3]),
    },
  },
});

export function mergeMr02Params(overrides = {}) {
  const base = { ...MR02_DEFAULT_PARAMS };
  if (!overrides || typeof overrides !== 'object') return base;
  const next = { ...base, ...overrides };
  if (Array.isArray(overrides.recencyWeights) && overrides.recencyWeights.length === 3) {
    next.recencyWeights = overrides.recencyWeights.map((n) => Number(n) || 0);
  } else {
    next.recencyWeights = [...MR02_DEFAULT_PARAMS.recencyWeights];
  }
  next.minSample = Math.max(1, Math.round(Number(next.minSample) || MR02_DEFAULT_PARAMS.minSample));
  next.historyMonths = Math.max(1, Math.round(Number(next.historyMonths) || 36));
  next.fallbackPrior = Math.min(1, Math.max(0, Number(next.fallbackPrior)));
  if (!Number.isFinite(next.fallbackPrior)) next.fallbackPrior = 0.5;
  next.grain = String(next.grain || 'guest');
  return next;
}
