import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveSourceMrPathEmptyState } from './sourceMrPathEmpty.js';

test('missing path is unavailable, not an empty window', () => {
  const state = resolveSourceMrPathEmptyState(null);
  assert.equal(state.empty, true);
  assert.match(state.title, /unavailable/i);
});

test('path without feedThrough is not synced', () => {
  const state = resolveSourceMrPathEmptyState({ unfilteredSailedCount: 0 });
  assert.equal(state.empty, true);
  assert.match(state.title, /not synced/i);
});

test('filtered zero after feedThrough explains the window', () => {
  const state = resolveSourceMrPathEmptyState(
    { feedThrough: '2026-11-03', unfilteredSailedCount: 0, sailedGroupCount: 0 },
    { shipCode: 'CD', dateFrom: '2026-11-16', dateTo: '2026-11-16' }
  );
  assert.equal(state.empty, true);
  assert.match(state.title, /No sailed groups/i);
  assert.match(state.message, /2026-11-03/);
  assert.match(state.message, /CD/);
  assert.match(state.message, /2026-11-16/);
});

test('path with groups is not empty', () => {
  const state = resolveSourceMrPathEmptyState({
    feedThrough: '2026-11-03',
    unfilteredSailedCount: 12,
    sailedGroupCount: 10,
  });
  assert.equal(state.empty, false);
});
