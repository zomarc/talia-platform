#!/usr/bin/env node
/**
 * Create missing plain-language user guides from the focus-panel registry.
 * Never overwrites an existing .md (human edits win).
 *
 * Run: npm run scaffold:user-guides
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const registryPath = path.join(root, 'src/components/focus-panels/registry.js');
const outDir = path.join(root, 'src/user-guides');

const escapeMd = (value) => String(value || '').replace(/\s+/g, ' ').trim();

const templateFor = ({ panelId, title, description }) => {
  const name = escapeMd(title) || panelId;
  const blurb = escapeMd(description);
  return [
    '## What this is',
    '',
    blurb
      ? `**${name}** — ${blurb.replace(/\.$/, '')}.`
      : `**${name}** helps you review the information on this panel.`,
    '',
    '## How to use it',
    '',
    '1. Open the report from the sidebar.',
    '2. Use the header filters and any controls on the panel to narrow what you see.',
    '3. Click a row or item when you want linked reports to follow the same selection.',
    '',
    '## Tips',
    '',
    '- Turn this guide off anytime under **Views → User guide**.',
    '- Keep the wording plain — this file is for people who need the explanation, not the technical detail.',
    '',
  ].join('\n');
};

const parseReports = (source) => {
  const reports = [];
  const blocks = String(source || '').split(/\n(?=\s{0,2}\w[\w]*:\s*\{)/);
  for (const block of blocks) {
    if (!/showInReports:\s*true/.test(block)) continue;
    const panelId = /panelId:\s*['"]([^'"]+)['"]/.exec(block)?.[1];
    if (!panelId) continue;
    const title = /title:\s*['"]([^'"]+)['"]/.exec(block)?.[1] || panelId;
    const description = /description:\s*['"]([^'"]+)['"]/.exec(block)?.[1] || '';
    reports.push({ panelId, title, description });
  }
  return reports;
};

fs.mkdirSync(outDir, { recursive: true });
const reports = parseReports(fs.readFileSync(registryPath, 'utf8'));
let created = 0;
let skipped = 0;

for (const report of reports) {
  const file = path.join(outDir, `${report.panelId}.md`);
  if (fs.existsSync(file)) {
    skipped += 1;
    continue;
  }
  fs.writeFileSync(file, templateFor(report), 'utf8');
  created += 1;
  console.log(`created ${path.relative(root, file)}`);
}

console.log(`User guides: ${created} created, ${skipped} kept, ${reports.length} report panels.`);
