import assert from 'node:assert/strict';
import {
  isIsoDateInGlobalRange,
  normalizeGlobalDateRangeKey,
  pickRangeKeyIncludingDate,
  resolveGlobalDateRange,
} from './globalDateRange.js';

const NOW = new Date('2026-06-15T12:00:00Z');

{
  const range = resolveGlobalDateRange('+60d', NOW);
  assert.equal(isIsoDateInGlobalRange('2026-07-01', range), true);
  assert.equal(isIsoDateInGlobalRange('2026-09-01', range), false);
}

{
  // Symmetric window: history + future around today.
  const range = resolveGlobalDateRange('+/-60d', NOW);
  assert.equal(range.rangeMode, 'around');
  assert.equal(range.dateFrom, '2026-04-16');
  assert.equal(range.dateTo, '2026-08-14');
  assert.equal(range.includeInProgress, true);
  assert.equal(isIsoDateInGlobalRange('2026-05-01', range), true);
  assert.equal(isIsoDateInGlobalRange('2026-07-01', range), true);
  assert.equal(isIsoDateInGlobalRange('2026-03-01', range), false);
  assert.equal(isIsoDateInGlobalRange('2026-09-01', range), false);
}

{
  const sixMonths = resolveGlobalDateRange('+/-6m', NOW);
  assert.equal(sixMonths.rangeMode, 'around');
  assert.equal(sixMonths.dateFrom, '2025-12-15');
  assert.equal(sixMonths.dateTo, '2026-12-15');
}

{
  assert.equal(normalizeGlobalDateRangeKey('±30d'), '+/-30d');
  assert.equal(normalizeGlobalDateRangeKey('+-60d'), '+/-60d');
}

{
  assert.equal(pickRangeKeyIncludingDate('2026-07-01', '+60d', NOW), '+60d');
  assert.equal(pickRangeKeyIncludingDate('2026-09-01', '+60d', NOW), '+120d');
  assert.equal(pickRangeKeyIncludingDate('2026-11-01', '+60d', NOW), '+6m');
  assert.equal(pickRangeKeyIncludingDate('2027-06-01', '+60d', NOW), 'all_future');
}

{
  // Cross-direction (future window + past sail, or vice versa) → all available.
  assert.equal(pickRangeKeyIncludingDate('2025-01-01', '+60d', NOW), 'all_available');
  assert.equal(pickRangeKeyIncludingDate('2027-01-01', '-30d', NOW), 'all_available');
}

{
  assert.equal(pickRangeKeyIncludingDate('2026-05-01', '-30d', NOW), '-60d');
  assert.equal(pickRangeKeyIncludingDate('2026-04-01', '-30d', NOW), '-120d');
  assert.equal(pickRangeKeyIncludingDate('2026-01-01', '-30d', NOW), '-6m');
  assert.equal(pickRangeKeyIncludingDate('2025-01-01', '-30d', NOW), 'all_past');
}

{
  // Around windows widen within the +/- ladder.
  // +/-30d from 2026-06-15 → 2026-05-16 .. 2026-07-15
  assert.equal(pickRangeKeyIncludingDate('2026-07-01', '+/-30d', NOW), '+/-30d');
  assert.equal(pickRangeKeyIncludingDate('2026-08-01', '+/-30d', NOW), '+/-60d');
  assert.equal(pickRangeKeyIncludingDate('2026-05-01', '+/-30d', NOW), '+/-60d');
  assert.equal(pickRangeKeyIncludingDate('2026-10-01', '+/-60d', NOW), '+/-120d');
  assert.equal(pickRangeKeyIncludingDate('2027-06-01', '+/-6m', NOW), 'all_available');
}

console.log('globalDateRange.test.mjs: ok');
