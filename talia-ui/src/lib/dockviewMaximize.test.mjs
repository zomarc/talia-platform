import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  cloneDockviewLayoutSnapshot,
  ensureDockviewNotMaximizedForPersist,
  healDockviewVisibility,
  maximizeDockviewPanelNative,
  sanitizeDockviewLayoutJson,
} from './dockviewMaximize.js';

describe('maximizeDockviewPanelNative', () => {
  it('prefers panelApi.maximize', () => {
    const calls = [];
    const ok = maximizeDockviewPanelNative(
      { maximize: () => calls.push('api') },
      { maximizeGroup: () => calls.push('group') },
      'p1'
    );
    assert.equal(ok, true);
    assert.deepEqual(calls, ['api']);
  });

  it('falls back to dockviewApi.maximizeGroup(panel)', () => {
    const calls = [];
    const panel = { id: 'p1' };
    const ok = maximizeDockviewPanelNative(
      {},
      {
        getPanel: (id) => (id === 'p1' ? panel : null),
        maximizeGroup: (p) => calls.push(p),
      },
      'p1'
    );
    assert.equal(ok, true);
    assert.deepEqual(calls, [panel]);
  });

  it('returns false when maximize APIs are missing', () => {
    assert.equal(maximizeDockviewPanelNative({}, {}, 'p1'), false);
  });
});

describe('cloneDockviewLayoutSnapshot', () => {
  it('deep-clones a layout object', () => {
    const layout = {
      grid: { root: { type: 'branch', data: [{ type: 'leaf', data: { id: '1' } }] } },
      panels: { 'win-1': { id: 'win-1', contentComponent: 'demo' } },
    };
    const clone = cloneDockviewLayoutSnapshot(layout);
    assert.ok(clone);
    assert.notEqual(clone, layout);
    assert.deepEqual(clone, layout);
    clone.panels['win-1'].id = 'changed';
    assert.equal(layout.panels['win-1'].id, 'win-1');
  });

  it('returns null for invalid input', () => {
    assert.equal(cloneDockviewLayoutSnapshot(null), null);
    assert.equal(cloneDockviewLayoutSnapshot('x'), null);
  });
});

describe('sanitizeDockviewLayoutJson', () => {
  it('prunes invisible groups and orphaned panels (closed = gone)', () => {
    const layout = {
      grid: {
        orientation: 'HORIZONTAL',
        width: 1745,
        height: 900,
        root: {
          type: 'branch',
          size: 900,
          data: [
            { type: 'leaf', size: 443, data: { id: 'left', views: ['a'] } },
            { type: 'leaf', size: 1302, data: { id: 'center', views: ['b'] } },
            {
              type: 'branch',
              size: 0.453125,
              visible: false,
              data: [
                { type: 'leaf', size: 480, visible: false, data: { id: 'right', views: ['c'] } },
              ],
            },
          ],
        },
      },
      panels: { a: { id: 'a' }, b: { id: 'b' }, c: { id: 'c' } },
      maximizedNode: { location: [1] },
    };

    const sanitized = sanitizeDockviewLayoutJson(layout);
    assert.equal(sanitized.grid.root.data.length, 2);
    assert.equal(sanitized.grid.root.data[0].data.id, 'left');
    assert.equal(sanitized.grid.root.data[1].data.id, 'center');
    assert.equal(sanitized.grid.root.data[1].size, 1302.453125);
    assert.equal(sanitized.panels.c, undefined);
    assert.ok(sanitized.panels.a);
    assert.ok(sanitized.panels.b);
    assert.equal(sanitized.maximizedNode, undefined);
    // Original untouched
    assert.equal(layout.grid.root.data.length, 3);
    assert.ok(layout.panels.c);
  });

  it('returns null for invalid input', () => {
    assert.equal(sanitizeDockviewLayoutJson(null), null);
    assert.equal(sanitizeDockviewLayoutJson('x'), null);
  });
});

describe('healDockviewVisibility', () => {
  const makeGroup = (id, { visible = true, width = 100, panels = [] } = {}) => {
    const calls = [];
    const group = {
      id,
      isVisible: visible,
      panels: panels.map((title) => ({
        api: {
          title,
          close: () => {
            calls.push(['close', title]);
          },
        },
      })),
      api: {
        isVisible: visible,
        width,
        height: 100,
        setSize: (size) => {
          calls.push(['setSize', size]);
        },
      },
      calls,
    };
    return group;
  };

  it('no-ops while a group is maximized', () => {
    const result = healDockviewVisibility({
      hasMaximizedGroup: () => true,
      groups: [makeGroup('a', { visible: false, panels: ['Ghost'] })],
    });
    assert.deepEqual(result, { closedGroups: 0, resized: false });
  });

  it('closes invisible groups and reclaims sub-pixel slots', () => {
    const left = makeGroup('left', { width: 443, panels: ['Explorer'] });
    const center = makeGroup('center', { width: 1302, panels: ['Talia MR'] });
    const right = makeGroup('right', { visible: false, width: 0.45, panels: ['Rates'] });
    const api = {
      hasMaximizedGroup: () => false,
      groups: [left, center, right],
      toJSON: () => ({
        grid: {
          orientation: 'HORIZONTAL',
          root: {
            type: 'branch',
            data: [
              { type: 'leaf', size: 443, data: { id: 'left' } },
              { type: 'leaf', size: 1302, data: { id: 'center' } },
              { type: 'leaf', size: 0.45, data: { id: 'right' } },
            ],
          },
        },
      }),
    };

    const result = healDockviewVisibility(api);
    assert.equal(result.closedGroups, 1);
    assert.equal(result.resized, true);
    assert.deepEqual(right.calls[0], ['close', 'Rates']);
    assert.deepEqual(center.calls[0], ['setSize', { width: 1302.45 }]);
  });
});

describe('ensureDockviewNotMaximizedForPersist', () => {
  it('exits maximized group before persist', () => {
    const calls = [];
    const api = {
      hasMaximizedGroup: () => calls.length === 0,
      exitMaximizedGroup: () => calls.push('exit'),
    };
    const cleared = ensureDockviewNotMaximizedForPersist(api);
    assert.equal(cleared, true);
    assert.deepEqual(calls, ['exit']);
  });
});
