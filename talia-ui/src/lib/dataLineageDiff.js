/**
 * Need ↔ Have diff for Data Lineage remapping.
 */

import { normalizeFieldKey } from './dataLineageColumns.js';
import {
  DATA_LINEAGE_NEED_CONCEPTS,
  formatAccuracyNeedLabel,
  formatFrequencyLabel,
  formatModellingPriorityLabel,
  formatPointInTimeKeyLabel,
  formatPointInTimeSourceLabel,
  formatTemporalLabel,
  listNeedConcepts,
  needConceptMatchKeys,
  needsPointInTime,
} from './dataLineageNeedCatalog.js';

export const DIFF_STATUSES = Object.freeze([
  { id: 'aligned', label: 'Aligned' },
  { id: 'multi_source', label: 'Multi-source' },
  { id: 'alias_conflict', label: 'Alias conflict' },
  { id: 'unmapped', label: 'Unmapped' },
  { id: 'missing', label: 'Missing' },
  { id: 'superseded', label: 'Superseded' },
]);

export const DIFF_STATUS_LABEL = Object.freeze(
  Object.fromEntries(DIFF_STATUSES.map((row) => [row.id, row.label]))
);

const ACTION_FOR_STATUS = Object.freeze({
  aligned: 'No action — preferred source is in use.',
  multi_source: 'Validate preferred Synapse object; retire duplicate feeds for this concept.',
  alias_conflict: 'Standardise on one field name upstream (or document the alias map).',
  unmapped: 'Provide a verified source column, or confirm this is Talia-computed only.',
  missing: 'Add the preferred source column so Talia can consume it.',
  superseded: 'Stop or fix the non-preferred source; cut over to the preferred feed.',
});

/**
 * Index Have field rows by normalized field key.
 * @param {Array<object>} fieldRows from buildFieldOrientationRows
 */
export function indexHaveFieldsByKey(fieldRows = []) {
  const map = new Map();
  (fieldRows || []).forEach((row) => {
    const key = normalizeFieldKey(row?.field);
    if (!key) return;
    const list = map.get(key) || [];
    list.push(row);
    map.set(key, list);
  });
  return map;
}

const unique = (values) => [...new Set((values || []).filter(Boolean))];

const isComputedPreferred = (preferredSources = []) => (
  (preferredSources || []).some((src) => /computed in talia|not a synapse/i.test(String(src || '')))
);

const preferredHit = (candidate, preferredSources = [], preferredTables = []) => {
  const synapse = String(candidate?.synapseSource || '').trim();
  const table = String(candidate?.table || '').trim().toLowerCase();
  if (preferredTables.some((t) => String(t).toLowerCase() === table)) return true;
  if (!synapse) return false;
  return preferredSources.some((pref) => {
    const p = String(pref || '').trim();
    if (!p || /computed in talia|not a synapse|when validated|derived server/i.test(p)) return false;
    return synapse === p || synapse.startsWith(p) || p.includes(synapse);
  });
};

/**
 * Build Need-orientation rows (client data-access recommendation).
 * Default wave `client` = first + seed.
 */
export function buildNeedOrientationRows({
  concepts = DATA_LINEAGE_NEED_CONCEPTS,
  wave = 'client',
} = {}) {
  const list = wave ? listNeedConcepts({ wave }) : [...(concepts || [])];
  const priorityRank = { critical: 0, high: 1, standard: 2 };
  const rows = list.map((concept) => ({
    id: `need:${concept.conceptId}`,
    kind: 'need',
    conceptId: concept.conceptId,
    domain: concept.domain,
    field: concept.taliaName,
    title: concept.taliaName,
    label: concept.taliaName,
    aliases: concept.aliases || [],
    aliasesLabel: (concept.aliases || []).join(', ') || '—',
    required: concept.required !== false,
    preferredSources: concept.preferredSources || [],
    preferredSourcesLabel: (concept.preferredSources || []).join(' · ') || '—',
    preferredTables: concept.preferredTables || [],
    grain: concept.grain || '—',
    temporal: concept.temporal || 'current',
    temporalLabel: formatTemporalLabel(concept),
    needsPointInTime: needsPointInTime(concept),
    pointInTimeSource: concept.pointInTimeSource || null,
    pointInTimeSourceLabel: formatPointInTimeSourceLabel(concept),
    pointInTimeKey: concept.pointInTimeKey || null,
    pointInTimeKeyLabel: formatPointInTimeKeyLabel(concept),
    reason: concept.reason || '',
    frequency: concept.frequency || null,
    frequencyLabel: formatFrequencyLabel(concept),
    frequencyNotes: concept.frequencyNotes || '',
    modellingPriority: concept.modellingPriority || 'standard',
    modellingPriorityLabel: formatModellingPriorityLabel(concept),
    accuracyNeed: concept.accuracyNeed || null,
    accuracyNeedLabel: formatAccuracyNeedLabel(concept),
    notes: concept.notes || '',
    wave: concept.wave || 'first',
    sourceLabel: (concept.preferredSources || [])[0] || '—',
    tableNames: (concept.preferredTables || []).join(', ') || '—',
    provenance: concept.required === false ? 'optional' : 'required',
    usageCount: 0,
    componentCount: 0,
    topComponents: '',
  }));
  rows.sort((a, b) => (
    (priorityRank[a.modellingPriority] ?? 9) - (priorityRank[b.modellingPriority] ?? 9)
    || String(a.domain).localeCompare(String(b.domain))
    || String(a.field).localeCompare(String(b.field))
  ));
  return rows;
}

/**
 * Have rows for remapping — field rows that touch first-wave concepts or Key panels.
 * Keeps multi-candidate lists from buildFieldOrientationRows.
 */
export function buildHaveOrientationRows({
  fieldRows = [],
  concepts = null,
  keySet = null,
  firstWaveOnly = true,
} = {}) {
  const needList = concepts || listNeedConcepts({ wave: firstWaveOnly ? 'first' : null });
  const needKeys = new Set();
  needList.forEach((concept) => {
    needConceptMatchKeys(concept).forEach((k) => needKeys.add(normalizeFieldKey(k)));
  });

  return (fieldRows || [])
    .filter((row) => {
      const key = normalizeFieldKey(row?.field);
      if (needKeys.has(key)) return true;
      if (!keySet || !(keySet instanceof Set) || keySet.size === 0) return false;
      return (row.components || []).some((c) => (
        keySet.has(c.componentKey) || keySet.has(c.panelId)
      ));
    })
    .map((row) => ({
      ...row,
      id: `have:${normalizeFieldKey(row.field) || row.field}`,
      kind: 'have',
      title: row.label || row.field,
      candidatesLabel: (row.candidates || [])
        .map((c) => c.synapseSource || c.table)
        .filter(Boolean)
        .join(', ') || row.sourceLabel || '—',
      candidateCount: (row.candidates || []).length,
    }));
}

/**
 * Diff Need concepts against Have field candidates.
 */
export function buildDiffOrientationRows({
  concepts = null,
  fieldRows = [],
  keySet = null,
  wave = 'first',
  includeAligned = true,
} = {}) {
  const needList = concepts || listNeedConcepts({ wave });
  const haveByKey = indexHaveFieldsByKey(fieldRows);
  const rows = [];

  needList.forEach((concept) => {
    const matchKeys = needConceptMatchKeys(concept).map(normalizeFieldKey);
    const matchedFields = [];
    const matchedNames = new Set();
    matchKeys.forEach((key) => {
      (haveByKey.get(key) || []).forEach((row) => {
        matchedFields.push(row);
        matchedNames.add(row.field);
      });
    });

    const candidates = [];
    matchedFields.forEach((row) => {
      (row.candidates || []).forEach((c) => candidates.push({ ...c, field: row.field }));
      if (!(row.candidates || []).length) {
        candidates.push({
          table: (row.taliaTables || [])[0] || null,
          synapseSource: (row.synapseSources || [])[0] || null,
          source: row.provenance || 'unmapped',
          field: row.field,
        });
      }
    });

    const components = [];
    const seenPanel = new Set();
    let usageCount = 0;
    matchedFields.forEach((row) => {
      usageCount += Number(row.usageCount) || 0;
      (row.components || []).forEach((c) => {
        const id = c.componentKey || c.panelId;
        if (!id || seenPanel.has(id)) return;
        seenPanel.add(id);
        components.push(c);
      });
    });

    const keyConsumers = keySet instanceof Set && keySet.size
      ? components.filter((c) => keySet.has(c.componentKey) || keySet.has(c.panelId))
      : components;

    const preferredSources = concept.preferredSources || [];
    const preferredTables = concept.preferredTables || [];
    const computedOnly = isComputedPreferred(preferredSources);
    const distinctSynapses = unique(candidates.map((c) => c.synapseSource).filter(Boolean));
    const distinctTables = unique(candidates.map((c) => c.table).filter(Boolean));
    const fieldNameSet = [...matchedNames];
    const hasAliasSpread = fieldNameSet.length > 1;
    const anyPreferred = candidates.some((c) => preferredHit(c, preferredSources, preferredTables));
    const onlyNonPreferred = candidates.length > 0 && !anyPreferred && !computedOnly
      && preferredSources.some((s) => !/computed|derived|when validated/i.test(String(s)));

    let status = 'missing';
    if (!matchedFields.length) {
      status = computedOnly ? 'unmapped' : 'missing';
      // Computed Talia fields with no warehouse column still show as unmapped when UI uses them…
      // If concept is computed-only and never appears in Have, treat as missing only if required.
      if (computedOnly && concept.required !== false) status = 'unmapped';
    } else if (candidates.every((c) => !c.table && !c.synapseSource)
      || matchedFields.every((r) => r.provenance === 'override' || r.provenance === 'tabulator' || r.provenance === 'unmapped')) {
      const hasRealCandidate = candidates.some((c) => c.table || c.synapseSource);
      if (!hasRealCandidate) status = 'unmapped';
      else if (distinctSynapses.length > 1 || distinctTables.length > 1) status = 'multi_source';
      else if (hasAliasSpread) status = 'alias_conflict';
      else if (onlyNonPreferred) status = 'superseded';
      else status = anyPreferred || computedOnly ? 'aligned' : 'unmapped';
    } else if (distinctSynapses.length > 1 || distinctTables.length > 1) {
      status = 'multi_source';
    } else if (hasAliasSpread) {
      status = 'alias_conflict';
    } else if (onlyNonPreferred) {
      status = 'superseded';
    } else {
      status = 'aligned';
    }

    if (!includeAligned && status === 'aligned') return;

    rows.push({
      id: `diff:${concept.conceptId}`,
      kind: 'diff',
      conceptId: concept.conceptId,
      domain: concept.domain,
      field: concept.taliaName,
      title: concept.taliaName,
      label: concept.taliaName,
      status,
      statusLabel: DIFF_STATUS_LABEL[status] || status,
      required: concept.required !== false,
      preferredSources,
      preferredSourcesLabel: preferredSources.join(' · ') || '—',
      preferredTables,
      currentSources: distinctSynapses,
      currentSourcesLabel: distinctSynapses.join(', ') || (distinctTables.join(', ') || '—'),
      currentTables: distinctTables,
      aliases: concept.aliases || [],
      aliasesLabel: (concept.aliases || []).join(', ') || '—',
      matchedFields: fieldNameSet,
      matchedFieldsLabel: fieldNameSet.join(', ') || '—',
      candidates,
      grain: concept.grain || '—',
      temporal: concept.temporal || 'current',
      temporalLabel: formatTemporalLabel(concept),
      needsPointInTime: needsPointInTime(concept),
      pointInTimeSource: concept.pointInTimeSource || null,
      pointInTimeSourceLabel: formatPointInTimeSourceLabel(concept),
      pointInTimeKey: concept.pointInTimeKey || null,
      pointInTimeKeyLabel: formatPointInTimeKeyLabel(concept),
      notes: concept.notes || '',
      action: ACTION_FOR_STATUS[status] || '',
      components: keyConsumers.length ? keyConsumers : components,
      topComponents: (keyConsumers.length ? keyConsumers : components)
        .slice(0, 3)
        .map((c) => c.title)
        .join(', '),
      componentCount: (keyConsumers.length ? keyConsumers : components).length,
      usageCount,
      sourceLabel: preferredSources[0] || '—',
      tableNames: preferredTables.join(', ') || distinctTables.join(', ') || '—',
      provenance: status,
      wave: concept.wave || 'first',
    });
  });

  const order = {
    missing: 0,
    unmapped: 1,
    multi_source: 2,
    alias_conflict: 3,
    superseded: 4,
    aligned: 5,
  };
  rows.sort((a, b) => (
    (order[a.status] ?? 9) - (order[b.status] ?? 9)
    || String(a.domain).localeCompare(String(b.domain))
    || String(a.field).localeCompare(String(b.field))
  ));
  return rows;
}

/**
 * CSV-oriented remapping pack rows from Diff orientation (internal).
 */
export function buildRemapExportRows(diffRows = []) {
  return (diffRows || []).map((row) => ({
    concept: row.conceptId || row.field,
    domain: row.domain || '',
    status: row.statusLabel || row.status || '',
    preferred_source: row.preferredSourcesLabel || '',
    current_sources: row.currentSourcesLabel || '',
    aliases: row.aliasesLabel || '',
    matched_fields: row.matchedFieldsLabel || '',
    key_panels: row.topComponents || '',
    grain: row.grain || '',
    temporal: row.temporalLabel || row.temporal || '',
    point_in_time_needed: row.needsPointInTime ? 'yes' : 'no',
    point_in_time_source: row.pointInTimeSourceLabel || '',
    point_in_time_key: row.pointInTimeKeyLabel || '',
    action: row.action || '',
    notes: row.notes || '',
  }));
}

export const REMAP_EXPORT_COLUMNS = [
  { field: 'concept', title: 'Concept' },
  { field: 'domain', title: 'Domain' },
  { field: 'status', title: 'Status' },
  { field: 'preferred_source', title: 'Preferred source' },
  { field: 'current_sources', title: 'Current sources' },
  { field: 'aliases', title: 'Aliases' },
  { field: 'matched_fields', title: 'Matched fields' },
  { field: 'key_panels', title: 'Key panels' },
  { field: 'grain', title: 'Grain' },
  { field: 'temporal', title: 'Temporal' },
  { field: 'point_in_time_needed', title: 'Point-in-time needed' },
  { field: 'point_in_time_source', title: 'Point-in-time source' },
  { field: 'point_in_time_key', title: 'As-of / event key' },
  { field: 'action', title: 'Client action' },
  { field: 'notes', title: 'Notes' },
];

/**
 * Client Need pack CSV rows — no Key panels / component usage.
 */
export function buildNeedExportRows(needRows = []) {
  return (needRows || []).map((row) => ({
    concept: row.conceptId || row.field,
    name: row.field || row.taliaName || '',
    domain: row.domain || '',
    grain: row.grain || '',
    preferred_source: row.preferredSourcesLabel
      || (row.preferredSources || []).join(' · ')
      || '',
    frequency: row.frequencyLabel || row.frequency || '',
    frequency_notes: row.frequencyNotes || '',
    reason: row.reason || '',
    modelling_priority: row.modellingPriorityLabel || row.modellingPriority || '',
    accuracy_need: row.accuracyNeedLabel || row.accuracyNeed || '',
    temporal: row.temporalLabel || row.temporal || '',
    point_in_time_source: row.pointInTimeSourceLabel || row.pointInTimeSource || '',
    point_in_time_key: row.pointInTimeKeyLabel || row.pointInTimeKey || '',
    aliases: row.aliasesLabel || (row.aliases || []).join(', ') || '',
    required: row.required === false ? 'no' : 'yes',
    notes: row.notes || '',
  }));
}

export const NEED_EXPORT_COLUMNS = [
  { field: 'concept', title: 'Concept' },
  { field: 'name', title: 'Name' },
  { field: 'domain', title: 'Domain' },
  { field: 'grain', title: 'Grain' },
  { field: 'preferred_source', title: 'Preferred source' },
  { field: 'frequency', title: 'Frequency' },
  { field: 'frequency_notes', title: 'Frequency notes' },
  { field: 'reason', title: 'Reason' },
  { field: 'modelling_priority', title: 'Modelling priority' },
  { field: 'accuracy_need', title: 'Accuracy need' },
  { field: 'temporal', title: 'Temporal' },
  { field: 'point_in_time_source', title: 'Point-in-time source' },
  { field: 'point_in_time_key', title: 'As-of / event key' },
  { field: 'aliases', title: 'Aliases' },
  { field: 'required', title: 'Required' },
  { field: 'notes', title: 'Notes' },
];

/**
 * Markdown Need brief for Celestyal data engineers (client pack).
 */
export function buildNeedContractsMarkdown({
  concepts = null,
  wave = 'client',
  generatedAt = null,
} = {}) {
  const list = concepts || listNeedConcepts({ wave });
  const byDomain = new Map();
  list.forEach((c) => {
    const key = c.domain || 'other';
    if (!byDomain.has(key)) byDomain.set(key, []);
    byDomain.get(key).push(c);
  });

  const lines = [
    '# Talia data-access Need recommendation',
    '',
    'Technical ask for Celestyal data engineers building a more robust backend access point.',
    'Each concept: preferred feed, access frequency, reason, and modelling priority.',
    'This is first-wave + seed modelling domains — not the full Celestyal estate.',
    'Component usage is intentionally omitted; see Data Lineage Diff for remapping conflicts.',
    generatedAt ? `Catalog build: ${generatedAt}` : '',
    '',
  ].filter(Boolean);

  [...byDomain.entries()].sort((a, b) => a[0].localeCompare(b[0])).forEach(([domain, rows]) => {
    lines.push(`## ${domain}`);
    lines.push('');
    rows.forEach((c) => {
      lines.push(`### ${c.taliaName} (\`${c.conceptId}\`)`);
      lines.push(`- Reason: ${c.reason || '—'}`);
      lines.push(`- Frequency: ${formatFrequencyLabel(c)}`);
      if (c.frequencyNotes) lines.push(`- Frequency notes: ${c.frequencyNotes}`);
      lines.push(`- Modelling priority: ${formatModellingPriorityLabel(c)}`);
      lines.push(`- Accuracy need: ${formatAccuracyNeedLabel(c)}`);
      lines.push(`- Grain: ${c.grain || '—'}`);
      lines.push(`- Temporal: ${formatTemporalLabel(c)}`);
      lines.push(`- Point-in-time needed: ${needsPointInTime(c) ? 'yes' : 'no'}`);
      lines.push(`- Point-in-time source: ${formatPointInTimeSourceLabel(c)}`);
      lines.push(`- As-of / event key: ${formatPointInTimeKeyLabel(c)}`);
      lines.push(`- Required: ${c.required === false ? 'no' : 'yes'}`);
      lines.push(`- Preferred sources: ${(c.preferredSources || []).join(', ') || '—'}`);
      lines.push(`- Preferred tables: ${(c.preferredTables || []).join(', ') || '—'}`);
      lines.push(`- Aliases: ${(c.aliases || []).join(', ') || '—'}`);
      if (c.notes) lines.push(`- Notes: ${c.notes}`);
      lines.push('');
    });
  });

  return `${lines.join('\n').trim()}\n`;
}

export default buildDiffOrientationRows;
