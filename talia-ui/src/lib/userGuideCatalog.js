/**
 * Per-report user guides — editable Markdown under src/user-guides/<panelId>.md.
 * When a file is missing, build a short plain-language fallback from the registry.
 */

const guideModules = typeof import.meta.glob === 'function'
  ? import.meta.glob('../user-guides/*.md', {
    query: '?raw',
    import: 'default',
    eager: true,
  })
  : {};

const guidesByPanelId = (() => {
  const map = Object.create(null);
  Object.entries(guideModules || {}).forEach(([path, raw]) => {
    const match = /\/([^/]+)\.md$/i.exec(path);
    if (!match) return;
    const body = String(raw || '').trim();
    if (body) map[match[1]] = body;
  });
  return map;
})();

const cleanSentence = (value) => String(value || '')
  .replace(/\s+/g, ' ')
  .trim();

/**
 * Auto fallback when no .md exists yet — not technical; just orientation.
 * @param {{ title?: string, description?: string }} [meta]
 */
export function buildUserGuideFallback(meta = {}) {
  const title = cleanSentence(meta.title) || 'This report';
  const description = cleanSentence(meta.description);
  const lines = [
    `## What this is`,
    '',
    description
      ? `${title} — ${description.replace(/\.$/, '')}.`
      : `${title} helps you review the information on this panel.`,
    '',
    `## How to use it`,
    '',
    `1. Open the report from the sidebar.`,
    `2. Use the header filters and any controls on the panel to narrow what you see.`,
    `3. Click a row or item when you want linked reports to follow the same selection.`,
    '',
    `## Tips`,
    '',
    `- Turn this guide off anytime under **Views → User guide**.`,
    `- For deeper data lineage, use **Views → Provenance** (when available).`,
  ];
  return lines.join('\n');
}

/**
 * @param {string} panelId
 * @param {{ title?: string, description?: string }|null} [registryEntry]
 * @returns {{ markdown: string, source: 'file'|'fallback' }}
 */
export function resolveUserGuide(panelId, registryEntry = null) {
  const id = String(panelId || '').trim();
  const fromFile = id ? guidesByPanelId[id] : '';
  if (fromFile) {
    return { markdown: fromFile, source: 'file' };
  }
  return {
    markdown: buildUserGuideFallback(registryEntry || {}),
    source: 'fallback',
  };
}

export function listUserGuidePanelIds() {
  return Object.keys(guidesByPanelId).sort((a, b) => a.localeCompare(b));
}
