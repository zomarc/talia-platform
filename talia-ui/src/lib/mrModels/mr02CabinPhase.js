/**
 * MR02 Phase 2 — cabin-grain Seaware PR% conversion (stubs until warehouse ready).
 *
 * Spec: Expected = Named + (Unnamed × Recommended unnamed PR%).
 * Guest-grain MR02 remains available for compare during transition.
 */

/** Fields required before switching ladder metrics from guests → cabins. */
export const CABIN_PHASE_REQUIRED_FIELDS = Object.freeze([
  'cabins_blocked_at_dtd',
  'named_cabins',
  'unnamed_cabins',
  'final_materialised_cabins',
  'group_type',
  'booking_type', // Group vs Allotment
]);

/**
 * @param {Record<string, boolean|string|null>} availability map of field → present
 */
export function cabinPhaseReadiness(availability = {}) {
  const missing = CABIN_PHASE_REQUIRED_FIELDS.filter((field) => !availability[field]);
  return {
    ready: missing.length === 0,
    missing,
    grain: missing.length === 0 ? 'cabin' : 'guest',
    note: missing.length
      ? `Cabin-grain MR02 blocked — missing: ${missing.join(', ')}`
      : 'Cabin snapshots available — ladder may use blocked@DTD → final cabins',
  };
}

/**
 * Recommended unnamed PR% for Seaware conversion.
 * @param {{
 *   expectedFinalCabins: number,
 *   namedCabins?: number,
 *   unnamedCabins?: number,
 *   allocatedCabins?: number,
 * }} input
 * @returns {{ unnamedPr: number|null, expectedFinal: number, reasons: string[] }}
 */
export function recommendedUnnamedPr(input = {}) {
  const expectedFinal = Math.max(0, Number(input.expectedFinalCabins) || 0);
  const named = Math.max(0, Number(input.namedCabins) || 0);
  let unnamed = input.unnamedCabins != null
    ? Math.max(0, Number(input.unnamedCabins) || 0)
    : null;
  const allocated = input.allocatedCabins != null
    ? Math.max(0, Number(input.allocatedCabins) || 0)
    : null;

  if (unnamed == null && allocated != null) {
    unnamed = Math.max(0, allocated - named);
  }

  const reasons = [];
  if (unnamed == null) {
    return {
      unnamedPr: null,
      expectedFinal,
      namedCabins: named,
      unnamedCabins: null,
      reasons: ['Unnamed cabin count unknown — cannot derive Seaware PR%'],
    };
  }
  if (unnamed <= 0) {
    reasons.push('No unnamed cabins — Seaware treats named as 100%; nothing to adjust');
    return {
      unnamedPr: null,
      expectedFinal,
      namedCabins: named,
      unnamedCabins: 0,
      reasons,
    };
  }

  // New group (no named): expected / allocated
  if (named <= 0 && allocated != null && allocated > 0) {
    const pr = Math.min(1, Math.max(0, expectedFinal / allocated));
    reasons.push(
      `New/unnamed group: recommended unnamed PR% = expected ${expectedFinal} ÷ allocated ${allocated}`
    );
    return {
      unnamedPr: pr,
      expectedFinal,
      namedCabins: named,
      unnamedCabins: unnamed,
      reasons,
    };
  }

  const remaining = expectedFinal - named;
  const pr = Math.min(1, Math.max(0, remaining / unnamed));
  reasons.push(
    `Partial naming: unnamed PR% = (expected ${expectedFinal} − named ${named}) ÷ unnamed ${unnamed}`
  );
  return {
    unnamedPr: pr,
    expectedFinal,
    namedCabins: named,
    unnamedCabins: unnamed,
    reasons,
  };
}

/**
 * Seaware expected cabins from named + unnamed × PR%.
 */
export function seawareExpectedCabins({ namedCabins = 0, unnamedCabins = 0, unnamedPr = 0 } = {}) {
  const named = Math.max(0, Number(namedCabins) || 0);
  const unnamed = Math.max(0, Number(unnamedCabins) || 0);
  const pr = Math.min(1, Math.max(0, Number(unnamedPr) || 0));
  return named + unnamed * pr;
}
