/**
 * MR02 Step C — in-year trend monitoring (flags only).
 * MSh: do not auto-bake deviations into individual Group PR%.
 */

export const STEP_C_DEFAULTS = Object.freeze({
  /** Absolute rate-point deviation vs historic expectation to flag. */
  deviationWarn: 0.05,
  deviationAlert: 0.1,
});

/**
 * Compare current-year materialisation vs historic baseline at a slice.
 * @param {object} slice
 * @param {string} slice.dimension account|market|groupType|product|trade|season
 * @param {string} slice.key
 * @param {number} slice.currentRate YTD / current-year observed materialisation 0–1
 * @param {number} slice.historicRate peer/historic expectation 0–1
 * @param {number} [slice.sampleSize]
 * @param {object} [thresholds]
 */
export function assessStepCDeviation(slice = {}, thresholds = {}) {
  const t = { ...STEP_C_DEFAULTS, ...thresholds };
  const current = Number(slice.currentRate);
  const historic = Number(slice.historicRate);
  if (!Number.isFinite(current) || !Number.isFinite(historic)) {
    return {
      flag: false,
      severity: null,
      deviation: null,
      dimension: slice.dimension || null,
      key: slice.key || null,
      message: 'Insufficient rates for Step C comparison',
      applyToPr: false,
    };
  }
  const deviation = current - historic;
  const abs = Math.abs(deviation);
  let severity = null;
  if (abs >= t.deviationAlert) severity = 'alert';
  else if (abs >= t.deviationWarn) severity = 'warn';

  const direction = deviation < 0 ? 'under' : 'over';
  const message = severity
    ? `${slice.dimension || 'Slice'} ${slice.key || ''} is ${direction}-performing historic expectation by ${(abs * 100).toFixed(1)} pts (current ${(current * 100).toFixed(0)}% vs historic ${(historic * 100).toFixed(0)}%)`
    : `${slice.dimension || 'Slice'} ${slice.key || ''} within ${(t.deviationWarn * 100).toFixed(0)} pt band of historic expectation`;

  return {
    flag: Boolean(severity),
    severity,
    deviation,
    dimension: slice.dimension || null,
    key: slice.key || null,
    sampleSize: slice.sampleSize ?? null,
    message: message.trim(),
    applyToPr: false,
  };
}

/**
 * Build monitoring flags for multiple dimensions. Never mutates PR%.
 */
export function buildStepCFlags(slices = [], thresholds = {}) {
  return (slices || [])
    .map((slice) => assessStepCDeviation(slice, thresholds))
    .filter((row) => row.flag);
}
