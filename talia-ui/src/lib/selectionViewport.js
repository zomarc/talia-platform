/**
 * Framework selection viewport: activate + select is one gesture.
 * Local in-panel clicks keep scroll; external link/follow may scroll-reveal once.
 */

/** Aligned with activateDockviewPanel JUST_ACTIVATED_MS. */
export const LOCAL_SELECTION_GESTURE_MS = 400;

const localGesturesByPanel = new Map();
const pendingExternalByPanel = new Map();

const normalizePanelId = (panelInstanceId) => {
  if (panelInstanceId == null) return null;
  const id = String(panelInstanceId).trim();
  return id || null;
};

/**
 * Mark a short-lived local selection gesture so force-reveal / data-refresh
 * paths cannot yank the viewport mid-click.
 */
export const markLocalSelectionGesture = (
  panelInstanceId,
  now = Date.now(),
  ttlMs = LOCAL_SELECTION_GESTURE_MS,
) => {
  const id = normalizePanelId(panelInstanceId);
  if (!id) return;
  localGesturesByPanel.set(id, now + Math.max(0, Number(ttlMs) || 0));
};

export const isLocalSelectionGesture = (panelInstanceId, now = Date.now()) => {
  const id = normalizePanelId(panelInstanceId);
  if (!id) return false;
  const expiresAt = localGesturesByPanel.get(id);
  if (expiresAt == null) return false;
  if (expiresAt <= now) {
    localGesturesByPanel.delete(id);
    return false;
  }
  return true;
};

export const beginExternalSelectionReveal = (panelInstanceId, detail = true) => {
  const id = normalizePanelId(panelInstanceId);
  if (!id) return;
  pendingExternalByPanel.set(id, detail == null ? true : detail);
};

export const clearExternalSelectionReveal = (panelInstanceId) => {
  const id = normalizePanelId(panelInstanceId);
  if (!id) return;
  pendingExternalByPanel.delete(id);
};

export const hasPendingExternalReveal = (panelInstanceId) => {
  const id = normalizePanelId(panelInstanceId);
  if (!id) return false;
  return pendingExternalByPanel.has(id);
};

export const getPendingExternalReveal = (panelInstanceId) => {
  const id = normalizePanelId(panelInstanceId);
  if (!id) return null;
  return pendingExternalByPanel.has(id) ? pendingExternalByPanel.get(id) : null;
};

/**
 * Scroll-reveal only for external Link / pending hydrate — never during a
 * local selection gesture (forceReveal is ignored while local is active).
 */
export const shouldScrollRevealSelection = ({
  pendingExternal = null,
  forceReveal = false,
  localGestureActive = false,
  panelInstanceId = null,
  now = Date.now(),
} = {}) => {
  const localActive = Boolean(localGestureActive)
    || isLocalSelectionGesture(panelInstanceId, now);
  if (localActive) return false;
  if (forceReveal) return true;
  if (pendingExternal) return true;
  return hasPendingExternalReveal(panelInstanceId);
};

/**
 * Scroll a Tabulator row into view. `rowOrMatcher` may be a Tabulator row or
 * a predicate `(rowData, row) => boolean`.
 */
export const scrollTabulatorRowIntoView = (
  table,
  rowOrMatcher,
  { position = 'center' } = {},
) => {
  if (!table || rowOrMatcher == null) return false;
  let match = null;
  if (typeof rowOrMatcher === 'function') {
    const rows = typeof table.getRows === 'function' ? (table.getRows() || []) : [];
    match = rows.find((row) => {
      try {
        return rowOrMatcher(row?.getData?.() || {}, row);
      } catch {
        return false;
      }
    }) || null;
    if (!match && typeof table.getData === 'function') {
      const data = table.getData() || [];
      const idx = data.findIndex((rowData) => {
        try {
          return rowOrMatcher(rowData || {}, null);
        } catch {
          return false;
        }
      });
      if (idx >= 0) {
        try {
          table.scrollToRow?.(idx, position, false);
          return true;
        } catch {
          return false;
        }
      }
    }
  } else {
    match = rowOrMatcher;
  }
  if (!match) return false;
  const revealDom = () => {
    try {
      match.getElement?.()?.scrollIntoView?.({ block: position, inline: 'nearest' });
    } catch {
      /* noop */
    }
  };
  try {
    if (typeof match.scrollTo === 'function') {
      Promise.resolve(match.scrollTo(position, false)).then(revealDom).catch(revealDom);
    } else if (typeof table.scrollToRow === 'function') {
      Promise.resolve(table.scrollToRow(match, position, false)).then(revealDom).catch(revealDom);
    } else {
      revealDom();
    }
  } catch {
    revealDom();
  }
  return true;
};

/**
 * After Tabulator replaceData: either scroll-reveal (external) or restore
 * remembered scroll + re-highlight (local / activate).
 */
export const afterSelectionDataRefresh = ({
  scrollSnapshot = null,
  shouldReveal = false,
  revealFn = null,
  highlightFn = null,
  restoreScrollFn = null,
} = {}) => {
  if (shouldReveal) {
    revealFn?.();
    return 'reveal';
  }
  highlightFn?.();
  if (typeof restoreScrollFn === 'function') {
    restoreScrollFn(scrollSnapshot);
  }
  return 'restore';
};

/** Test / remount helper — clears module maps. */
export const __resetSelectionViewport = () => {
  localGesturesByPanel.clear();
  pendingExternalByPanel.clear();
};
