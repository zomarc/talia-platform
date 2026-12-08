/**
 * MR04 params — MR03 hybrid + outlier-exclusion toggle (default on).
 */

import { MR03_DEFAULT_PARAMS, MR03_PRESETS, mergeMr03Params } from './mr03Params.js';

export const MR04_DEFAULT_PARAMS = Object.freeze({
  ...MR03_DEFAULT_PARAMS,
  /** Drop IQR-outlier peers (SR00 |gap| @ DTD 180) before peer ladder. */
  excludeOutliers: true,
  /** Observation DTD used when callers flag outliers for this model. */
  outlierObservationDtd: 180,
});

export const MR04_PRESETS = Object.freeze({
  default: {
    id: 'default',
    label: 'MR04 default (exclude outliers)',
    params: { ...MR04_DEFAULT_PARAMS },
  },
  includeOutliers: {
    id: 'includeOutliers',
    label: 'MR04 · include outliers',
    params: {
      ...MR04_DEFAULT_PARAMS,
      excludeOutliers: false,
    },
  },
  noNudge: {
    id: 'noNudge',
    label: 'MR04 · no source nudge',
    params: {
      ...MR04_DEFAULT_PARAMS,
      ...MR03_PRESETS.noNudge.params,
      excludeOutliers: true,
    },
  },
});

export function mergeMr04Params(overrides = {}) {
  const base = mergeMr03Params(overrides);
  const excludeOutliers = overrides && typeof overrides === 'object' && 'excludeOutliers' in overrides
    ? overrides.excludeOutliers !== false
    : true;
  const outlierObservationDtd = Number.isFinite(Number(overrides?.outlierObservationDtd))
    ? Number(overrides.outlierObservationDtd)
    : 180;
  return {
    ...base,
    excludeOutliers,
    outlierObservationDtd,
  };
}

export default mergeMr04Params;
