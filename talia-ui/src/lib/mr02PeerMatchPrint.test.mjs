import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildMr02PeerMatchExport,
  buildMr02PeerMatchExportRows,
  buildMr02PeerMatchMarkdown,
  MR02_PEER_MATCH_EXPORT_COLUMNS,
} from './mr02PeerMatchPrint.js';
import { payloadFromReport, rowsToCsv } from './panelDataExport.js';

test('export rows always include rates and ladder for CSV', () => {
  const rows = buildMr02PeerMatchExportRows({
    subtitle: 'Sailing CD07261212',
    observationMode: 'historic',
    selectedDtd: 90,
    target: {
      groupId: '59055',
      sailDate: '2026-09-28',
      status: 'BK',
      requested: 6,
      named: 0,
      sourceMr: 0.4,
      asOfDate: '2026-06-30',
    },
    viewModel: {
      priorPr: 0.5,
      forwardMr: 0.5,
      ladder: { matchLevel: null, sampleSize: 0, reasons: ['Level 1 · Full match: 0 IDs (< 4) → continue'] },
      ladderReasons: [
        'No peer path-day series loaded for this observation',
        'Level 1 · Full match: 0 IDs (< 4) → continue',
      ],
      scored: { expectedGuests: 3, sourceExpectedGuests: 2, reasons: ['Provisional prior 50%'] },
      peerRows: [],
      keys: { dtdBand: 4, departurePeriod: 5, sizeBand: 1, exactSize: 6 },
      bands: {
        active: { dtdBand: 4, departurePeriod: 5, sizeBand: 1 },
        dtdBands: [
          { band: 3, label: '60–89', active: false },
          { band: 4, label: '90–119', active: true },
        ],
        departurePeriods: [
          { band: 5, label: 'September – 15 November', active: true },
        ],
        sizeBands: [
          { band: 1, label: '0–8', active: true },
        ],
      },
      priority: { level: 'LOW', reasons: ['Within monitoring thresholds'] },
    },
  });
  assert.ok(rows.length > 5);
  assert.ok(rows.some((row) => row.section === 'Rates' && row.item === 'Prior PR%'));
  assert.ok(rows.some((row) => row.section === 'Ladder'));
  assert.ok(rows.some((row) => row.section === 'Client bands · DTD' && String(row.detail).includes('ACTIVE')));
  assert.ok(rows.some((row) => row.section === 'Client bands' && row.item === 'Active DTD band'));
  assert.equal(MR02_PEER_MATCH_EXPORT_COLUMNS.length, 3);

  const csv = rowsToCsv(MR02_PEER_MATCH_EXPORT_COLUMNS, rows);
  assert.match(csv, /Prior PR%/);
  assert.match(csv, /Ladder/);
  assert.match(csv, /Client bands/);
  assert.match(csv, /90–119/);
});

test('payloadFromReport supplies html + columns + rows for dock export', () => {
  const exportModel = {
    subtitle: 'Test sailing',
    selectedDtd: 90,
    target: { groupId: '1', requested: 10, named: 0, sourceMr: 0.5 },
    viewModel: {
      priorPr: 0.55,
      forwardMr: 0.55,
      ladderReasons: ['Level 3 · Broaden size: 5 IDs (≥ 4)'],
      scored: { expectedGuests: 6, sourceExpectedGuests: 5, reasons: ['Peer prior 55%'] },
      peerRows: [{ groupId: 'H1', sailDate: '2025-11-01', status: 'OF', size: 30, rate: 0.8, volume: 30, weight: 0.4 }],
      keys: { dtdBand: 9 },
      priority: { level: 'MEDIUM', reasons: ['PR% gap 10 pts'] },
    },
  };
  const payload = payloadFromReport({
    title: 'MR02 Peer Match',
    html: buildMr02PeerMatchExport(exportModel),
    markdown: buildMr02PeerMatchMarkdown(exportModel),
    columns: MR02_PEER_MATCH_EXPORT_COLUMNS,
    rows: buildMr02PeerMatchExportRows(exportModel),
  });
  assert.ok(payload.html.includes('<!DOCTYPE html>'));
  assert.ok(payload.markdown.includes('Prior PR%'));
  assert.ok(payload.columns.length);
  assert.ok(payload.rows.length);
  // Framework CSV gate: columns + rows present
  assert.ok(payload.columns.length && payload.rows.length);
});

test('markdown and html include ladder reasons and client bands', () => {
  const model = {
    subtitle: 'Sailing X',
    viewModel: {
      ladderReasons: ['Level 1 · Full match: 0 IDs'],
      priorPr: 0.5,
      forwardMr: 0.5,
      keys: { accountId: 'A1', dtdBand: 4, departurePeriod: 5, sizeBand: 1 },
      bands: {
        active: { dtdBand: 4, departurePeriod: 5, sizeBand: 1 },
        dtdBands: [{ band: 4, label: '90–119', active: true }],
        departurePeriods: [{ band: 5, label: 'September – 15 November', active: true }],
        sizeBands: [{ band: 1, label: '0–8', active: true }],
      },
    },
    target: { groupId: 'G1', accountId: 'A1' },
  };
  assert.match(buildMr02PeerMatchMarkdown(model), /Level 1/);
  assert.match(buildMr02PeerMatchMarkdown(model), /Client-supplied bands/);
  assert.match(buildMr02PeerMatchMarkdown(model), /90–119/);
  assert.match(buildMr02PeerMatchExport(model), /Level 1/);
  assert.match(buildMr02PeerMatchExport(model), /Client-supplied bands/);
  assert.match(buildMr02PeerMatchExport(model), /90–119/);
  assert.match(buildMr02PeerMatchExport(model), /class="active"/);
});
