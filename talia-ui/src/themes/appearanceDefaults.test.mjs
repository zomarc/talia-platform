import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildPaletteStyleAppearance,
  getDefaultAppearanceSettings,
  getPaletteAppearanceDefaults,
  mergeAppearanceSettings,
} from './appearanceDefaults.js';

describe('appearanceDefaults', () => {
  it('defaults are dark-surface baseline on midnight', () => {
    const d = getDefaultAppearanceSettings();
    assert.equal(d.bgColor, 'midnight');
    assert.equal(d.cardColorHex, '#252a37');
    assert.equal(d.panelHeaderColorHex, '#1a1d33');
    assert.equal(d.customBackgroundHex, '');
  });

  it('light palette overrides use light card/row surfaces', () => {
    const light = getPaletteAppearanceDefaults('porcelain', { palette: 'light' });
    assert.equal(light.cardColorHex, '#ffffff');
    assert.equal(light.groupColorHex, '#2563eb');
    assert.equal(light.panelHeaderColorHex, '#e8eef8');
    assert.notEqual(light.cardColorHex, getDefaultAppearanceSettings().cardColorHex);
  });

  it('warmMediterranean overrides differ from dark and light', () => {
    const warm = getPaletteAppearanceDefaults('celestyal', { palette: 'warmMediterranean' });
    const light = getPaletteAppearanceDefaults('porcelain', { palette: 'light' });
    assert.equal(warm.groupColorHex, '#0d9488');
    assert.notEqual(warm.cardColorHex, light.cardColorHex);
  });

  it('mergeAppearanceSettings replaces sparse blobs over defaults', () => {
    const merged = mergeAppearanceSettings({ fontSize: 14, cardColorHex: '#ff0000' });
    assert.equal(merged.fontSize, 14);
    assert.equal(merged.cardColorHex, '#ff0000');
    assert.equal(merged.bgColor, 'midnight');
    assert.equal(merged.componentPadding, 50);
  });

  it('buildPaletteStyleAppearance is a full replace pack for Style palette picks', () => {
    const porcelain = buildPaletteStyleAppearance('porcelain', { palette: 'light' });
    assert.equal(porcelain.bgColor, 'porcelain');
    assert.equal(porcelain.customBackgroundHex, '');
    assert.equal(porcelain.cardColorHex, '#ffffff');
    assert.equal(porcelain.fontFamily, 'Inter');

    const celestyal = buildPaletteStyleAppearance('celestyal', { palette: 'warmMediterranean' });
    assert.equal(celestyal.bgColor, 'celestyal');
    assert.equal(celestyal.groupColorHex, '#0d9488');
    assert.notEqual(celestyal.cardColorHex, porcelain.cardColorHex);
  });
});
