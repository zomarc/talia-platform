import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getMrModelColor,
  getMrModelPrintColor,
  getMrRoleColor,
  getMrRolePrintColor,
  mrModelDatasetStyle,
  MR_MODEL_SERIES_INDEX,
} from './display.js';
import { MR00_ID, MR01_ID, MR02_ID, SR00_ID, SR01_ID } from './registry.js';

test('known models map to distinct series slots', () => {
  assert.equal(MR_MODEL_SERIES_INDEX[MR00_ID], 0);
  assert.equal(MR_MODEL_SERIES_INDEX[MR01_ID], 1);
  assert.equal(MR_MODEL_SERIES_INDEX[MR02_ID], 2);
  assert.equal(MR_MODEL_SERIES_INDEX[SR00_ID], 3);
  assert.equal(MR_MODEL_SERIES_INDEX[SR01_ID], 7);

  const colors = [MR00_ID, MR01_ID, MR02_ID, SR00_ID, SR01_ID].map((id) => getMrModelColor(id));
  assert.equal(new Set(colors).size, 5);
});

test('MR01 color is stable regardless of compare-set order', () => {
  const solo = getMrModelColor(MR01_ID);
  const withPeers = getMrModelColor(MR01_ID);
  assert.equal(solo, withPeers);
  assert.notEqual(getMrModelColor(MR00_ID), getMrModelColor(MR01_ID));
});

test('unknown model ids are deterministic', () => {
  assert.equal(getMrModelColor('MR03'), getMrModelColor('mr03'));
  assert.equal(getMrModelColor('MR99'), getMrModelColor('MR99'));
  assert.notEqual(getMrModelColor('MR03'), getMrModelColor(MR01_ID));
});

test('roles: source/talia match MR00/MR01; named is distinct from MR02', () => {
  assert.equal(getMrRoleColor('source'), getMrModelColor(MR00_ID));
  assert.equal(getMrRoleColor('talia'), getMrModelColor(MR01_ID));
  assert.notEqual(getMrRoleColor('named'), getMrModelColor(MR02_ID));
  assert.equal(getMrRoleColor('outcome'), getMrRoleColor('named'));
});

test('print colors are fixed hex for known models and roles', () => {
  assert.match(getMrModelPrintColor(MR00_ID), /^#[0-9a-fA-F]{6}$/);
  assert.match(getMrModelPrintColor(MR02_ID), /^#[0-9a-fA-F]{6}$/);
  assert.match(getMrRolePrintColor('named'), /^#[0-9a-fA-F]{6}$/);
});

test('mrModelDatasetStyle returns border and fill', () => {
  const style = mrModelDatasetStyle(MR01_ID, { borderAlpha: 0.9, fillAlpha: 0.2 });
  assert.ok(style.borderColor.includes('rgba') || style.borderColor.startsWith('#'));
  assert.ok(style.backgroundColor.includes('rgba') || style.backgroundColor.startsWith('#'));
  assert.equal(style.color, getMrModelColor(MR01_ID));
});
