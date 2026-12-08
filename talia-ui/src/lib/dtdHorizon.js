/**
 * Shared MR days-before-departure horizon.
 *
 * Path history is uncapped; charts/steppers/presets use this ladder so every
 * MR report can look out to ~3 years. Steps align with DTD_BANDS edges plus
 * fine near-departure checkpoints.
 *
 * Chart axes: when the plotted DTD range is more than 90 days, show weeks
 * before departure instead of days (framework-wide).
 *
 * Direction (visual): departure / “today” on the **left**, far lead time on the
 * **right** — matches Retrospect category steps (descending DTDs + reverse) and
 * linear DTD charts with `DTD_LINEAR_AXIS_REVERSE = false`.
 */

/** ~3 calendar years. */
export const DTD_HORIZON_DAYS = 1095;

/** Axis switches from days → weeks when (max − min) DTD exceeds this. */
export const DTD_WEEK_AXIS_THRESHOLD = 90;

/**
 * Chart.js `scales.x.reverse` for **linear** DTD (days-before-departure) axes.
 * `false` → 0 (departure) on the left. Category Retrospect axes keep
 * `reverse: true` because their labels are sorted descending DTD.
 */
export const DTD_LINEAR_AXIS_REVERSE = false;

/** Log scales cannot plot 0; map departure to this floor and label it "0". */
export const DTD_LOG_AXIS_FLOOR = 1;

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

const finiteDtds = (dtdValues) => (
  (Array.isArray(dtdValues) ? dtdValues : [dtdValues])
    .map((n) => Number(n))
    .filter((n) => Number.isFinite(n))
);

/**
 * @param {number[]|number} dtdValues plotted DTDs (days before departure)
 * @returns {'days'|'weeks'}
 */
export function resolveDtdAxisMode(dtdValues) {
  const nums = finiteDtds(dtdValues);
  if (!nums.length) return 'days';
  const range = Math.max(...nums) - Math.min(...nums);
  return range > DTD_WEEK_AXIS_THRESHOLD ? 'weeks' : 'days';
}

export function formatDtdAxisTitle(mode = 'days') {
  return mode === 'weeks' ? 'Weeks before departure' : 'Days before departure';
}

/** Whole weeks before departure for a DTD (display bucket). */
export function dtdToWeek(dtd) {
  const n = Number(dtd);
  if (!Number.isFinite(n)) return null;
  return Math.round(n / 7);
}

/** Tick label for a DTD value under the resolved axis mode. */
export function formatDtdAxisTick(dtd, mode = 'days') {
  const n = Number(dtd);
  if (!Number.isFinite(n)) return '';
  if (mode === 'weeks') return String(dtdToWeek(n));
  return String(Math.round(n));
}

/** Spoken / stepper / tooltip phrase for a DTD value. */
export function formatDtdAxisPhrase(dtd, mode = 'days') {
  const n = Number(dtd);
  if (!Number.isFinite(n)) return '';
  if (mode === 'weeks') {
    const weeks = dtdToWeek(n);
    return weeks === 1 ? '1 week before departure' : `${weeks} weeks before departure`;
  }
  const days = Math.round(n);
  return days === 1 ? '1 day before departure' : `${days} days before departure`;
}

/**
 * Category labels for a DTD series.
 * In weeks mode only the first point of each week bucket is labeled so the
 * axis reads as week points (0, 1, 2…) while points stay day-grain.
 * @param {number[]} dtdValues
 * @param {'days'|'weeks'} mode
 */
export function buildDtdAxisLabels(dtdValues, mode = 'days') {
  const values = Array.isArray(dtdValues) ? dtdValues : [];
  if (mode !== 'weeks') {
    return values.map((dtd) => formatDtdAxisTick(dtd, 'days'));
  }
  const labels = [];
  let lastWeek = null;
  values.forEach((dtd) => {
    const week = dtdToWeek(dtd);
    if (week == null || week === lastWeek) {
      labels.push('');
      return;
    }
    labels.push(String(week));
    lastWeek = week;
  });
  return labels;
}

/**
 * Chart.js tick callback: hide unlabeled week slots (also hides their grid).
 * @param {string[]} labels
 */
export function dtdAxisTickCallback(labels) {
  return function dtdTickCallback(value) {
    const index = Number(value);
    const label = Array.isArray(labels) ? labels[index] : '';
    return label || undefined;
  };
}

/**
 * Chart.js-friendly scale bits for a DTD category axis.
 * @param {number[]} dtdValues
 */
export function buildDtdAxisScale(dtdValues) {
  const mode = resolveDtdAxisMode(dtdValues);
  const labels = buildDtdAxisLabels(dtdValues, mode);
  return {
    mode,
    labels,
    title: formatDtdAxisTitle(mode),
    tickCallback: dtdAxisTickCallback(labels),
  };
}
