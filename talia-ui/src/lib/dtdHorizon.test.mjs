import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildDtdAxisLabels,
  buildDtdAxisScale,
  formatDtdAxisPhrase,
  formatDtdAxisTick,
  formatDtdAxisTitle,
  resolveDtdAxisMode,
  resolveDtdCategoryAxisReverse,
  resolveDtdLinearAxisReverse,
} from './dtdHorizon.js';

describe('resolveDtdAxisMode', () => {
  it('keeps days when range is 90 or less', () => {
    assert.equal(resolveDtdAxisMode([90, 60, 30, 0]), 'days');
    assert.equal(resolveDtdAxisMode([45, 0]), 'days');
  });

  it('switches to weeks when range exceeds 90', () => {
    assert.equal(resolveDtdAxisMode([180, 90, 0]), 'weeks');
    assert.equal(resolveDtdAxisMode([120, 0]), 'weeks');
  });
});

describe('DTD axis formatters', () => {
  it('titles and ticks follow the mode', () => {
    assert.equal(formatDtdAxisTitle('days'), 'Days before departure');
    assert.equal(formatDtdAxisTitle('weeks'), 'Weeks before departure');
    assert.equal(formatDtdAxisTick(90, 'days'), '90');
    assert.equal(formatDtdAxisTick(90, 'weeks'), '13');
    assert.equal(formatDtdAxisTick(0, 'weeks'), '0');
  });

  it('phrases stay readable', () => {
    assert.equal(formatDtdAxisPhrase(1, 'days'), '1 day before departure');
    assert.equal(formatDtdAxisPhrase(7, 'weeks'), '1 week before departure');
    assert.equal(formatDtdAxisPhrase(14, 'weeks'), '2 weeks before departure');
  });

  it('buildDtdAxisScale returns labels for Chart.js', () => {
    const short = buildDtdAxisScale([60, 30, 0]);
    assert.equal(short.mode, 'days');
    assert.deepEqual(short.labels, ['60', '30', '0']);
    assert.equal(short.title, 'Days before departure');

    const long = buildDtdAxisScale([180, 90, 0]);
    assert.equal(long.mode, 'weeks');
    assert.deepEqual(long.labels, ['26', '13', '0']);
    assert.equal(long.title, 'Weeks before departure');
    assert.equal(typeof long.tickCallback, 'function');
  });

  it('DTD direction helpers flip reverse for category vs linear', () => {
    assert.equal(resolveDtdCategoryAxisReverse(true), true);
    assert.equal(resolveDtdCategoryAxisReverse(false), false);
    assert.equal(resolveDtdLinearAxisReverse(true), false);
    assert.equal(resolveDtdLinearAxisReverse(false), true);
    const left = buildDtdAxisScale([60, 0], { departureLeft: true });
    assert.equal(left.categoryReverse, true);
    assert.equal(left.linearReverse, false);
    const right = buildDtdAxisScale([60, 0], { departureLeft: false });
    assert.equal(right.categoryReverse, false);
    assert.equal(right.linearReverse, true);
  });

  it('weeks mode labels only the first point of each week bucket', () => {
    // Day-grain series; Math.round(dtd/7) buckets — only week changes are labeled.
    const near = [30, 28, 25, 21, 18, 14, 10, 7, 3, 0];
    assert.deepEqual(buildDtdAxisLabels(near, 'weeks'), [
      '4', '', '', '3', '', '2', '1', '', '0', '',
    ]);
    assert.deepEqual(buildDtdAxisLabels(near, 'days'), [
      '30', '28', '25', '21', '18', '14', '10', '7', '3', '0',
    ]);

    // Range > 90 → weeks mode; dense days still only tick each week once.
    const long = [120, 116, 112, 109, 105, 100, 95, 91, 88, 0];
    const scale = buildDtdAxisScale(long);
    assert.equal(scale.mode, 'weeks');
    assert.equal(scale.tickCallback(0), '17');
    assert.equal(scale.tickCallback(1), undefined);
    assert.equal(scale.tickCallback(2), '16');
    assert.equal(scale.tickCallback(9), '0');
  });
});
