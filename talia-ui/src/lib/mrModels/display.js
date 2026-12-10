/**
 * Canonical MR/SR model + role colors for charts/legends.
 * Stable by model id (not series order). Theme-aware via getSeriesColors().
 */

import { getSeriesColors } from '../chartConfig.js';
import {
  PRINT_NAMED,
  PRINT_SOURCE,
  PRINT_TALIA,
} from '../printChartCapture.js';
import { MR00_ID, MR01_ID, MR02_ID, MR03_ID, MR04_ID, SR00_ID, SR01_ID } from './registry.js';

/** Fixed series indices for known models (matches Accuracy panel). */
export const MR_MODEL_SERIES_INDEX = Object.freeze({
  [MR00_ID]: 0,
  [MR01_ID]: 1,
  [MR02_ID]: 2,
  [SR00_ID]: 3,
  [MR03_ID]: 5,
  [MR04_ID]: 6,
  [SR01_ID]: 7,
});

/** Named outcome uses slot 4 so it does not collide with MR02 (slot 2). */
export const MR_ROLE_SERIES_INDEX = Object.freeze({
  source: 0,
  talia: 1,
  named: 4,
});

/** White-paper fixed hex (print / PDF). */
export const MR_MODEL_PRINT_COLORS = Object.freeze({
  [MR00_ID]: PRINT_SOURCE,
  [MR01_ID]: PRINT_TALIA,
  [MR02_ID]: '#c47a1a',
  [SR00_ID]: '#b33a3a',
  [MR03_ID]: '#6b4fa0',
  [MR04_ID]: '#2a9d8f',
  [SR01_ID]: '#d9782c',
});

export const MR_ROLE_PRINT_COLORS = Object.freeze({
  source: PRINT_SOURCE,
  talia: PRINT_TALIA,
  named: PRINT_NAMED,
});

/** Unknown MRxx start after Named (4), MR03 (5), MR04 (6), SR01 (7). */
const FALLBACK_SERIES_START = 8;

const normalizeModelId = (modelId) => {
  if (modelId == null || modelId === '') return '';
  return String(modelId).trim().toUpperCase();
};

const normalizeRole = (role) => {
  if (role == null || role === '') return '';
  const key = String(role).trim().toLowerCase();
  if (key === 'outcome') return 'named';
  return key;
};

const seriesAt = (index) => {
  const series = getSeriesColors();
  if (!series.length) return '#999999';
  const i = ((Number(index) % series.length) + series.length) % series.length;
  return series[i] || series[0];
};

/**
 * Deterministic extra slot for unknown model ids (MR03…):
 * sort unique unknown ids and assign from FALLBACK_SERIES_START upward.
 * For a single lookup we hash the id into the remaining palette.
 */
const unknownModelSeriesIndex = (modelId) => {
  const series = getSeriesColors();
  const span = Math.max(1, series.length - FALLBACK_SERIES_START);
  let hash = 0;
  const text = normalizeModelId(modelId);
  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash * 31) + text.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_SERIES_START + (hash % span);
};

/** Screen color for a model id (theme-aware). */
export const getMrModelColor = (modelId) => {
  const id = normalizeModelId(modelId);
  if (Object.prototype.hasOwnProperty.call(MR_MODEL_SERIES_INDEX, id)) {
    return seriesAt(MR_MODEL_SERIES_INDEX[id]);
  }
  if (!id) return seriesAt(0);
  return seriesAt(unknownModelSeriesIndex(id));
};

/** Fixed print hex for a model id. */
export const getMrModelPrintColor = (modelId) => {
  const id = normalizeModelId(modelId);
  if (MR_MODEL_PRINT_COLORS[id]) return MR_MODEL_PRINT_COLORS[id];
  // Unknown: derive a print-safe hex from the screen series slot.
  return getMrModelColor(id);
};

/** Screen color for chart roles: source | talia | named. */
export const getMrRoleColor = (role) => {
  const key = normalizeRole(role);
  if (Object.prototype.hasOwnProperty.call(MR_ROLE_SERIES_INDEX, key)) {
    return seriesAt(MR_ROLE_SERIES_INDEX[key]);
  }
  return seriesAt(0);
};

/** Fixed print hex for chart roles. */
export const getMrRolePrintColor = (role) => {
  const key = normalizeRole(role);
  if (MR_ROLE_PRINT_COLORS[key]) return MR_ROLE_PRINT_COLORS[key];
  return PRINT_SOURCE;
};

/** Snapshot of known model colors (screen). */
export const getMrModelColors = () => ({
  [MR00_ID]: getMrModelColor(MR00_ID),
  [MR01_ID]: getMrModelColor(MR01_ID),
  [MR02_ID]: getMrModelColor(MR02_ID),
  [MR03_ID]: getMrModelColor(MR03_ID),
  [MR04_ID]: getMrModelColor(MR04_ID),
  [SR00_ID]: getMrModelColor(SR00_ID),
  [SR01_ID]: getMrModelColor(SR01_ID),
});

/** Snapshot of role colors (screen). */
export const getMrRoleColors = () => ({
  source: getMrRoleColor('source'),
  talia: getMrRoleColor('talia'),
  named: getMrRoleColor('named'),
});

/** Hex / rgb(a) → rgba(..., alpha). */
export const withMrColorAlpha = (color, alpha) => {
  const a = Math.max(0, Math.min(1, Number(alpha)));
  if (!color || typeof color !== 'string') return `rgba(153, 153, 153, ${a})`;
  const hex = color.trim().replace('#', '');
  if (/^[0-9a-fA-F]{6}$/.test(hex)) {
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  if (/^[0-9a-fA-F]{3}$/.test(hex)) {
    const r = parseInt(hex[0] + hex[0], 16);
    const g = parseInt(hex[1] + hex[1], 16);
    const b = parseInt(hex[2] + hex[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  const rgb = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgb) return `rgba(${rgb[1]}, ${rgb[2]}, ${rgb[3]}, ${a})`;
  return color;
};

/**
 * Chart.js dataset border/background for a model.
 * @param {string} modelId
 * @param {{ borderAlpha?: number, fillAlpha?: number }} [opts]
 */
export const mrModelDatasetStyle = (modelId, opts = {}) => {
  const color = getMrModelColor(modelId);
  const borderAlpha = opts.borderAlpha == null ? 1 : opts.borderAlpha;
  const fillAlpha = opts.fillAlpha == null ? 0.35 : opts.fillAlpha;
  return {
    borderColor: withMrColorAlpha(color, borderAlpha),
    backgroundColor: withMrColorAlpha(color, fillAlpha),
    color,
  };
};

/**
 * Chart.js dataset style for a role series.
 */
export const mrRoleDatasetStyle = (role, opts = {}) => {
  const color = getMrRoleColor(role);
  const borderAlpha = opts.borderAlpha == null ? 1 : opts.borderAlpha;
  const fillAlpha = opts.fillAlpha == null ? 0.35 : opts.fillAlpha;
  return {
    borderColor: withMrColorAlpha(color, borderAlpha),
    backgroundColor: withMrColorAlpha(color, fillAlpha),
    color,
  };
};

export default {
  getMrModelColor,
  getMrModelPrintColor,
  getMrRoleColor,
  getMrRolePrintColor,
  getMrModelColors,
  getMrRoleColors,
  withMrColorAlpha,
  mrModelDatasetStyle,
  mrRoleDatasetStyle,
};
