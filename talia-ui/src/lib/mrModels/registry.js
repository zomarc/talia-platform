/**
 * MR model registry — MR00 / MR01 / MR02 / MR03 / MR04 / SR00 / SR01.
 */

import { mr00Model, MR00_ID } from './mr00.js';
import { mr01Model, MR01_ID } from './mr01.js';
import { mr02Model, MR02_ID } from './mr02.js';
import { mr03Model, MR03_ID } from './mr03.js';
import { mr04Model, MR04_ID } from './mr04.js';
import { sr00Model, SR00_ID } from './sr00.js';
import { sr01Model, SR01_ID } from './sr01.js';
import { mergeMr01Params } from './mr01Params.js';
import { mergeMr02Params } from './mr02Params.js';
import { mergeMr03Params } from './mr03Params.js';
import { mergeMr04Params } from './mr04Params.js';

export { MR00_ID, MR01_ID, MR02_ID, MR03_ID, MR04_ID, SR00_ID, SR01_ID };
export { MR01_DEFAULT_PARAMS, MR01_PRESETS, mergeMr01Params } from './mr01Params.js';
export { MR02_DEFAULT_PARAMS, MR02_PRESETS, mergeMr02Params } from './mr02Params.js';
export { MR03_DEFAULT_PARAMS, MR03_PRESETS, mergeMr03Params } from './mr03Params.js';
export { MR04_DEFAULT_PARAMS, MR04_PRESETS, mergeMr04Params } from './mr04Params.js';

const MODELS = Object.freeze([
  mr00Model,
  mr01Model,
  mr02Model,
  mr03Model,
  mr04Model,
  sr00Model,
  sr01Model,
]);
const BY_ID = Object.freeze(Object.fromEntries(MODELS.map((m) => [m.id, m])));

export const DEFAULT_MR_MODEL_ID = MR01_ID;

/** Models that need peer enrichment before scoring. */
export const PEER_PRIOR_MODEL_IDS = Object.freeze([MR02_ID, MR03_ID, MR04_ID]);

export const modelNeedsPeerPrior = (modelId) => (
  PEER_PRIOR_MODEL_IDS.includes(String(modelId || '').trim().toUpperCase())
);

export const COMPARE_MR_MODEL_IDS = Object.freeze([
  MR00_ID,
  MR01_ID,
  MR02_ID,
  MR03_ID,
  MR04_ID,
  SR00_ID,
  SR01_ID,
]);

export function listMrModels() {
  return MODELS.map((m) => ({
    id: m.id,
    label: m.label,
    description: m.description,
    version: m.version,
    paramsSchema: m.paramsSchema,
  }));
}

export function getMrModel(modelId) {
  const id = String(modelId || DEFAULT_MR_MODEL_ID).trim().toUpperCase();
  return BY_ID[id] || BY_ID[DEFAULT_MR_MODEL_ID];
}

/**
 * Score a hold/day with the named model.
 * @param {string} modelId
 * @param {object} ctx
 * @param {object} [params] model-specific params
 */
export function scoreWithModel(modelId, ctx = {}, params = {}) {
  const model = getMrModel(modelId);
  let resolvedParams = params;
  if (model.id === MR01_ID) resolvedParams = mergeMr01Params(params);
  else if (model.id === MR02_ID) resolvedParams = mergeMr02Params(params);
  else if (model.id === MR03_ID) resolvedParams = mergeMr03Params(params);
  else if (model.id === MR04_ID) resolvedParams = mergeMr04Params(params);
  return model.scoreHold(ctx, resolvedParams);
}

/** Choice labels for Views catalog. */
export const MR_MODEL_CHOICE_LABELS = Object.freeze(
  Object.fromEntries(MODELS.map((m) => [m.id, m.label]))
);

export const MR_MODEL_CHOICES = Object.freeze(MODELS.map((m) => m.id));
