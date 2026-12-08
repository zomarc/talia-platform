import assert from 'node:assert/strict';
import {
  isIsoDateInGlobalRange,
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

console.log('globalDateRange.test.mjs: ok');
