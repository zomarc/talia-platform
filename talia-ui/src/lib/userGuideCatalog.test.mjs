import test from 'node:test';
import assert from 'node:assert/strict';
import { buildUserGuideFallback } from './userGuideCatalog.js';

test('buildUserGuideFallback uses title and description in plain language', () => {
  const md = buildUserGuideFallback({
    title: 'MR Retrospect',
    description: 'Step days before departure and compare models with the named outcome',
  });
  assert.match(md, /## What this is/);
  assert.match(md, /MR Retrospect/);
  assert.match(md, /named outcome/i);
  assert.match(md, /## How to use it/);
  assert.match(md, /Views → User guide/);
  assert.doesNotMatch(md, /GraphQL|Supabase|sw_etl/i);
});
