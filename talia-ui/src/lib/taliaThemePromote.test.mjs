import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildBuiltinShipPack,
  promoteProfileToPalette,
  slugifyPaletteKey,
  upsertBuiltinThemeInSource,
} from './taliaThemePromote.js';

describe('taliaThemePromote', () => {
  it('slugifies display names', () => {
    assert.equal(slugifyPaletteKey('Talia Light'), 'talia-light');
    assert.equal(
      slugifyPaletteKey('Talia Light', { existingKeys: ['talia-light'] }),
      'talia-light-2'
    );
  });

  it('promotes a light profile into a registry palette row', () => {
    const result = promoteProfileToPalette({
      id: 'ap-1',
      name: 'Talia Light',
      settings: {
        bgColor: 'porcelain',
        customBackgroundHex: '',
        headerLogoUrl: '',
      },
    }, {
      mergedThemes: {
        porcelain: {
          label: 'Porcelain',
          palette: 'light',
          bg: { solid: [236, 238, 242], g1: [248, 249, 251], g2: [226, 230, 238] },
        },
      },
    });
    assert.equal(result.ok, true);
    assert.equal(result.key, 'talia-light');
    assert.equal(result.theme.label, 'Talia Light');
    assert.equal(result.theme.palette, 'light');
    assert.deepEqual(result.theme.bg.solid, [236, 238, 242]);
  });

  it('uses custom shell hex for swatch/bg', () => {
    const result = promoteProfileToPalette({
      name: 'Lavender Shell',
      settings: { customBackgroundHex: '#e1e4f0', bgColor: 'midnight' },
    });
    assert.equal(result.ok, true);
    assert.equal(result.theme.swatch.toLowerCase(), '#e1e4f0');
    assert.equal(result.theme.palette, 'light');
  });

  it('refuses built-in key without overwrite', () => {
    const result = promoteProfileToPalette(
      { name: 'Midnight', settings: {} },
      { forceKey: 'midnight', overwrite: false }
    );
    assert.equal(result.ok, false);
    assert.match(result.error, /built-in/i);
  });

  it('buildBuiltinShipPack wraps key + theme', () => {
    const pack = buildBuiltinShipPack('talia-light', {
      label: 'Talia Light',
      swatch: '#e8eaef',
      bg: { solid: [232, 234, 239], g1: [248, 249, 251], g2: [226, 230, 238] },
      palette: 'light',
      defaultHeaderLogoUrl: null,
    });
    assert.equal(pack.BuiltinThemeShip.key, 'talia-light');
    assert.equal(pack.BuiltinThemeShip.theme.palette, 'light');
  });

  it('upsertBuiltinThemeInSource inserts a new key', () => {
    const src = `export const TALIA_UI_THEMES = {\n  midnight: {\n    label: 'Midnight',\n    palette: 'default',\n  },\n};\n`;
    const next = upsertBuiltinThemeInSource(src, 'talia-light', {
      label: 'Talia Light',
      palette: 'light',
      swatch: '#eee',
      bg: { solid: [1, 2, 3], g1: [1, 2, 3], g2: [4, 5, 6] },
      defaultHeaderLogoUrl: null,
    });
    assert.match(next, /talia-light:/);
    assert.match(next, /Talia Light/);
    assert.match(next, /midnight:/);
  });
});
