import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildColumnTableCandidates,
} from './dataLineageColumns.js';
import {
  buildDiffOrientationRows,
  buildHaveOrientationRows,
  buildNeedOrientationRows,
  buildNeedContractsMarkdown,
  buildNeedExportRows,
  buildRemapExportRows,
  NEED_EXPORT_COLUMNS,
} from './dataLineageDiff.js';

test('buildColumnTableCandidates keeps multiple tables for the same field', () => {
  const index = buildColumnTableCandidates({
    panelTables: ['reservation', 'master_sail'],
    panelTableColumns: {
      reservation: ['sail_code'],
      master_sail: ['sail_code'],
    },
    syncTableColumns: {
      reservation: ['Sail_Code'],
      master_sail: ['Sail_Code'],
    },
  });
  const hits = index.get('sail_code') || [];
  const tables = new Set(hits.map((h) => h.table));
  assert.ok(tables.has('reservation'));
  assert.ok(tables.has('master_sail'));
  assert.ok(hits.length >= 2);
});

test('diff marks multi_source when Have has two Synapse feeds', () => {
  const fieldRows = [{
    field: 'group_id',
    provenance: 'multi (2)',
    usageCount: 10,
    candidates: [
      { table: 'reservation', synapseSource: 'stg.RES_HEADER', source: 'sync-config' },
      { table: 'sw_etl_group', synapseSource: 'stg.SW_ETL_GROUPS', source: 'sync-config' },
    ],
    taliaTables: ['reservation', 'sw_etl_group'],
    synapseSources: ['stg.RES_HEADER', 'stg.SW_ETL_GROUPS'],
    components: [{ componentKey: 'GroupsExplorer', panelId: 'groups-explorer', title: 'Groups Explorer', openCount: 5 }],
  }];
  const diffs = buildDiffOrientationRows({
    fieldRows,
    wave: 'first',
    includeAligned: true,
  });
  const row = diffs.find((d) => d.conceptId === 'book.group_id');
  assert.ok(row);
  assert.equal(row.status, 'multi_source');
  assert.match(row.action, /Validate preferred/i);
});

test('diff marks unmapped override-style holdDate with no table candidates', () => {
  const fieldRows = [{
    field: 'holdDate',
    provenance: 'override',
    usageCount: 100,
    candidates: [],
    taliaTables: [],
    synapseSources: [],
    components: [
      { componentKey: 'MrRetrospect', panelId: 'mr-retrospect', title: 'MR Retrospect', openCount: 50 },
      { componentKey: 'HistoricMrPath', panelId: 'historic-mr-path', title: 'Historic MR path', openCount: 40 },
    ],
  }];
  const diffs = buildDiffOrientationRows({ fieldRows, wave: 'first' });
  const row = diffs.find((d) => d.conceptId === 'mr.hold_date');
  assert.ok(row);
  assert.equal(row.status, 'unmapped');
  assert.ok(row.matchedFields.includes('holdDate'));
});

test('diff marks missing when required concept never appears in Have', () => {
  const diffs = buildDiffOrientationRows({ fieldRows: [], wave: 'first' });
  const feed = diffs.find((d) => d.conceptId === 'mr.feed_through');
  assert.ok(feed);
  assert.ok(feed.status === 'missing' || feed.status === 'unmapped');
});

test('need client pack rows and export exclude Key panels', () => {
  const need = buildNeedOrientationRows({ wave: 'client' });
  assert.ok(need.length > 5);
  assert.equal(need[0].kind, 'need');
  assert.ok('frequencyLabel' in need[0]);
  assert.ok('reason' in need[0]);
  assert.ok('modellingPriorityLabel' in need[0]);
  assert.ok('pointInTimeSourceLabel' in need[0]);
  assert.ok(need.some((r) => r.wave === 'seed'));

  const holdNeed = need.find((r) => r.conceptId === 'mr.hold_date');
  assert.ok(holdNeed?.needsPointInTime);
  assert.equal(holdNeed.modellingPriority, 'critical');
  assert.match(String(holdNeed.pointInTimeSourceLabel || ''), /SW_ETL_GROUP_HEADER/i);

  const have = buildHaveOrientationRows({
    fieldRows: [{
      field: 'sail_code',
      candidates: [{ table: 'master_sail', synapseSource: 'dwh.Dim_Master_Sail', source: 'sync-config' }],
      components: [],
      usageCount: 1,
    }],
    firstWaveOnly: true,
  });
  assert.ok(have.some((r) => r.field === 'sail_code'));

  const diffs = buildDiffOrientationRows({
    fieldRows: [{
      field: 'sail_code',
      candidates: [{ table: 'master_sail', synapseSource: 'dwh.Dim_Master_Sail', source: 'sync-config' }],
      taliaTables: ['master_sail'],
      synapseSources: ['dwh.Dim_Master_Sail'],
      components: [],
      usageCount: 1,
    }],
    wave: 'first',
  });
  const holdDiff = diffs.find((d) => d.conceptId === 'mr.hold_date');
  assert.ok(holdDiff?.needsPointInTime);
  assert.ok(holdDiff.pointInTimeSourceLabel);

  const needPack = buildNeedExportRows(need);
  assert.ok(needPack.length);
  assert.ok(needPack[0].concept);
  assert.ok('frequency' in needPack[0]);
  assert.ok('reason' in needPack[0]);
  assert.ok('modelling_priority' in needPack[0]);
  assert.equal('key_panels' in needPack[0], false);
  assert.ok(NEED_EXPORT_COLUMNS.every((col) => col.field !== 'key_panels'));

  const remap = buildRemapExportRows(diffs);
  assert.ok('key_panels' in remap[0]);

  const md = buildNeedContractsMarkdown({ wave: 'client', generatedAt: '2026-12-08' });
  assert.match(md, /data-access Need recommendation/i);
  assert.match(md, /Modelling priority/);
  assert.match(md, /Frequency/);
  assert.match(md, /Reason:/);
  assert.doesNotMatch(md, /Key panel/i);
  assert.match(md, /sailing_identity|sail_code/);
  assert.match(md, /Point-in-time source/);
});
