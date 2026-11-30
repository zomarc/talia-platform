/**
 * Shared MR days-before-departure horizon.
 *
 * Path history is uncapped; charts/steppers/presets use this ladder so every
 * MR report can look out to ~3 years. Steps align with DTD_BANDS edges plus
 * fine near-departure checkpoints.
 */

/** ~3 calendar years. */
export const DTD_HORIZON_DAYS = 1095;

/**
 * Descending checkpoint ladder for Retrospect, Peer Match, and peer-prior.
 * Far steps only appear when the loaded series has history that far out.
 */
export const DEFAULT_DTD_STEPS = Object.freeze([
  1095, 720, 540, 360, 270, 180, 150, 120, 90, 60, 45, 30, 21, 14, 7, 3, 0,
]);

/** Clamp a DTD into [0, DTD_HORIZON_DAYS]. Non-finite → null. */
export function clampDtd(value, horizon = DTD_HORIZON_DAYS) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  const max = Number.isFinite(Number(horizon)) ? Math.max(0, Number(horizon)) : DTD_HORIZON_DAYS;
  return Math.min(max, Math.max(0, Math.round(n)));
}

/** Keep finite DTDs within the shared horizon (inclusive). */
export function filterDtdsWithinHorizon(list, horizon = DTD_HORIZON_DAYS) {
  const max = Number.isFinite(Number(horizon)) ? Math.max(0, Number(horizon)) : DTD_HORIZON_DAYS;
  return (Array.isArray(list) ? list : [])
    .map((n) => Number(n))
    .filter((n) => Number.isFinite(n) && n >= 0 && n <= max);
}
