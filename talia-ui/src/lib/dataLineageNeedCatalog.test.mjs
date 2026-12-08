import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DATA_LINEAGE_NEED_CONCEPTS,
  formatPointInTimeSourceLabel,
  listNeedConcepts,
  needConceptMatchKeys,
  needsPointInTime,
} from './dataLineageNeedCatalog.js';

const REQUIRED_ASK_FIELDS = [
  'reason',
  'frequency',
  'modellingPriority',
  'accuracyNeed',
];

test('first-wave need concepts include sailing, live book, and MR path', () => {
  const first = listNeedConcepts({ wave: 'first' });
  const domains = new Set(first.map((c) => c.domain));
  assert.ok(domains.has('sailing_identity'));
  assert.ok(domains.has('live_book'));
  assert.ok(domains.has('mr_path'));
  assert.ok(first.some((c) => c.conceptId === 'mr.hold_date'));
});

test('client wave includes first + seed concepts', () => {
  const client = listNeedConcepts({ wave: 'client' });
  assert.ok(client.some((c) => c.wave === 'first'));
  assert.ok(client.some((c) => c.wave === 'seed'));
  assert.ok(client.some((c) => c.conceptId === 'capacity.total_cabins'));
});

test('every first+seed concept has client ask fields', () => {
  const client = listNeedConcepts({ wave: 'client' });
  assert.equal(client.length, DATA_LINEAGE_NEED_CONCEPTS.length);
  client.forEach((c) => {
    REQUIRED_ASK_FIELDS.forEach((field) => {
      assert.ok(
        String(c[field] || '').trim().length > 0,
        `${c.conceptId} missing ${field}`,
      );
    });
    assert.ok(String(c.reason).trim().length > 20, `${c.conceptId} reason too thin`);
  });
});

test('needConceptMatchKeys includes aliases for holdDate', () => {
  const hold = listNeedConcepts({ wave: 'first' }).find((c) => c.conceptId === 'mr.hold_date');
  const keys = needConceptMatchKeys(hold);
  assert.ok(keys.includes('hold_date'));
  assert.ok(keys.includes('holddate') || keys.includes('hold_date'));
  assert.ok(keys.some((k) => k.includes('hold')));
});

test('hold_date and guest_count declare point-in-time need + source', () => {
  const hold = listNeedConcepts({ wave: 'first' }).find((c) => c.conceptId === 'mr.hold_date');
  assert.ok(hold);
  assert.ok(needsPointInTime(hold));
  assert.match(formatPointInTimeSourceLabel(hold), /SW_ETL_GROUP_HEADER/i);
  assert.ok(hold.pointInTimeKey);
  assert.equal(hold.frequency, 'as_of_series');
  assert.equal(hold.modellingPriority, 'critical');

  const guests = listNeedConcepts({ wave: 'first' }).find((c) => c.conceptId === 'book.guest_count');
  assert.ok(guests);
  assert.equal(guests.temporal, 'both');
  assert.ok(needsPointInTime(guests));
  assert.equal(guests.frequency, 'live');
  assert.ok(String(guests.pointInTimeSource || '').length > 0);

  const sailCode = listNeedConcepts({ wave: 'first' }).find((c) => c.conceptId === 'sailing.sail_code');
  assert.ok(sailCode);
  assert.equal(needsPointInTime(sailCode), false);
  assert.match(formatPointInTimeSourceLabel(sailCode), /current only/i);
  assert.equal(sailCode.accuracyNeed, 'dimension');
});
