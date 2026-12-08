/**
 * FRAMEWORK CONTRACT — Dockview full-width panel expand (sole owner).
 *
 * All tab ↑ / double-click / layout-cycle expand+restore goes through this
 * module. Focus panels must not implement maximize, fromJSON expand, ghost
 * column CSS, or blank-right fixes. See COMPONENT-STANDARDS.md § Layout:
 * Dockview and `.cursor/rules/talia-dockview-fullwidth-expand.mdc`.
 *
 * Expand: panel.api.maximize() only. Native maximize hides siblings via
 * setChildVisible and remembers sizes for restore.
 *
 * Restore: exitMaximizedGroup() only. Dockview restores its size cache.
 * Do NOT call api.layout() — that fights sash resize.
 *
 * Never: fromJSON/clear for expand; setVisible(false) before maximize; host
 * layout() on sash drag; CSS that rewrites .dv-view left/width.
 *
 * Persist hygiene: exit maximize before toJSON; sanitizeDockviewLayoutJson
 * prunes visible:false groups (closed = gone); heal closes any live ghosts.
 *
 * Public entry points: toggleDockviewPanelFullWidth, expandDockviewPanelFullWidth,
 * restoreDockviewPanelLayout, ensureDockviewNotMaximizedForPersist,
 * sanitizeDockviewLayoutJson, healDockviewVisibility, isDockviewPanelFullyExpanded,
 * isDockviewFullWidthSessionActive.
 */

let expandedPanelId = null;
let fullWidthActive = false;
let fullWidthGroupId = null;

/** Sub-pixel / collapsed split slots that leave cream shell gutters. */
export const DOCKVIEW_SUBPIXEL_SIZE_PX = 2;

export const getDockviewMaximizeVisibilitySnapshot = () => (
  fullWidthActive
    ? { hasVisibilitySnapshot: false, expandedPanelId, fullWidthGroupId }
    : null
);

/** True while a tab ↑ / double-click full-width expand is active (not native sash drag). */
export const isDockviewFullWidthSessionActive = () => fullWidthActive;

export const clearDockviewMaximizeVisibilitySnapshot = () => {
  expandedPanelId = null;
  fullWidthActive = false;
  fullWidthGroupId = null;
};

/** Clone Dockview toJSON output (unit-tested). */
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

const collectLeafPanelIds = (node, into = new Set()) => {
  if (!node || typeof node !== 'object') return into;
  if (node.type === 'leaf') {
    const views = Array.isArray(node.data?.views) ? node.data.views : [];
    views.forEach((id) => {
      if (id) into.add(id);
    });
    return into;
  }
  if (node.type === 'branch' && Array.isArray(node.data)) {
    node.data.forEach((child) => collectLeafPanelIds(child, into));
  }
  return into;
};

const nodeSize = (node) => {
  const n = Number(node?.size);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Closed means gone: drop `visible: false` leaves/branches from layout JSON,
 * remove orphaned panel entries, and fold their size into remaining siblings.
 * Also collapses sub-pixel leftovers that paint cream gutters.
 * Pure — returns a cloned layout (or the input when invalid).
 */
export const sanitizeDockviewLayoutJson = (layout) => {
  const snap = cloneDockviewLayoutSnapshot(layout);
  if (!snap?.grid?.root) return layout && typeof layout === 'object' ? layout : null;

  const redistribute = (kids) => {
    if (!Array.isArray(kids) || kids.length === 0) return kids;
    const sizes = kids.map(nodeSize);
    const ghostIndexes = [];
    let ghostSum = 0;
    sizes.forEach((size, i) => {
      if (size < DOCKVIEW_SUBPIXEL_SIZE_PX) {
        ghostIndexes.push(i);
        ghostSum += size;
      }
    });
    if (ghostIndexes.length === 0 || ghostIndexes.length === kids.length) return kids;
    let largestIdx = -1;
    let largestSize = -1;
    sizes.forEach((size, i) => {
      if (ghostIndexes.includes(i)) return;
      if (size > largestSize) {
        largestSize = size;
        largestIdx = i;
      }
    });
    if (largestIdx < 0) return kids;
    ghostIndexes.forEach((i) => {
      kids[i].size = 0;
    });
    kids[largestIdx].size = sizes[largestIdx] + ghostSum;
    return kids;
  };

  const pruneNode = (node) => {
    if (!node || typeof node !== 'object') return null;
    if (node.visible === false) return null;

    if (node.type === 'leaf') {
      const views = Array.isArray(node.data?.views) ? node.data.views.filter(Boolean) : [];
      if (views.length === 0) return null;
      node.data.views = views;
      return node;
    }

    if (node.type !== 'branch' || !Array.isArray(node.data)) return null;

    const kept = [];
    let prunedSize = 0;
    node.data.forEach((child) => {
      const next = pruneNode(child);
      if (next) {
        kept.push(next);
      } else {
        prunedSize += nodeSize(child);
      }
    });

    if (kept.length === 0) return null;

    if (prunedSize > 0) {
      let largestIdx = 0;
      let largestSize = nodeSize(kept[0]);
      kept.forEach((child, i) => {
        const size = nodeSize(child);
        if (size > largestSize) {
          largestSize = size;
          largestIdx = i;
        }
      });
      kept[largestIdx].size = largestSize + prunedSize;
    }

    node.data = redistribute(kept);
    return node;
  };

  const prunedRoot = pruneNode(snap.grid.root);
  if (!prunedRoot) {
    // Nothing left — keep original root shape rather than returning an empty dock.
    return snap;
  }
  snap.grid.root = prunedRoot;

  // Drop panel records that no longer appear in the grid.
  if (snap.panels && typeof snap.panels === 'object') {
    const liveIds = collectLeafPanelIds(snap.grid.root);
    Object.keys(snap.panels).forEach((id) => {
      if (!liveIds.has(id)) delete snap.panels[id];
    });
  }

  if (snap.maximizedNode) {
    delete snap.maximizedNode;
  }
  return snap;
};

/**
 * Exit any active full-width / maximized session before persisting toJSON.
 * @returns {boolean} true when a maximize session was cleared
 */
export const ensureDockviewNotMaximizedForPersist = (dockviewApi, panelApi = null) => {
  let cleared = false;
  if (fullWidthActive || dockviewApi?.hasMaximizedGroup?.()) {
    restoreDockviewPanelLayout(panelApi, dockviewApi);
    cleared = true;
  }
  if (dockviewApi?.hasMaximizedGroup?.()) {
    try {
      dockviewApi.exitMaximizedGroup();
      cleared = true;
    } catch {
      // ignore
    }
  }
  return cleared;
};

/**
 * After fromJSON / outside maximize: closed means gone.
 * Close any still-invisible groups (maximize leftovers), then reclaim
 * sub-pixel dead slots into a visible neighbor.
 * @returns {{ closedGroups: number, resized: boolean }}
 */
export const healDockviewVisibility = (dockviewApi) => {
  if (!dockviewApi) return { closedGroups: 0, resized: false };

  if (dockviewApi.hasMaximizedGroup?.()) {
    return { closedGroups: 0, resized: false };
  }

  let closedGroups = 0;
  const groups = Array.isArray(dockviewApi.groups) ? [...dockviewApi.groups] : [];
  groups.forEach((group) => {
    if (!group?.api) return;
    const visible = group.api.isVisible !== false && group.isVisible !== false;
    if (visible) return;
    const panels = Array.isArray(group.panels) ? [...group.panels] : [];
    let closed = 0;
    panels.forEach((panel) => {
      try {
        panel?.api?.close?.();
        closed += 1;
      } catch {
        // ignore
      }
    });
    if (closed > 0) closedGroups += 1;
  });

  let resized = false;
  try {
    const liveGroups = Array.isArray(dockviewApi.groups) ? dockviewApi.groups : [];
    const layout = dockviewApi.toJSON?.();
    const kids = layout?.grid?.root?.type === 'branch' && Array.isArray(layout.grid.root.data)
      ? layout.grid.root.data
      : [];
    if (kids.length >= 2) {
      const sizes = kids.map((child) => nodeSize(child));
      const ghostIndexes = sizes
        .map((size, i) => (size < DOCKVIEW_SUBPIXEL_SIZE_PX ? i : -1))
        .filter((i) => i >= 0);
      if (ghostIndexes.length > 0 && ghostIndexes.length < kids.length) {
        let largestIdx = -1;
        let largestSize = -1;
        sizes.forEach((size, i) => {
          if (ghostIndexes.includes(i)) return;
          if (size > largestSize) {
            largestSize = size;
            largestIdx = i;
          }
        });
        const leafId = kids[largestIdx]?.type === 'leaf'
          ? kids[largestIdx]?.data?.id
          : null;
        const targetGroup = leafId
          ? liveGroups.find((g) => g?.id === leafId && g?.api?.isVisible !== false)
          : liveGroups.find((g) => g?.api?.isVisible !== false && Number(g?.api?.width) > DOCKVIEW_SUBPIXEL_SIZE_PX);
        const ghostSum = ghostIndexes.reduce((sum, i) => sum + sizes[i], 0);
        if (targetGroup?.api && typeof targetGroup.api.setSize === 'function' && ghostSum > 0) {
          const orientation = layout.grid.orientation || 'HORIZONTAL';
          const current = Number(targetGroup.api.width) || largestSize;
          if (orientation === 'VERTICAL') {
            const h = Number(targetGroup.api.height) || largestSize;
            targetGroup.api.setSize({ height: h + ghostSum });
          } else {
            targetGroup.api.setSize({ width: current + ghostSum });
          }
          resized = true;
        }
      }
    }
  } catch {
    // best effort
  }

  return { closedGroups, resized };
};

/** Native maximize without remounting (panel.api or dockviewApi.maximizeGroup). */
export const maximizeDockviewPanelNative = (panelApi, dockviewApi, panelId) => {
  if (typeof panelApi?.maximize === 'function') {
    panelApi.maximize();
    return true;
  }
  const panel = panelId ? dockviewApi?.getPanel?.(panelId) : null;
  if (panel && typeof dockviewApi?.maximizeGroup === 'function') {
    dockviewApi.maximizeGroup(panel);
    return true;
  }
  return false;
};

export const isDockviewPanelFullyExpanded = (panelApi) => {
  if (!fullWidthActive) return false;
  if (!fullWidthGroupId) return true;
  const groupId = panelApi?.group?.id || null;
  if (groupId && groupId === fullWidthGroupId) return true;
  return fullWidthActive;
};

/**
 * Expand the panel's group to the full dock width without remounting panels.
 * @returns {boolean} true when expanded
 */
export const expandDockviewPanelFullWidth = (panelApi, dockviewApi) => {
  if (!panelApi || !dockviewApi) return false;
  if (fullWidthActive) return true;

  const targetGroupId = panelApi.group?.id || null;
  const panelId = panelApi.id || null;
  if (!targetGroupId) return false;

  // Clean slate if something else left Dockview in a maximized state.
  if (dockviewApi.hasMaximizedGroup?.()) {
    try {
      dockviewApi.exitMaximizedGroup?.();
    } catch {
      // continue
    }
  }

  expandedPanelId = panelId;
  fullWidthGroupId = targetGroupId;

  // Native maximize only — do NOT pre-hide siblings, rewrite CSS widths, or layout().
  const maximized = maximizeDockviewPanelNative(panelApi, dockviewApi, panelId);
  if (!maximized) {
    expandedPanelId = null;
    fullWidthGroupId = null;
    return false;
  }

  if (panelId) {
    try {
      dockviewApi.getPanel?.(panelId)?.api?.setActive?.();
    } catch {
      // ignore
    }
  }

  fullWidthActive = true;
  return true;
};

/**
 * Restore prior group visibility / sizes via Dockview exitMaximized.
 * @returns {boolean} false when collapsed
 */
export const restoreDockviewPanelLayout = (panelApi, dockviewApi) => {
  const panelId = expandedPanelId || panelApi?.id || null;

  expandedPanelId = null;
  fullWidthActive = false;
  fullWidthGroupId = null;

  if (dockviewApi?.hasMaximizedGroup?.()) {
    try {
      dockviewApi.exitMaximizedGroup?.();
    } catch {
      // fall through
    }
  } else if (typeof panelApi?.exitMaximized === 'function') {
    try {
      panelApi.exitMaximized();
    } catch {
      // ignore
    }
  }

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
