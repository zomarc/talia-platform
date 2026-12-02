/**
 * Promote a named appearance profile into a Talia UI palette theme row
 * (registry / built-in catalogue shape).
 *
 * Avoid importing `taliaUiThemes.js` here (Node tests cannot resolve its
 * extensionless deps). Callers pass `mergedThemes` / `builtinKeys`.
 */

import { slugifyExportFilenamePart } from './taliaThemeExportPack.js';

const FALLBACK_MIDNIGHT_SOLID = [26, 29, 51];
const DEFAULT_BUILTIN_KEYS = Object.freeze([
  'midnight', 'charcoal', 'navy', 'graphite', 'ocean', 'obsidian', 'porcelain', 'linen', 'celestyal', 'talia-light',
]);

const hexToRgb = (hex) => {
  if (typeof hex !== 'string') return null;
  const value = hex.trim().replace('#', '');
  const normalized = value.length === 3
    ? value.split('').map((c) => `${c}${c}`).join('')
    : value;
  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) return null;
  return [
    parseInt(normalized.slice(0, 2), 16),
    parseInt(normalized.slice(2, 4), 16),
    parseInt(normalized.slice(4, 6), 16),
  ];
};

const rgbToHex = (rgb) => {
  if (!Array.isArray(rgb) || rgb.length < 3) return '#1a1d33';
  const part = (n) => Math.max(0, Math.min(255, Math.round(Number(n) || 0)))
    .toString(16)
    .padStart(2, '0');
  return `#${part(rgb[0])}${part(rgb[1])}${part(rgb[2])}`;
};

const mixRgb = (a, b, t) => {
  const w = Math.max(0, Math.min(1, Number(t) || 0));
  return [
    Math.round(a[0] + (b[0] - a[0]) * w),
    Math.round(a[1] + (b[1] - a[1]) * w),
    Math.round(a[2] + (b[2] - a[2]) * w),
  ];
};

const lumaOf = (rgb) => (
  ((0.2126 * rgb[0]) + (0.7152 * rgb[1]) + (0.0722 * rgb[2])) / 255
);

/**
 * @param {string} displayName
 * @param {{ existingKeys?: string[] }} [options]
 */
export function slugifyPaletteKey(displayName, options = {}) {
  let base = slugifyExportFilenamePart(displayName);
  if (!/^[a-z]/.test(base)) base = `theme-${base}`;
  const existing = new Set(
    (Array.isArray(options.existingKeys) ? options.existingKeys : [])
      .map((k) => String(k || '').trim())
      .filter(Boolean)
  );
  if (!existing.has(base)) return base;
  let i = 2;
  while (existing.has(`${base}-${i}`)) i += 1;
  return `${base}-${i}`;
}

/**
 * Resolve solid RGB for a profile: custom shell hex, else referenced palette bg, else midnight.
 * @param {object} settings
 * @param {Record<string, object>} [mergedThemes]
 */
export function resolveProfileShellRgb(settings, mergedThemes = {}) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const custom = hexToRgb(s.customBackgroundHex);
  if (custom) return custom;
  const bgKey = typeof s.bgColor === 'string' && s.bgColor.trim() ? s.bgColor.trim() : '';
  const meta = bgKey && mergedThemes?.[bgKey] ? mergedThemes[bgKey] : null;
  if (meta?.bg?.solid && Array.isArray(meta.bg.solid)) {
    return meta.bg.solid.map((n) => Math.round(Number(n) || 0));
  }
  return [...FALLBACK_MIDNIGHT_SOLID];
}

/**
 * Infer palette family for accents from shell luma + profile hints.
 * @param {number[]} solidRgb
 * @param {object} [settings]
 * @param {Record<string, object>} [mergedThemes]
 */
export function inferPaletteFamily(solidRgb, settings = {}, mergedThemes = {}) {
  const bgKey = typeof settings.bgColor === 'string' ? settings.bgColor.trim() : '';
  const fromRef = bgKey && mergedThemes?.[bgKey]?.palette;
  if (fromRef === 'light' || fromRef === 'warmMediterranean' || fromRef === 'default') {
    return fromRef;
  }
  if (/0d9488/i.test(String(settings.tabColorHex || '')) || /0d9488/i.test(String(settings.groupColorHex || ''))) {
    return 'warmMediterranean';
  }
  return lumaOf(solidRgb) > 0.55 ? 'light' : 'default';
}

/**
 * Build a registry/built-in theme row from a named appearance profile.
 * @param {{ id?: string, name?: string, settings?: object }} profile
 * @param {{
 *   mergedThemes?: Record<string, object>,
 *   existingKeys?: string[],
 *   forceKey?: string,
 * }} [options]
 * @returns {{
 *   ok: true,
 *   key: string,
 *   theme: object,
 *   collidedWithBuiltin: boolean,
 * } | { ok: false, error: string }}
 */
export function promoteProfileToPalette(profile, options = {}) {
  if (!profile || typeof profile !== 'object') {
    return { ok: false, error: 'Profile is required.' };
  }
  const name = String(profile.name || '').trim() || 'Untitled theme';
  const settings = profile.settings && typeof profile.settings === 'object'
    ? profile.settings
    : {};
  const mergedThemes = options.mergedThemes && typeof options.mergedThemes === 'object'
    ? options.mergedThemes
    : {};

  const builtinKeys = Array.isArray(options.builtinKeys) && options.builtinKeys.length
    ? options.builtinKeys.map(String)
    : [...DEFAULT_BUILTIN_KEYS];
  const existingKeys = Array.isArray(options.existingKeys)
    ? options.existingKeys
    : [...builtinKeys, ...Object.keys(mergedThemes)];

  let key = typeof options.forceKey === 'string' && options.forceKey.trim()
    ? slugifyExportFilenamePart(options.forceKey.trim())
    : slugifyPaletteKey(name, { existingKeys: options.overwrite ? [] : existingKeys });

  if (!key) return { ok: false, error: 'Could not derive a palette key.' };

  const collidedWithBuiltin = builtinKeys.includes(key);
  if (collidedWithBuiltin && !options.overwrite) {
    return {
      ok: false,
      error: `Key “${key}” is a built-in palette. Choose overwrite or a different name.`,
    };
  }
  if (existingKeys.includes(key) && !options.overwrite && !options.forceKey) {
    key = slugifyPaletteKey(name, { existingKeys });
  }

  const solid = resolveProfileShellRgb(settings, mergedThemes);
  const g1 = mixRgb(solid, [0, 0, 0], 0.18);
  const g2 = mixRgb(solid, [255, 255, 255], 0.14);
  const palette = inferPaletteFamily(solid, settings, mergedThemes);
  const logo =
    typeof settings.headerLogoUrl === 'string' && settings.headerLogoUrl.trim()
      && (settings.headerLogoUrl.startsWith('data:') || /^https?:\/\//i.test(settings.headerLogoUrl)
        || settings.headerLogoUrl.endsWith('.svg'))
      ? settings.headerLogoUrl.trim()
      : null;

  const theme = {
    label: name,
    swatch: rgbToHex(solid),
    bg: { solid, g1, g2 },
    palette,
    defaultHeaderLogoUrl: logo,
  };

  return { ok: true, key, theme, collidedWithBuiltin };
}

/**
 * Pack for `scripts/ship-builtin-theme.mjs` / download from Admin.
 * @param {string} key
 * @param {object} theme
 */
export function buildBuiltinShipPack(key, theme) {
  const k = String(key || '').trim();
  if (!k) throw new Error('Theme key required');
  if (!theme || typeof theme !== 'object') throw new Error('Theme object required');
  return {
    BuiltinThemeShip: {
      key: k,
      theme: JSON.parse(JSON.stringify(theme)),
      shippedAt: new Date().toISOString(),
    },
  };
}

/**
 * Insert or replace a key inside a TALIA_UI_THEMES object literal source.
 * Conservative: replaces `key: { ... },` block if present, else inserts before closing `};` of TALIA_UI_THEMES.
 * @param {string} sourceFileText
 * @param {string} key
 * @param {object} theme
 */
export function upsertBuiltinThemeInSource(sourceFileText, key, theme) {
  const src = String(sourceFileText || '');
  const k = String(key || '').trim();
  if (!k || !/^[a-z][a-z0-9-]*$/i.test(k)) {
    throw new Error('Invalid theme key for source upsert');
  }
  const entryBody = JSON.stringify(theme, null, 2)
    .split('\n')
    .map((line, i) => (i === 0 ? line : `  ${line}`))
    .join('\n');
  // Convert JSON to a JS object literal (unquoted keys where safe is unnecessary — JSON is valid in modern JS for values).
  const entry = `  ${k}: ${entryBody.replace(/"([a-zA-Z_][a-zA-Z0-9_]*)"\s*:/g, '$1:')},\n`;

  const marker = 'export const TALIA_UI_THEMES = {';
  const start = src.indexOf(marker);
  if (start < 0) throw new Error('TALIA_UI_THEMES export not found');
  const openBrace = src.indexOf('{', start);
  // Find matching close for TALIA_UI_THEMES
  let depth = 0;
  let end = -1;
  for (let i = openBrace; i < src.length; i += 1) {
    const ch = src[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  if (end < 0) throw new Error('Could not find end of TALIA_UI_THEMES');

  const inner = src.slice(openBrace + 1, end);
  const keyRe = new RegExp(`(?:^|\\n)\\s*${k}\\s*:\\s*\\{[\\s\\S]*?\\n\\s*\\},?`, 'm');
  let nextInner;
  if (keyRe.test(inner)) {
    nextInner = inner.replace(keyRe, `\n${entry}`);
  } else {
    const trimmed = inner.replace(/\s*$/, '');
    const needsComma = /,\s*$/.test(trimmed) || trimmed.trim() === '';
    nextInner = `${trimmed}${needsComma ? '' : ','}\n${entry}`;
  }
  return `${src.slice(0, openBrace + 1)}${nextInner}${src.slice(end)}`;
}

export { hexToRgb, rgbToHex };
