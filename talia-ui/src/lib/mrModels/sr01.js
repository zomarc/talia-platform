/**
 * SR01 — named certain + source rate on unnamed.
 * expected = named + (requested − named) × sourceMr
 */

import {
  isCancelledStatus,
  normalizeMr,
} from '../../components/focus-panels/GroupsExplorer/groupsMaterialisation.js';

export const SR01_ID = 'SR01';

export const sr01Model = {
  id: SR01_ID,
  label: 'SR01 · Named + source on unnamed',
  description:
    'Named guests at 100%; unnamed remainder × held source probability.',
  version: 1,
  paramsSchema: null,
  scoreHold(ctx = {}) {
    const status = String(ctx.status || '').trim().toUpperCase();
    const requested = Math.round(Number(ctx.requested) || 0);
    const namedRaw = Math.round(Number(ctx.named) || 0);
    const named = Math.max(0, Math.min(namedRaw, Math.max(0, requested)));
    const unnamed = Math.max(0, requested - named);
    const sourceMr = normalizeMr(ctx.probability ?? ctx.sourceMr);

    if (isCancelledStatus(status)) {
      return {
        modelId: SR01_ID,
        rate: 0,
        talia_mr: 0,
        source_mr: sourceMr,
        expectedGuests: 0,
        taliaExpectedGuests: 0,
        sourceExpectedGuests: 0,
        namedGuests: namedRaw,
        reasons: ['Cancelled — forward expected guests are 0'],
        steps: [],
        cancelled: true,
      };
    }

    const unnamedRate = sourceMr == null ? 0 : sourceMr;
    const expected = Math.round(named + unnamed * unnamedRate);
    const rate = requested > 0 ? expected / requested : 0;
    const pct = (unnamedRate * 100).toFixed(0);

    return {
      modelId: SR01_ID,
      rate,
      talia_mr: rate,
      source_mr: sourceMr,
      expectedGuests: expected,
      taliaExpectedGuests: expected,
      sourceExpectedGuests: expected,
      namedGuests: namedRaw,
      reasons: sourceMr == null
        ? [`SR01: named ${named} at 100%; no source rate — unnamed ${unnamed} → 0`]
        : [`SR01: named ${named} + unnamed ${unnamed} × ${pct}%`],
      steps: [{
        id: 'named-plus-source',
        title: 'Named + source on unnamed',
        rate,
        applied: true,
        sentence: sourceMr == null
          ? `SR01 counts named guests (${named}) at 100%. No source probability on this hold, so the unnamed remainder (${unnamed}) contributes 0.`
          : `SR01 counts named guests (${named}) at 100% and applies the held source rate (${pct}%) to the unnamed remainder (${unnamed}).`,
      }],
      cancelled: false,
    };
  },
};
