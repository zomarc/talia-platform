/**
 * Sidebar “Open…” search — token match for focuses and reports.
 */

const COMMAND_PREFIXES = new Set(['open', 'show', 'find', 'go', 'launch']);

export function normalizeSidebarQuery(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/** Split into tokens; drop a leading open/show/find command word. */
export function sidebarQueryTokens(raw) {
  const normalized = normalizeSidebarQuery(raw);
  if (!normalized) return [];
  const parts = normalized.split(' ').filter(Boolean);
  if (parts.length > 1 && COMMAND_PREFIXES.has(parts[0])) {
    return parts.slice(1);
  }
  return parts;
}

export function buildSearchHaystack(...parts) {
  return parts
    .flatMap((part) => {
      if (part == null) return [];
      if (Array.isArray(part)) return part;
      return [part];
    })
    .map((part) => String(part).toLowerCase())
    .join(' ');
}

export function matchesSidebarTokens(haystack, tokens) {
  if (!tokens.length) return true;
  const text = String(haystack || '').toLowerCase();
  return tokens.every((token) => text.includes(token));
}

export function focusMatchesQuery(focus, query) {
  const tokens = sidebarQueryTokens(query);
  if (!tokens.length) return true;
  const haystack = buildSearchHaystack(
    focus?.name,
    focus?.description,
    focus?.type,
    focus?.id,
    focus?.taliaFocusId
  );
  return matchesSidebarTokens(haystack, tokens);
}

export function reportMatchesQuery(report, query) {
  const tokens = sidebarQueryTokens(query);
  if (!tokens.length) return true;
  const haystack = buildSearchHaystack(
    report?.label,
    report?.title,
    report?.category,
    report?.panelId,
    report?.id,
    report?.tip,
    // panelId tokens: mr02-peer-match → mr02 peer match
    String(report?.panelId || '').replace(/[-_]+/g, ' ')
  );
  return matchesSidebarTokens(haystack, tokens);
}

export function filterFocusesByQuery(focuses, query) {
  const list = Array.isArray(focuses) ? focuses : [];
  const tokens = sidebarQueryTokens(query);
  if (!tokens.length) return list;
  return list.filter((focus) => focusMatchesQuery(focus, query));
}

export function filterReportsByQuery(reports, query) {
  const list = Array.isArray(reports) ? reports : [];
  const tokens = sidebarQueryTokens(query);
  if (!tokens.length) return list;
  return list.filter((report) => reportMatchesQuery(report, query));
}
