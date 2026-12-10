import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LOCAL_SELECTION_GESTURE_MS,
  __resetSelectionViewport,
  afterSelectionDataRefresh,
  beginExternalSelectionReveal,
  clearExternalSelectionReveal,
  hasPendingExternalReveal,
  isLocalSelectionGesture,
  markLocalSelectionGesture,
  shouldScrollRevealSelection,
} from './selectionViewport.js';

test.beforeEach(() => {
  __resetSelectionViewport();
});

test('markLocalSelectionGesture blocks scroll-reveal including forceReveal', () => {
  markLocalSelectionGesture('mse-1', 1000, 400);
  assert.equal(isLocalSelectionGesture('mse-1', 1100), true);
  assert.equal(shouldScrollRevealSelection({
    panelInstanceId: 'mse-1',
    forceReveal: true,
    pendingExternal: { sail_code: 'A' },
    now: 1100,
  }), false);
  assert.equal(isLocalSelectionGesture('mse-1', 1401), false);
  assert.equal(shouldScrollRevealSelection({
    panelInstanceId: 'mse-1',
    forceReveal: true,
    now: 1401,
  }), true);
});

test('shouldScrollRevealSelection allows pending external when no local gesture', () => {
  assert.equal(shouldScrollRevealSelection({}), false);
  assert.equal(shouldScrollRevealSelection({ pendingExternal: null }), false);
  assert.equal(shouldScrollRevealSelection({ pendingExternal: { sail_code: 'X' } }), true);
  assert.equal(shouldScrollRevealSelection({ forceReveal: true }), true);
  assert.equal(shouldScrollRevealSelection({
    localGestureActive: true,
    forceReveal: true,
  }), false);
});

test('begin/clearExternalSelectionReveal tracks per-panel pending', () => {
  beginExternalSelectionReveal('ge-1', { group_id: 'G1' });
  assert.equal(hasPendingExternalReveal('ge-1'), true);
  assert.equal(shouldScrollRevealSelection({ panelInstanceId: 'ge-1' }), true);
  clearExternalSelectionReveal('ge-1');
  assert.equal(hasPendingExternalReveal('ge-1'), false);
  assert.equal(shouldScrollRevealSelection({ panelInstanceId: 'ge-1' }), false);
});

test('LOCAL_SELECTION_GESTURE_MS matches Dockview activate window', () => {
  assert.equal(LOCAL_SELECTION_GESTURE_MS, 400);
});

test('afterSelectionDataRefresh reveals or restores', () => {
  let revealed = 0;
  let highlighted = 0;
  let restored = 0;
  assert.equal(afterSelectionDataRefresh({
    shouldReveal: true,
    revealFn: () => { revealed += 1; },
    highlightFn: () => { highlighted += 1; },
    restoreScrollFn: () => { restored += 1; },
  }), 'reveal');
  assert.equal(revealed, 1);
  assert.equal(highlighted, 0);
  assert.equal(restored, 0);

  assert.equal(afterSelectionDataRefresh({
    shouldReveal: false,
    scrollSnapshot: { top: 10 },
    revealFn: () => { revealed += 1; },
    highlightFn: () => { highlighted += 1; },
    restoreScrollFn: () => { restored += 1; },
  }), 'restore');
  assert.equal(revealed, 1);
  assert.equal(highlighted, 1);
  assert.equal(restored, 1);
});
