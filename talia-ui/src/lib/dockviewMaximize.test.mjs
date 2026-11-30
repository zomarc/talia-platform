import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildFullWidthVisibilityPlan,
  buildIsolatedDockviewLayout,
  cloneDockviewLayoutSnapshot,
  relayoutDockviewFromHost,
  resolveDockviewHostSize,
} from './dockviewMaximize.js';

describe('buildFullWidthVisibilityPlan', () => {
  it('snapshots visibility and lists every non-target group to hide', () => {
    const plan = buildFullWidthVisibilityPlan(
      [
        { id: 'left', isVisible: true },
        { id: 'center', isVisible: true },
        { id: 'right', isVisible: false },
      ],
      'center'
    );
    assert.deepEqual(plan.snapshot, {
      left: true,
      center: true,
      right: false,
    });
    assert.deepEqual(plan.hideIds, ['left', 'right']);
  });

  it('treats missing isVisible as visible', () => {
    const plan = buildFullWidthVisibilityPlan(
      [{ id: 'a' }, { id: 'b' }],
      'a'
    );
    assert.equal(plan.snapshot.a, true);
    assert.equal(plan.snapshot.b, true);
    assert.deepEqual(plan.hideIds, ['b']);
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

describe('buildIsolatedDockviewLayout', () => {
  const snapshot = {
    grid: {
      orientation: 'HORIZONTAL',
      width: 900,
      height: 600,
      root: {
        type: 'branch',
        data: [
          {
            type: 'leaf',
            data: { id: 'left', views: ['a'], activeView: 'a' },
            size: 200,
          },
          {
            type: 'leaf',
            data: { id: 'center', views: ['b', 'c'], activeView: 'c' },
            size: 500,
          },
          {
            type: 'branch',
            size: 200,
            data: [
              {
                type: 'leaf',
                data: { id: 'right', views: ['d'], activeView: 'd' },
                size: 200,
              },
            ],
          },
        ],
      },
    },
    panels: {
      a: { id: 'a', contentComponent: 'explorer', title: 'Explorer' },
      b: { id: 'b', contentComponent: 'talia-mr', title: 'Talia MR' },
      c: { id: 'c', contentComponent: 'mr02', title: 'MR02' },
      d: { id: 'd', contentComponent: 'rates', title: 'Rates' },
    },
    activeGroup: 'center',
  };

  it('keeps only the target group under a single-child branch root', () => {
    const isolated = buildIsolatedDockviewLayout(snapshot, {
      groupId: 'center',
      panelId: 'c',
      width: 960,
      height: 800,
    });
    assert.equal(isolated.grid.root.type, 'branch');
    assert.equal(isolated.grid.root.data.length, 1);
    assert.equal(isolated.grid.root.data[0].type, 'leaf');
    assert.equal(isolated.grid.root.data[0].data.id, 'center');
    assert.deepEqual(isolated.grid.root.data[0].data.views, ['b', 'c']);
    assert.equal(isolated.grid.root.data[0].data.activeView, 'c');
    assert.deepEqual(Object.keys(isolated.panels).sort(), ['b', 'c']);
    assert.equal(isolated.panels.a, undefined);
    assert.equal(isolated.panels.d, undefined);
    assert.equal(isolated.grid.width, 960);
    assert.equal(isolated.grid.height, 800);
    assert.equal(isolated.activeGroup, 'center');
  });

  it('returns null when group and panel cannot be resolved', () => {
    assert.equal(
      buildIsolatedDockviewLayout(snapshot, { groupId: 'missing', panelId: 'nope' }),
      null
    );
  });
});

describe('resolveDockviewHostSize / relayoutDockviewFromHost', () => {
  const makeDoc = ({ contentW = 960, contentH = 800, dockW = 0, dockH = 800 } = {}) => {
    const content = { clientWidth: contentW, clientHeight: contentH };
    const dock = { clientWidth: dockW, clientHeight: dockH, parentElement: content };
    return {
      querySelector: (sel) => {
        if (sel === '.dashboard-content') return content;
        if (sel === '.dashboard-dockview') return null;
        if (sel === '.dv-dockview') return dock;
        return null;
      },
    };
  };

  it('prefers dashboard-content size over zero-width dock', () => {
    assert.deepEqual(resolveDockviewHostSize(makeDoc()), { width: 960, height: 800 });
  });

  it('returns null when host has no size', () => {
    assert.equal(resolveDockviewHostSize(makeDoc({ contentW: 0, contentH: 0 })), null);
  });

  it('calls dockview.layout with host size', () => {
    const calls = [];
    const ok = relayoutDockviewFromHost(
      { layout: (w, h) => calls.push([w, h]) },
      makeDoc({ contentW: 1100, contentH: 700 })
    );
    assert.equal(ok, true);
    assert.deepEqual(calls, [[1100, 700]]);
  });

  it('returns false when layout API missing', () => {
    assert.equal(relayoutDockviewFromHost({}, makeDoc()), false);
  });
});
