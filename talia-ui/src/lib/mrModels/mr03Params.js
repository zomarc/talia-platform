/**
 * MR03 hybrid params — MR02 peer knobs + MR01 in-season step knobs.
 */

import { MR01_DEFAULT_PARAMS, MR01_PRESETS, mergeMr01Params } from './mr01Params.js';
import { MR02_DEFAULT_PARAMS, MR02_PRESETS, mergeMr02Params } from './mr02Params.js';

export const MR03_DEFAULT_PARAMS = Object.freeze({
  ...MR02_DEFAULT_PARAMS,
  ...MR01_DEFAULT_PARAMS,
  /** MR03 always replaces flat prior with peer rate when available. */
  prior: 0.5,
});

export const MR03_PRESETS = Object.freeze({
  default: {
    id: 'default',
    label: 'MR03 default',
    params: { ...MR03_DEFAULT_PARAMS },
  },
  noNudge: {
    id: 'noNudge',
    label: 'MR03 · no source nudge',
    params: {
      ...MR03_DEFAULT_PARAMS,
      ...MR01_PRESETS.noNudge.params,
      ...MR02_PRESETS.default.params,
      useSourceNudge: false,
    },
  },
  strictPrior: {
    id: 'strictPrior',
    label: 'MR03 · stronger prior weight',
    params: {
      ...MR03_DEFAULT_PARAMS,
      ...MR01_PRESETS.strictPrior.params,
      ...MR02_PRESETS.default.params,
      priorWeight: 0.5,
      namedWeight: 0.5,
    },
  },
});

/**
 * Merge hybrid overrides. Peer fields via mergeMr02Params; step fields via mergeMr01Params.
 */
export function mergeMr03Params(overrides = {}) {
  const peer = mergeMr02Params(overrides);
  const steps = mergeMr01Params(overrides);
  return {
    ...peer,
    ...steps,
    // Peer knobs win when both merges touch shared keys (fallbackPrior / grain).
    minSample: peer.minSample,
    historyMonths: peer.historyMonths,
    recencyWeights: peer.recencyWeights,
    fallbackPrior: peer.fallbackPrior,
    grain: peer.grain,
  };
}

export default mergeMr03Params;
