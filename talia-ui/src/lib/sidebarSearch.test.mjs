import assert from 'node:assert/strict';
import test from 'node:test';

import {
  sidebarQueryTokens,
  focusMatchesQuery,
  reportMatchesQuery,
  filterReportsByQuery,
} from './sidebarSearch.js';

test('sidebarQueryTokens strips leading open command', () => {
  assert.deepEqual(sidebarQueryTokens('open peer match'), ['peer', 'match']);
  assert.deepEqual(sidebarQueryTokens('MR02'), ['mr02']);
  assert.deepEqual(sidebarQueryTokens(''), []);
});

test('reportMatchesQuery matches label and panelId aliases', () => {
  const report = {
    label: 'MR02 Peer Match',
    title: 'MR02 Peer Match',
    category: 'MR Tools',
    panelId: 'mr02-peer-match',
  };
  assert.equal(reportMatchesQuery(report, 'peer match'), true);
  assert.equal(reportMatchesQuery(report, 'open mr02'), true);
  assert.equal(reportMatchesQuery(report, 'retrospect'), false);
});

test('focusMatchesQuery matches name', () => {
  assert.equal(focusMatchesQuery({ name: 'Groups Explorer', type: 'STANDARD' }, 'groups'), true);
  assert.equal(focusMatchesQuery({ name: 'Groups Explorer', type: 'STANDARD' }, 'open groups'), true);
  assert.equal(focusMatchesQuery({ name: 'Groups Explorer', type: 'STANDARD' }, 'peer'), false);
});

test('filterReportsByQuery keeps only hits', () => {
  const reports = [
    { label: 'MR02 Peer Match', panelId: 'mr02-peer-match', category: 'A' },
    { label: 'MR Retrospect', panelId: 'mr-retrospect', category: 'A' },
  ];
  const hits = filterReportsByQuery(reports, 'peer');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].panelId, 'mr02-peer-match');
});
