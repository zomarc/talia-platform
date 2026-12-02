#!/usr/bin/env node
/**
 * Merge a BuiltinThemeShip pack (from Admin → Themes → Ship as built-in…)
 * into src/themes/taliaUiThemes.js so the palette ships with base Talia.
 *
 * Usage:
 *   node talia-ui/scripts/ship-builtin-theme.mjs path/to/builtin-theme-talia-light.json
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { upsertBuiltinThemeInSource } from '../src/lib/taliaThemePromote.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const themesPath = path.resolve(__dirname, '../src/themes/taliaUiThemes.js');

const packPath = process.argv[2];
if (!packPath) {
  console.error('Usage: node talia-ui/scripts/ship-builtin-theme.mjs <builtin-theme-*.json>');
  process.exit(1);
}

const raw = JSON.parse(fs.readFileSync(path.resolve(packPath), 'utf8'));
const ship = raw?.BuiltinThemeShip;
if (!ship?.key || !ship?.theme || typeof ship.theme !== 'object') {
  console.error('Expected { BuiltinThemeShip: { key, theme } }');
  process.exit(1);
}

const src = fs.readFileSync(themesPath, 'utf8');
const next = upsertBuiltinThemeInSource(src, ship.key, ship.theme);
fs.writeFileSync(themesPath, next, 'utf8');
console.log(`Updated ${themesPath} with built-in palette “${ship.key}”. Commit this file to ship with Talia.`);
