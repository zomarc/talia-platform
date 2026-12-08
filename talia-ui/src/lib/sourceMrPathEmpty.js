/**
 * Empty / unavailable copy for sourceMrPath panels.
 * Distinguishes a missing extract from a ship/date window with no sailed outcomes.
 */

export const resolveSourceMrPathEmptyState = (path, {
  shipCode = null,
  dateFrom = null,
  dateTo = null,
} = {}) => {
  if (!path) {
    return {
      empty: true,
      title: 'Source MR extract unavailable',
      message: 'The source MR extract could not be loaded. Retry, or sync SW_ETL group data if this persists.',
    };
  }

  if (!path.feedThrough) {
    return {
      empty: true,
      title: 'Source MR extract not synced',
      message: 'No group change feed is available yet. Sync SW_ETL group / group header data, then retry.',
    };
  }

  const inWindow = path.unfilteredSailedCount
    ?? path.sailedGroupCount
    ?? (Array.isArray(path.groups) ? path.groups.length : 0)
    ?? 0;

  if (Number(inWindow) === 0) {
    const scopeBits = [];
    if (shipCode) scopeBits.push(`ship ${String(shipCode).trim().toUpperCase()}`);
    if (dateFrom || dateTo) {
      scopeBits.push(`dates ${dateFrom || '…'} → ${dateTo || '…'}`);
    }
    const scope = scopeBits.length ? ` for ${scopeBits.join(', ')}` : '';
    return {
      empty: true,
      title: 'No sailed groups in this window',
      message: `MR path outcomes only cover sailings on or before the extract feed-through (${path.feedThrough})${scope}. Pick an earlier sailing, widen the dates, or clear the sail filter.`,
    };
  }

  return { empty: false, title: null, message: null };
};
