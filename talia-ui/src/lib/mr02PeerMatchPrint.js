/**
 * MR02 Peer Match — CSV / Markdown / PDF export payload builders.
 */

const esc = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const pct = (value) => {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  return `${(Math.round(Number(value) * 1000) / 10).toFixed(1)}%`;
};

const num = (value) => {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  return String(Math.round(Number(value)));
};

const PRINT_CSS = `
* { box-sizing: border-box; }
body { margin: 0; background: #ffffff; color: #1c2430; font-family: Inter, "Source Sans 3", system-ui, sans-serif; font-size: 11px; line-height: 1.45; }
@page { size: A4 portrait; margin: 14mm; }
@media print {
  html, body { background: #ffffff !important; color: #1c2430 !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
}
h1 { margin: 0 0 2mm; font-size: 18px; font-weight: 650; }
h2 { margin: 6mm 0 2mm; font-size: 13px; font-weight: 650; }
.meta, .lead, p { margin: 0 0 2mm; }
ol, ul { margin: 0 0 2mm; padding-left: 5mm; }
li { margin: 0 0 1.5mm; }
table { width: 100%; border-collapse: collapse; margin: 0 0 2mm; }
th, td { border: 1px solid #b7c0ca; padding: 1.6mm 2mm; vertical-align: top; text-align: left; }
th { background: #f4f4f4; font-weight: 650; }
.metrics { display: grid; grid-template-columns: repeat(3, 1fr); gap: 2mm; margin: 0 0 3mm; }
.metric { border: 1px solid #b7c0ca; padding: 2mm; }
.metric span { display: block; font-size: 10px; color: #5a6572; }
.metric strong { font-size: 14px; font-variant-numeric: tabular-nums; }
.band-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3mm; margin: 0 0 3mm; }
.band-grid h3 { margin: 0 0 1.5mm; font-size: 11px; font-weight: 650; }
.band-grid table { font-size: 10px; }
tr.active td { background: #d9e8f7; font-weight: 650; }
h2, li, tr, .metric, .band-grid { break-inside: avoid; page-break-inside: avoid; }
`;

const bandLabel = (row) => row?.label ?? row?.range ?? '—';

const pushBandTables = (push, bands) => {
  if (!bands) return;
  (bands.dtdBands || []).forEach((row) => {
    push(
      'Client bands · DTD',
      `Band ${row.band}`,
      `${bandLabel(row)}${row.active ? ' · ACTIVE' : ''}`
    );
  });
  (bands.departurePeriods || []).forEach((row) => {
    push(
      'Client bands · Departure period',
      `Band ${row.band}`,
      `${bandLabel(row)}${row.active ? ' · ACTIVE' : ''}`
    );
  });
  (bands.sizeBands || []).forEach((row) => {
    push(
      'Client bands · Group size',
      `Band ${row.band}`,
      `${bandLabel(row)}${row.active ? ' · ACTIVE' : ''}`
    );
  });
};

const bandTableHtml = (title, rows) => {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return '';
  return `<div>
    <h3>${esc(title)}</h3>
    <table>
      <thead><tr><th>Band</th><th>Range</th><th>Active</th></tr></thead>
      <tbody>
        ${list.map((row) => (
          `<tr class="${row.active ? 'active' : ''}">
            <td>${esc(row.band)}</td>
            <td>${esc(bandLabel(row))}</td>
            <td>${row.active ? 'Yes' : ''}</td>
          </tr>`
        )).join('')}
      </tbody>
    </table>
  </div>`;
};

export const MR02_PEER_MATCH_EXPORT_COLUMNS = Object.freeze([
  { field: 'section', title: 'Section' },
  { field: 'item', title: 'Item' },
  { field: 'detail', title: 'Detail' },
]);

/**
 * Flat rows for CSV / Markdown table export.
 */
export function buildMr02PeerMatchExportRows({
  target = null,
  viewModel = null,
  subtitle = '',
  observationMode = '',
  selectedDtd = null,
} = {}) {
  const ladder = viewModel?.ladder;
  const scored = viewModel?.scored;
  const keys = viewModel?.keys;
  const bands = viewModel?.bands;
  const peerRows = viewModel?.peerRows || [];
  const priority = viewModel?.priority;
  const priorPr = viewModel?.priorPr;
  const forwardMr = viewModel?.forwardMr ?? scored?.rate;
  const ladderReasons = viewModel?.ladderReasons || ladder?.reasons || [];
  const rows = [];

  const push = (section, item, detail) => {
    rows.push({ section, item, detail: detail == null ? '' : String(detail) });
  };

  push('Report', 'Subtitle', subtitle || '—');
  push('Report', 'Observation mode', observationMode || '—');
  push('Report', 'Observation DTD', selectedDtd ?? target?.dtd ?? '—');
  push('Report', 'As-of', target?.asOfDate || '—');

  push('Target', 'Group', target?.groupId || '—');
  push('Target', 'Sail', [target?.sailCode, target?.sailDate, target?.shipCode].filter(Boolean).join(' · ') || '—');
  push('Target', 'Account', target?.accountId || keys?.accountId || '—');
  push('Target', 'Market', target?.market || keys?.market || '—');
  push('Target', 'Status @ DTD', target?.status || keys?.status || '—');
  push('Target', 'Requested', num(target?.requested));
  push('Target', 'Named @ DTD', num(target?.named));
  push('Target', 'Source MR', pct(target?.sourceMr));

  push('Rates', 'Prior PR%', pct(priorPr));
  push('Rates', 'Forward MR%', pct(forwardMr));
  push('Rates', 'MR02 expected', num(scored?.expectedGuests));
  push('Rates', 'Source expected', num(scored?.sourceExpectedGuests));
  push('Rates', 'Match level', ladder?.matchLevel != null ? `L${ladder.matchLevel}` : '—');
  push('Rates', 'Match label', ladder?.matchLabel || '—');
  push('Rates', 'Sample n', num(ladder?.sampleSize));
  push('Rates', 'Review', priority?.level || '—');

  push('Client bands', 'Account', keys?.accountId || target?.accountId || '—');
  push('Client bands', 'Market', keys?.market || target?.market || '—');
  push('Client bands', 'Booking type', keys?.bookingType || 'GROUP');
  push('Client bands', 'Status @ DTD', keys?.status || target?.status || '—');
  push('Client bands', 'Product', keys?.product || '—');
  push('Client bands', 'Group type', keys?.groupType || '—');
  push('Client bands', 'Dep month', keys?.departureMonth ?? '—');
  push('Client bands', 'Exact size', keys?.exactSize ?? '—');
  push('Client bands', 'Active DTD band', bands?.active?.dtdBand ?? keys?.dtdBand ?? '—');
  push('Client bands', 'Active departure period', bands?.active?.departurePeriod ?? keys?.departurePeriod ?? '—');
  push('Client bands', 'Active size band', bands?.active?.sizeBand ?? keys?.sizeBand ?? '—');
  pushBandTables(push, bands);

  ladderReasons.forEach((reason, index) => {
    push('Ladder', `Step ${index + 1}`, reason);
  });

  (scored?.reasons || []).forEach((reason, index) => {
    push('Score', `Reason ${index + 1}`, reason);
  });

  (priority?.reasons || []).forEach((reason, index) => {
    push('Review', `Reason ${index + 1}`, reason);
  });

  peerRows.forEach((peer) => {
    push(
      'Peer',
      peer.groupId,
      [
        peer.sailDate || '',
        peer.status || '',
        peer.size != null ? `size ${peer.size}` : '',
        peer.rate != null ? `rate ${pct(peer.rate)}` : '',
        peer.volume != null ? `vol ${peer.volume}` : '',
        peer.weight != null ? `wt ${(Number(peer.weight) * 100).toFixed(1)}%` : '',
      ].filter(Boolean).join(' · ')
    );
  });

  if (viewModel?.candidateMeta) {
    push(
      'Pool',
      'Candidates',
      `${viewModel.candidateMeta.cappedTo} of ${viewModel.candidateMeta.totalCandidates} loaded; pool @ DTD ${viewModel.poolSize ?? '—'}`
    );
  }

  if (viewModel?.message) push('Note', 'Message', viewModel.message);
  (viewModel?.dataGaps || []).forEach((gap) => push('Note', 'Data gap', gap));

  return rows;
}

const mdBandTable = (title, rows) => {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return [];
  return [
    `### ${title}`,
    '',
    '| Band | Range | Active |',
    '| --- | --- | --- |',
    ...list.map((row) => (
      `| ${row.band} | ${String(bandLabel(row)).replace(/\|/g, '\\|')} | ${row.active ? 'Yes' : ''} |`
    )),
    '',
  ];
};

/**
 * Markdown document for dock Export → Markdown.
 */
export function buildMr02PeerMatchMarkdown(model = {}) {
  const rows = buildMr02PeerMatchExportRows(model);
  const bands = model.viewModel?.bands;
  const lines = [
    '# MR02 Peer Match',
    '',
    model.subtitle ? String(model.subtitle) : '',
    '',
    '## Summary',
    '',
    'Prior PR% is the peer-ladder initial assignment at the observation DTD. Forward MR% is the expectation from here (named guests are certain). Source MR is comparison only.',
    '',
    '| Section | Item | Detail |',
    '| --- | --- | --- |',
    ...rows.map((row) => (
      `| ${String(row.section).replace(/\|/g, '\\|')} | ${String(row.item).replace(/\|/g, '\\|')} | ${String(row.detail).replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>')} |`
    )),
    '',
    '## Client-supplied bands',
    '',
    ...mdBandTable('DTD bands', bands?.dtdBands),
    ...mdBandTable('Departure period', bands?.departurePeriods),
    ...mdBandTable('Group size', bands?.sizeBands),
  ].filter((line, index, all) => !(line === '' && all[index - 1] === ''));
  return `${lines.join('\n')}\n`;
}

/**
 * Full HTML document for PDF export (print chrome applied by panelDataExport).
 */
export function buildMr02PeerMatchExport(model = {}) {
  const target = model.target || {};
  const viewModel = model.viewModel || {};
  const ladder = viewModel.ladder;
  const scored = viewModel.scored;
  const keys = viewModel.keys;
  const bands = viewModel.bands;
  const peerRows = viewModel.peerRows || [];
  const priority = viewModel.priority;
  const priorPr = viewModel.priorPr;
  const forwardMr = viewModel.forwardMr ?? scored?.rate;
  const ladderReasons = viewModel.ladderReasons || ladder?.reasons || [];

  const metric = (label, value) => (
    `<div class="metric"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`
  );

  const ladderItems = ladderReasons.length
    ? `<ol>${ladderReasons.map((reason) => `<li>${esc(reason)}</li>`).join('')}</ol>`
    : '<p>No ladder reasons.</p>';

  const peerTable = peerRows.length
    ? `<table>
        <thead><tr><th>Group</th><th>Sail</th><th>Status</th><th>Size</th><th>Rate</th><th>Volume</th><th>Weight</th></tr></thead>
        <tbody>
          ${peerRows.map((peer) => (
            `<tr>
              <td>${esc(peer.groupId)}</td>
              <td>${esc(peer.sailDate || '—')}</td>
              <td>${esc(peer.status || '—')}</td>
              <td>${esc(num(peer.size))}</td>
              <td>${esc(pct(peer.rate))}</td>
              <td>${esc(num(peer.volume))}</td>
              <td>${esc(peer.weight == null ? '—' : `${(Number(peer.weight) * 100).toFixed(1)}%`)}</td>
            </tr>`
          )).join('')}
        </tbody>
      </table>`
    : '<p>No matched peers at the stopping level.</p>';

  const bandsBlock = bands
    ? `<h2>Client-supplied bands</h2>
  <p class="lead">Celestyal D006 matching bands at the observation DTD. Active band highlighted.</p>
  <table>
    <tbody>
      <tr><th>Account</th><td>${esc(keys?.accountId || target.accountId || '—')}</td><th>Market</th><td>${esc(keys?.market || target.market || '—')}</td></tr>
      <tr><th>Booking type</th><td>${esc(keys?.bookingType || 'GROUP')}</td><th>Status @ DTD</th><td>${esc(keys?.status || target.status || '—')}</td></tr>
      <tr><th>Product</th><td>${esc(keys?.product || '—')}</td><th>Group type</th><td>${esc(keys?.groupType || '—')}</td></tr>
      <tr><th>Dep month</th><td>${esc(keys?.departureMonth ?? '—')}</td><th>Exact size</th><td>${esc(num(keys?.exactSize ?? target.size))}</td></tr>
    </tbody>
  </table>
  <div class="band-grid">
    ${bandTableHtml('DTD bands', bands.dtdBands)}
    ${bandTableHtml('Departure period', bands.departurePeriods)}
    ${bandTableHtml('Group size', bands.sizeBands)}
  </div>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>MR02 Peer Match</title>
  <style>${PRINT_CSS}</style>
</head>
<body>
  <h1>MR02 Peer Match</h1>
  <p class="meta">${esc(model.subtitle || '')}</p>
  <p class="lead">Prior PR% is the peer-ladder initial assignment at the observation DTD. Forward MR% is the expectation from here (named guests are certain).</p>

  <h2>Rates</h2>
  <div class="metrics">
    ${metric('Prior PR%', pct(priorPr))}
    ${metric('Forward MR%', pct(forwardMr))}
    ${metric('Source MR', pct(target.sourceMr))}
    ${metric('Match level', ladder?.matchLevel != null ? `L${ladder.matchLevel}` : '—')}
    ${metric('Sample n', num(ladder?.sampleSize))}
    ${metric('MR02 expected', num(scored?.expectedGuests))}
  </div>

  <h2>Target</h2>
  <p>
    ${esc(target.groupId || '—')}
    ${target.sailCode ? ` · ${esc(target.sailCode)}` : ''}
    ${target.sailDate ? ` · ${esc(target.sailDate)}` : ''}
    ${target.agencyName ? ` · ${esc(target.agencyName)}` : ''}
    · DTD ${esc(model.selectedDtd ?? target.dtd ?? '—')}
    · as-of ${esc(target.asOfDate || '—')}
  </p>
  <table>
    <tbody>
      <tr><th>Account</th><td>${esc(keys?.accountId || target.accountId || '—')}</td><th>Market</th><td>${esc(keys?.market || target.market || '—')}</td></tr>
      <tr><th>Status</th><td>${esc(keys?.status || target.status || '—')}</td><th>Size</th><td>${esc(num(keys?.exactSize ?? target.size))}</td></tr>
      <tr><th>DTD band</th><td>${esc(keys?.dtdBand ?? '—')}</td><th>Dep period</th><td>${esc(keys?.departurePeriod ?? '—')}</td></tr>
      <tr><th>Review</th><td colspan="3">${esc(priority?.level || '—')}${(priority?.reasons || []).length ? ` — ${esc(priority.reasons.join(' · '))}` : ''}</td></tr>
    </tbody>
  </table>

  ${bandsBlock}

  <h2>Ladder reasons</h2>
  ${ladderItems}

  <h2>Matched peers</h2>
  ${peerTable}
</body>
</html>`;
}
