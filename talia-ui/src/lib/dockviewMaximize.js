/**
 * Framework full-width panel expand for Dockview.
 *
 * Expand: snapshot via toJSON(), then fromJSON(single-leaf layout) so sibling
 * branches are removed (setVisible/maximize leaves ghost columns when siblings
 * were already hidden).
 * Restore: fromJSON(snapshot) then host-sized layout().
 *
 * Do NOT write inline .dv-view widths. After fromJSON, `.dv-dockview` is often
 * left at width 0 until layout(hostWidth, hostHeight) runs against
 * `.dashboard-content` — never pass the dock's own clientWidth.
 */

let layoutSnapshot = null;
let expandedPanelId = null;
let fullWidthActive = false;
let fullWidthGroupId = null;

export const getDockviewMaximizeVisibilitySnapshot = () => (
  layoutSnapshot ? { hasLayoutSnapshot: true, expandedPanelId, fullWidthGroupId } : null
);

export const clearDockviewMaximizeVisibilitySnapshot = () => {
  layoutSnapshot = null;
  expandedPanelId = null;
  fullWidthActive = false;
  fullWidthGroupId = null;
  setShellFullWidthAttr(false);
};

/**
 * Pure plan helper (unit-tested): which groups to hide for a full-width expand.
 */
export const buildFullWidthVisibilityPlan = (groups, targetGroupId) => {
  const list = Array.isArray(groups) ? groups : [];
  const snapshot = {};
  const hideIds = [];
  list.forEach((group) => {
    const id = group?.id;
    if (!id) return;
    snapshot[id] = group?.isVisible !== false;
    if (id !== targetGroupId) hideIds.push(id);
  });
  return { snapshot, hideIds };
};

/** Clone Dockview toJSON output for restore (unit-tested). */
export const cloneDockviewLayoutSnapshot = (layout) => {
  if (!layout || typeof layout !== 'object') return null;
  try {
    if (typeof structuredClone === 'function') {
      return structuredClone(layout);
    }
  } catch {
    // fall through
  }
  try {
    return JSON.parse(JSON.stringify(layout));
  } catch {
    return null;
  }
};

const findLeafDataByGroupId = (node, groupId) => {
  if (!node || !groupId) return null;
  if (node.type === 'leaf') {
    return node.data?.id === groupId ? node.data : null;
  }
  const children = Array.isArray(node.data) ? node.data : [];
  for (const child of children) {
    const found = findLeafDataByGroupId(child, groupId);
    if (found) return found;
  }
  return null;
};

/**
 * Build a single-leaf Dockview layout containing only the target group.
 * Unit-tested. Used so expand truly removes sibling branches (no ghost column).
 */
export const buildIsolatedDockviewLayout = (snapshot, {
  groupId,
  panelId,
  width,
  height,
} = {}) => {
  const snap = cloneDockviewLayoutSnapshot(snapshot);
  if (!snap?.grid || !snap.panels || typeof snap.panels !== 'object') return null;

  let leafData = findLeafDataByGroupId(snap.grid.root, groupId);
  if (!leafData && panelId && snap.panels[panelId]) {
    leafData = {
      id: groupId || 'expanded',
      views: [panelId],
      activeView: panelId,
    };
  }
  if (!leafData) return null;

  const views = Array.isArray(leafData.views) ? leafData.views.filter(Boolean) : [];
  if (panelId && !views.includes(panelId)) {
    views.push(panelId);
  }
  if (views.length === 0) return null;

  const panels = {};
  views.forEach((id) => {
    if (snap.panels[id]) panels[id] = snap.panels[id];
  });
  if (Object.keys(panels).length === 0) return null;

  const activeView = panelId && panels[panelId]
    ? panelId
    : (leafData.activeView && panels[leafData.activeView] ? leafData.activeView : views[0]);

  const gridWidth = Math.round(width || snap.grid.width || 0);
  const gridHeight = Math.round(height || snap.grid.height || 0);

  // Dockview fromJSON requires root.type === 'branch' (even for a single group).
  const leafSize = gridWidth > 0 ? gridWidth : (gridHeight || snap.grid.width || 1);
  return {
    grid: {
      root: {
        type: 'branch',
        data: [
          {
            type: 'leaf',
            data: {
              id: leafData.id || groupId || 'expanded',
              views,
              activeView,
            },
            size: leafSize,
          },
        ],
        size: gridHeight > 0 ? gridHeight : (snap.grid.height || leafSize),
      },
      width: gridWidth > 0 ? gridWidth : (snap.grid.width || 0),
      height: gridHeight > 0 ? gridHeight : (snap.grid.height || 0),
      orientation: snap.grid.orientation || 'HORIZONTAL',
    },
    panels,
    activeGroup: leafData.id || groupId || 'expanded',
  };
};

/**
 * Resolve host box for Dockview.layout(width, height).
 * Prefer the dashboard content host — never trust `.dv-dockview` after fromJSON
 * (it is frequently left at 0×H until an explicit host-sized layout).
 */
export const resolveDockviewHostSize = (doc = typeof document !== 'undefined' ? document : null) => {
  if (!doc?.querySelector) return null;
  const host =
    doc.querySelector('.dashboard-content')
    || doc.querySelector('.dashboard-dockview')
    || doc.querySelector('.dv-dockview')?.parentElement
    || null;
  if (!host) return null;
  const width = Math.round(host.clientWidth || 0);
  const height = Math.round(host.clientHeight || 0);
  if (width <= 0 || height <= 0) return null;
  return { width, height };
};

/** Apply host-sized layout so fromJSON fills the dock. */
export const relayoutDockviewFromHost = (dockviewApi, doc = typeof document !== 'undefined' ? document : null) => {
  if (!dockviewApi || typeof dockviewApi.layout !== 'function') return false;
  const size = resolveDockviewHostSize(doc);
  if (!size) return false;
  try {
    dockviewApi.layout(size.width, size.height);
    return true;
  } catch {
    return false;
  }
};

const setShellFullWidthAttr = (on) => {
  if (typeof document === 'undefined') return;
  const shell = document.querySelector('.dashboard-shell');
  if (!shell) return;
  if (on) {
    shell.setAttribute('data-talia-panel-fullwidth', '1');
    shell.classList.add('dashboard-shell--maximized');
  } else {
    shell.removeAttribute('data-talia-panel-fullwidth');
    shell.classList.remove('dashboard-shell--maximized');
  }
};

export const isDockviewPanelFullyExpanded = (panelApi) => {
  if (!fullWidthActive) return false;
  if (!fullWidthGroupId) return true;
  const groupId = panelApi?.group?.id || null;
  if (groupId && groupId === fullWidthGroupId) return true;
  return fullWidthActive;
};

/**
 * Expand the panel's group to the full dock width.
 * @returns {boolean} true when expanded
 */
export const expandDockviewPanelFullWidth = (panelApi, dockviewApi) => {
  if (!panelApi || !dockviewApi) return false;
  if (fullWidthActive) return true;

  const targetGroupId = panelApi.group?.id || null;
  const panelId = panelApi.id || null;

  if (dockviewApi.hasMaximizedGroup?.()) {
    try {
      dockviewApi.exitMaximizedGroup?.();
    } catch {
      // continue
    }
  }

  if (!layoutSnapshot && typeof dockviewApi.toJSON === 'function') {
    layoutSnapshot = cloneDockviewLayoutSnapshot(dockviewApi.toJSON());
  }
  if (!layoutSnapshot) return false;

  expandedPanelId = panelId;
  fullWidthGroupId = targetGroupId;

  const hostSize = resolveDockviewHostSize();
  const isolated = buildIsolatedDockviewLayout(layoutSnapshot, {
    groupId: targetGroupId,
    panelId,
    width: hostSize?.width,
    height: hostSize?.height,
  });

  if (!isolated || typeof dockviewApi.fromJSON !== 'function') {
    layoutSnapshot = null;
    expandedPanelId = null;
    fullWidthGroupId = null;
    return false;
  }

  try {
    dockviewApi.fromJSON(isolated);
  } catch (error) {
    console.error('[dockviewMaximize] isolated fromJSON failed', error);
    try {
      dockviewApi.fromJSON(layoutSnapshot);
    } catch {
      // ignore
    }
    layoutSnapshot = null;
    expandedPanelId = null;
    fullWidthGroupId = null;
    relayoutDockviewFromHost(dockviewApi);
    return false;
  }

  relayoutDockviewFromHost(dockviewApi);

  if (panelId) {
    try {
      dockviewApi.getPanel?.(panelId)?.api?.setActive?.();
    } catch {
      // panel may have been remounted under a new group instance
    }
  }

  fullWidthActive = true;
  setShellFullWidthAttr(true);
  return true;
};

/**
 * Restore prior Dockview layout from the expand snapshot.
 * @returns {boolean} false when collapsed
 */
export const restoreDockviewPanelLayout = (panelApi, dockviewApi) => {
  const snap = layoutSnapshot;
  const panelId = expandedPanelId || panelApi?.id || null;

  layoutSnapshot = null;
  expandedPanelId = null;
  fullWidthActive = false;
  fullWidthGroupId = null;
  setShellFullWidthAttr(false);

  if (dockviewApi?.hasMaximizedGroup?.()) {
    try {
      dockviewApi.exitMaximizedGroup?.();
    } catch {
      // fromJSON below is authoritative
    }
  }

  if (snap && typeof dockviewApi?.fromJSON === 'function') {
    try {
      dockviewApi.fromJSON(snap);
    } catch (error) {
      console.error('[dockviewMaximize] fromJSON restore failed', error);
      (dockviewApi.groups || []).forEach((group) => {
        group?.api?.setVisible?.(true);
      });
    }
  } else {
    (dockviewApi?.groups || []).forEach((group) => {
      group?.api?.setVisible?.(true);
    });
  }

  // Critical: fromJSON leaves `.dv-dockview` at width 0 until host-sized layout runs.
  relayoutDockviewFromHost(dockviewApi);

  if (panelId) {
    try {
      dockviewApi?.getPanel?.(panelId)?.api?.setActive?.();
    } catch {
      // panel may have been removed
    }
  }
  return false;
};

/**
 * Toggle full-width expand for the active/target panel.
 * @returns {boolean} true when now expanded, false when restored
 */
export const toggleDockviewPanelFullWidth = (panelApi, dockviewApi) => {
  if (!panelApi) return false;
  if (isDockviewPanelFullyExpanded(panelApi)) {
    return restoreDockviewPanelLayout(panelApi, dockviewApi);
  }
  return expandDockviewPanelFullWidth(panelApi, dockviewApi);
};
