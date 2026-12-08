/**
 * Data Lineage presenter — grid or table, table/component/field orientation, Details.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { afterTabulatorDataRefresh } from '../../../hooks/useTabulatorLayoutSync';
import { useSubpanelExpansion } from '../../../hooks/useSubpanelExpansion';
import {
  COVERAGE_FILTER_DEFAULT,
  COVERAGE_FILTER_OPTIONS,
  KEY_FILTER_DEFAULT,
  KEY_FILTER_OPTIONS,
} from '../../../lib/dataLineageCoverage';
import {
  CATEGORY_FILTER_ADMIN,
  CATEGORY_FILTER_ALL,
  CATEGORY_FILTER_APPLICATION,
  CATEGORY_FILTER_DEFAULT,
  RECENCY_OPTIONS,
  ROLE_FILTER_OPTIONS,
  SCOPE_OPTIONS,
} from '../../../lib/dataLineageView';
import {
  renderLineageDiagramSvg,
  toPrintableLineageDiagramSource,
} from '../../../lib/dataLineageDiagram';
import {
  buildNeedContractsMarkdown,
  buildNeedExportRows,
  buildRemapExportRows,
  NEED_EXPORT_COLUMNS,
  REMAP_EXPORT_COLUMNS,
} from '../../../lib/dataLineageDiff';
import {
  buildDataLineageExportHtml,
  buildDataLineageExportRows,
  DATA_LINEAGE_EXPORT_COLUMNS,
} from '../../../lib/dataLineagePrint';
import { formatCompactDateTime, formatCompactRelativeAge } from '../../../lib/dateFormat';
import { payloadFromReport, registerPanelDataExport } from '../../../lib/panelDataExport';
import { getTabulatorOptions, initTabulator, captureTableScroll } from '../../../lib/tabulatorConfig';
import ReportDataDetails from '../../shared/ReportDataDetails';
import ReportProvenance from '../../shared/ReportProvenance';
import SubpanelExpandButton from '../../shared/SubpanelExpandButton';
import LineageDiagramFrame from './LineageDiagramFrame';
import './data-lineage.css';

const SIDE_WIDTH_MIN = 280;
const SIDE_WIDTH_MAX = 720;
const SIDE_WIDTH_DEFAULT = 360;

const formatLastAgeCell = (cell) => {
  const value = cell.getValue();
  const el = document.createElement('span');
  el.className = 'dl-last-age';
  el.textContent = formatCompactRelativeAge(value);
  const full = formatCompactDateTime(value, '');
  if (full) el.title = full;
  return el;
};

const tableColumns = [
  {
    field: 'sourceLabel',
    title: 'Synapse source',
    titleShort: 'Synapse',
    headerFilter: 'input',
    minWidth: 160,
    widthGrow: 2,
  },
  {
    field: 'taliaTable',
    title: 'Talia table',
    titleShort: 'Talia',
    headerFilter: 'input',
    minWidth: 140,
    widthGrow: 2,
  },
  {
    field: 'consumerCount',
    title: 'Consumers',
    titleShort: '#',
    hozAlign: 'right',
    width: 90,
    sorter: 'number',
    headerFilter: 'number',
  },
  {
    field: 'topConsumers',
    title: 'Top consumers',
    titleShort: 'Used by',
    headerFilter: 'input',
    minWidth: 180,
    widthGrow: 2,
  },
  {
    field: 'usageCount',
    title: 'Refreshes',
    titleShort: 'Refs',
    hozAlign: 'right',
    width: 90,
    sorter: 'number',
    headerFilter: 'number',
    headerTooltip: 'Tracked data refreshes / fetches in the filter window',
  },
  {
    field: 'lastAt',
    title: 'Last refresh',
    titleShort: 'Last',
    width: 72,
    hozAlign: 'right',
    formatter: formatLastAgeCell,
  },
];

const componentColumns = [
  {
    field: 'title',
    title: 'Component',
    titleShort: 'Panel',
    headerFilter: 'input',
    minWidth: 160,
    widthGrow: 2,
  },
  {
    field: 'category',
    title: 'Category',
    titleShort: 'Cat',
    headerFilter: 'list',
    headerFilterParams: { valuesLookup: true, autocomplete: true },
    width: 120,
  },
  {
    field: 'isKey',
    title: 'Key',
    titleShort: 'Key',
    width: 70,
    hozAlign: 'center',
    formatter: (cell) => {
      const row = cell.getRow()?.getData?.() || {};
      if (row.isKey) return 'Key';
      if (row.isSuggested) return 'Sug';
      return '';
    },
  },
  {
    field: 'coverageLabel',
    title: 'Coverage',
    titleShort: 'Cov',
    width: 120,
    headerFilter: 'list',
    headerFilterParams: { valuesLookup: true, autocomplete: true },
    formatter: (cell) => {
      const row = cell.getRow()?.getData?.() || {};
      const el = document.createElement('span');
      el.className = row.coverageIssue ? 'dl-cov dl-cov--issue' : 'dl-cov';
      el.textContent = row.coverageLabel || '—';
      return el;
    },
  },
  {
    field: 'tableNames',
    title: 'Tables',
    titleShort: 'Tables',
    headerFilter: 'input',
    minWidth: 160,
    widthGrow: 2,
    formatter: (cell) => {
      const value = String(cell.getValue() || '');
      const count = Number(cell.getRow()?.getData()?.tableCount) || 0;
      const el = document.createElement('span');
      el.className = 'dl-table-cell';
      el.title = value;
      el.textContent = count ? `${count}: ${value}` : value;
      return el;
    },
  },
  {
    field: 'usageCount',
    title: 'Refreshes',
    titleShort: 'Refs',
    hozAlign: 'right',
    width: 90,
    sorter: 'number',
    headerFilter: 'number',
    headerTooltip: 'Tracked data refreshes / fetches in the filter window',
  },
  {
    field: 'rolesLabel',
    title: 'Roles',
    titleShort: 'Roles',
    headerFilter: 'input',
    minWidth: 120,
  },
  {
    field: 'lastAt',
    title: 'Last refresh',
    titleShort: 'Last',
    width: 72,
    hozAlign: 'right',
    formatter: formatLastAgeCell,
  },
];

const fieldColumns = [
  {
    field: 'field',
    title: 'Field',
    titleShort: 'Field',
    headerFilter: 'input',
    minWidth: 140,
    widthGrow: 2,
  },
  {
    field: 'label',
    title: 'Label',
    titleShort: 'Label',
    headerFilter: 'input',
    minWidth: 120,
    widthGrow: 1,
    formatter: (cell) => String(cell.getValue() || '—'),
  },
  {
    field: 'sourceLabel',
    title: 'Source',
    titleShort: 'Source',
    headerFilter: 'input',
    minWidth: 140,
    widthGrow: 2,
  },
  {
    field: 'tableNames',
    title: 'Talia table',
    titleShort: 'Talia',
    headerFilter: 'input',
    minWidth: 120,
    widthGrow: 1,
  },
  {
    field: 'topComponents',
    title: 'Components',
    titleShort: 'Used by',
    headerFilter: 'input',
    minWidth: 160,
    widthGrow: 2,
  },
  {
    field: 'componentCount',
    title: 'Component count',
    titleShort: '#',
    hozAlign: 'right',
    width: 100,
    sorter: 'number',
    headerFilter: 'number',
  },
  {
    field: 'usageCount',
    title: 'Refreshes',
    titleShort: 'Refs',
    hozAlign: 'right',
    width: 90,
    sorter: 'number',
    headerFilter: 'number',
    headerTooltip: 'Sum of panel data refreshes for components using this field',
  },
  {
    field: 'lastAt',
    title: 'Last refresh',
    titleShort: 'Last',
    width: 72,
    hozAlign: 'right',
    formatter: formatLastAgeCell,
  },
];

const needColumns = [
  {
    field: 'field',
    title: 'Concept',
    titleShort: 'Need',
    headerFilter: 'input',
    minWidth: 120,
    widthGrow: 1,
  },
  {
    field: 'domain',
    title: 'Domain',
    titleShort: 'Domain',
    headerFilter: 'input',
    minWidth: 110,
  },
  {
    field: 'preferredSourcesLabel',
    title: 'Preferred source',
    titleShort: 'Preferred',
    headerFilter: 'input',
    minWidth: 150,
    widthGrow: 2,
  },
  {
    field: 'frequencyLabel',
    title: 'Frequency',
    titleShort: 'Freq',
    headerFilter: 'input',
    minWidth: 110,
  },
  {
    field: 'modellingPriorityLabel',
    title: 'Modelling priority',
    titleShort: 'Priority',
    headerFilter: 'input',
    minWidth: 100,
    formatter: (cell) => {
      const row = cell.getRow()?.getData?.() || {};
      const label = row.modellingPriorityLabel || cell.getValue() || '—';
      const pri = row.modellingPriority || '';
      if (pri === 'critical' || pri === 'high') {
        return `<span class="dl-badge dl-badge--modelling-${pri}">${label}</span>`;
      }
      return label;
    },
  },
  {
    field: 'temporalLabel',
    title: 'Temporal',
    titleShort: 'Temporal',
    headerFilter: 'input',
    minWidth: 110,
  },
  {
    field: 'pointInTimeSourceLabel',
    title: 'Point-in-time source',
    titleShort: 'PIT source',
    headerFilter: 'input',
    minWidth: 150,
    widthGrow: 2,
  },
  {
    field: 'reason',
    title: 'Reason',
    titleShort: 'Reason',
    headerFilter: 'input',
    minWidth: 200,
    widthGrow: 3,
    formatter: (cell) => {
      const text = String(cell.getValue() || '').trim();
      if (!text) return '—';
      const short = text.length > 140 ? `${text.slice(0, 137)}…` : text;
      const el = document.createElement('span');
      el.className = 'dl-need-reason';
      el.title = text;
      el.textContent = short;
      return el;
    },
  },
];

const haveColumns = [
  {
    field: 'field',
    title: 'Field',
    titleShort: 'Have',
    headerFilter: 'input',
    minWidth: 120,
    widthGrow: 1,
  },
  {
    field: 'candidatesLabel',
    title: 'Current sources',
    titleShort: 'Sources',
    headerFilter: 'input',
    minWidth: 160,
    widthGrow: 2,
  },
  {
    field: 'tableNames',
    title: 'Talia tables',
    titleShort: 'Talia',
    headerFilter: 'input',
    minWidth: 120,
    widthGrow: 1,
  },
  {
    field: 'provenance',
    title: 'Provenance',
    titleShort: 'Prov',
    headerFilter: 'input',
    minWidth: 100,
  },
  {
    field: 'topComponents',
    title: 'Used by',
    titleShort: 'Used by',
    headerFilter: 'input',
    minWidth: 140,
    widthGrow: 2,
  },
  {
    field: 'candidateCount',
    title: 'Candidates',
    titleShort: '#',
    hozAlign: 'right',
    width: 90,
    sorter: 'number',
  },
];

const diffColumns = [
  {
    field: 'statusLabel',
    title: 'Status',
    titleShort: 'Status',
    headerFilter: 'input',
    minWidth: 110,
  },
  {
    field: 'field',
    title: 'Concept',
    titleShort: 'Concept',
    headerFilter: 'input',
    minWidth: 120,
    widthGrow: 1,
  },
  {
    field: 'preferredSourcesLabel',
    title: 'Preferred',
    titleShort: 'Preferred',
    headerFilter: 'input',
    minWidth: 140,
    widthGrow: 2,
  },
  {
    field: 'currentSourcesLabel',
    title: 'Current',
    titleShort: 'Current',
    headerFilter: 'input',
    minWidth: 140,
    widthGrow: 2,
  },
  {
    field: 'temporalLabel',
    title: 'Temporal',
    titleShort: 'Temporal',
    headerFilter: 'input',
    minWidth: 110,
  },
  {
    field: 'pointInTimeSourceLabel',
    title: 'Point-in-time source',
    titleShort: 'PIT source',
    headerFilter: 'input',
    minWidth: 160,
    widthGrow: 2,
  },
  {
    field: 'matchedFieldsLabel',
    title: 'Matched fields',
    titleShort: 'Matched',
    headerFilter: 'input',
    minWidth: 120,
  },
  {
    field: 'topComponents',
    title: 'Key panels',
    titleShort: 'Panels',
    headerFilter: 'input',
    minWidth: 140,
    widthGrow: 1,
  },
  {
    field: 'action',
    title: 'Client action',
    titleShort: 'Action',
    headerFilter: 'input',
    minWidth: 180,
    widthGrow: 2,
  },
];

const CoverageBadges = ({ row }) => (
  <span className="dl-badges" aria-label="Lineage status">
    {row.isKey ? <span className="dl-badge dl-badge--key">Key</span> : null}
    {row.isSuggested && !row.isKey ? (
      <span className="dl-badge dl-badge--suggested" title="Suggested from data refreshes in the last 4 weeks">
        Suggested
      </span>
    ) : null}
    {row.coverageIssue ? (
      <span className="dl-badge dl-badge--issue" title={row.coverageLabel || 'Coverage gap'}>
        Issue
      </span>
    ) : null}
    {!row.coverageIssue && row.coverageGap ? (
      <span className="dl-badge dl-badge--gap" title={row.coverageLabel || 'Coverage gap'}>
        Gap
      </span>
    ) : null}
  </span>
);

const LineageCard = ({ row, selected, orientation, onSelect }) => {
  let title = row.taliaTable;
  let meta = row.sourceLabel || '—';
  let secondary = `${row.consumerCount || 0} consumers`;
  if (orientation === 'components') {
    title = row.title;
    meta = row.tableNames || '—';
    secondary = `${row.tableCount || 0} tables`;
  } else if (orientation === 'need') {
    title = row.field;
    meta = `${row.frequencyLabel || '—'} · ${row.modellingPriorityLabel || '—'}`;
    secondary = row.preferredSourcesLabel || row.domain || '—';
  } else if (orientation === 'have') {
    title = row.label || row.field;
    meta = row.candidatesLabel || row.sourceLabel || '—';
    secondary = `${row.candidateCount || 0} candidates`;
  } else if (orientation === 'diff') {
    title = row.field;
    meta = row.statusLabel || row.status || '—';
    secondary = row.needsPointInTime
      ? `${row.temporalLabel || 'Point in time'} · ${row.pointInTimeSourceLabel || '—'}`
      : (row.currentSourcesLabel || '—');
  } else if (orientation === 'fields') {
    title = row.label || row.field;
    meta = row.sourceLabel || '—';
    secondary = `${row.componentCount || 0} components`;
  }

  return (
    <button
      type="button"
      className={[
        'dl-card',
        `dl-card--intensity-${row.intensity || 'none'}`,
        selected ? 'is-selected' : '',
        row.coverageIssue ? 'dl-card--issue' : '',
      ].filter(Boolean).join(' ')}
      onClick={() => onSelect(row.id)}
      aria-pressed={selected}
      title={`${title}\n${meta}\n${secondary}${row.coverageLabel ? `\n${row.coverageLabel}` : ''}`}
    >
      <span className="dl-card__title-row">
        <span className="dl-card__title">{title}</span>
        {orientation === 'fields' || orientation === 'need' || orientation === 'have' || orientation === 'diff'
          ? null
          : <CoverageBadges row={row} />}
        {orientation === 'diff' && row.statusLabel ? (
          <span className={`dl-badge dl-badge--${row.status === 'aligned' ? 'key' : 'issue'}`}>
            {row.statusLabel}
          </span>
        ) : null}
      </span>
      {orientation === 'fields' && row.field && row.label ? (
        <span className="dl-card__meta"><code>{row.field}</code></span>
      ) : null}
      <span className="dl-card__meta">{meta}</span>
      <span className="dl-card__meta">{secondary}</span>
      {orientation === 'fields' && row.topComponents ? (
        <span className="dl-card__meta dl-card__meta--truncate" title={row.topComponents}>
          {row.topComponents}
        </span>
      ) : null}
      <span className="dl-card__usage">
        <strong>{row.usageCount || 0}</strong>
        {' '}
        refreshes
        {row.lastAt ? (
          <>
            {' · '}
            <span title={formatCompactDateTime(row.lastAt, '')}>
              {formatCompactRelativeAge(row.lastAt)}
            </span>
          </>
        ) : null}
      </span>
    </button>
  );
};

const DetailBody = ({
  detail,
  expanded = false,
  onToggleExpand,
  onSetKey,
  keySaving = false,
}) => {
  if (!detail) {
    return (
      <div className="dl-empty-side">
        <p className="dl-muted">Select a card or row to inspect Synapse → Talia → fields / columns.</p>
      </div>
    );
  }

  const lineage = detail.lineage || detail.tables || [];
  const columnGroups = detail.columnGroups || [];
  const unmapped = detail.unmappedColumns || [];
  const keyTarget = detail.panelId || detail.componentKey || null;
  const canToggleKey = detail.kind === 'component' && keyTarget && typeof onSetKey === 'function';
  const showConsumers = (detail.kind === 'table' || detail.kind === 'field')
    && detail.consumers?.length;
  const consumersLabel = detail.kind === 'field' ? 'Components (refreshes)' : 'Consumers';
  const showColumnSections = detail.kind !== 'field';

  return (
    <div className={`talia-card talia-card--expandable dl-detail${expanded ? ' talia-card--expanded' : ''}${detail.coverageIssue ? ' dl-detail--issue' : ''}`}>
      <SubpanelExpandButton
        className="talia-card__expand-toggle"
        expanded={expanded}
        onToggle={onToggleExpand}
        label="details"
      />
      <header className="dl-detail__header talia-card__header">
        <div className="dl-detail__title-row">
          <h3 className="dl-detail__title talia-card__title">{detail.title}</h3>
          <CoverageBadges row={detail} />
        </div>
        <p className="dl-detail__subtitle">{detail.subtitle}</p>
        {canToggleKey ? (
          <label className="dl-key-toggle">
            <input
              type="checkbox"
              checked={Boolean(detail.isKey)}
              disabled={keySaving}
              onChange={(e) => onSetKey(keyTarget, e.target.checked)}
            />
            <span>Key panel</span>
          </label>
        ) : null}
      </header>
      <div className={`dl-detail__body${expanded ? ' dl-detail__body--expanded' : ''}`}>
        <div className="dl-detail__lead">
          {detail.coverageIssue ? (
            <div className="talia-callout talia-callout--warning dl-coverage-callout" role="status">
              Key panel lineage issue:
              {' '}
              {detail.coverageLabel || 'coverage gap'}
              . Highlighted for source remapping — not a runtime failure.
            </div>
          ) : null}
          {detail.summary?.length ? (
            <dl className="dl-summary">
              {detail.summary.map((item) => (
                <div key={item.label} className="dl-summary__item">
                  <dt>{item.label}</dt>
                  <dd>{item.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}

          {detail.notes?.length ? (
            <>
              <p className="dl-section-label">Notes</p>
              <ul className="dl-detail-list">
                {detail.notes.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </>
          ) : null}

          <p className="dl-section-label">Lineage (Synapse → Talia)</p>
          {lineage.length ? (
            <ul className="dl-lineage">
              {lineage.map((edge) => (
                <li key={edge.taliaTable || edge}>
                  <span className="dl-lineage__source">{edge.sourceLabel || '—'}</span>
                  <span className="dl-lineage__arrow" aria-hidden="true">→</span>
                  <code className="dl-lineage__talia">{edge.taliaTable}</code>
                </li>
              ))}
            </ul>
          ) : (
            <p className="dl-muted">No table lineage mapped.</p>
          )}

          {showConsumers ? (
            <>
              <p className="dl-section-label">{consumersLabel}</p>
              <ul className="dl-detail-list">
                {detail.consumers.map((c) => (
                  <li key={c.componentKey || c.panelId}>
                    {c.title}
                    {' '}
                    <span className="dl-muted">({c.openCount || 0} refreshes)</span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>

        {showColumnSections ? (
        <div className="dl-detail__columns">
          <p className="dl-section-label">Columns by table</p>
          {columnGroups.length ? (
            <div className="dl-column-groups">
              {columnGroups.map((group) => (
                <section key={group.table} className="dl-column-group">
                  <header className="dl-column-group__head">
                    <code>{group.table}</code>
                    {group.synapseSource ? (
                      <span className="dl-muted">{` ← ${group.synapseSource}`}</span>
                    ) : null}
                  </header>
                  <table className="dl-columns">
                    <thead>
                      <tr>
                        <th>Field</th>
                        <th>Provenance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.columns.map((col) => (
                        <tr key={`${group.table}-${col.name}`}>
                          <td>
                            <code>{col.name}</code>
                            {col.label ? <span className="dl-field-label">{col.label}</span> : null}
                          </td>
                          <td>{col.provenance}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              ))}
            </div>
          ) : (
            <p className="dl-muted">No table-attributed columns yet.</p>
          )}

          {unmapped.length ? (
            <section className="dl-column-group dl-column-group--unmapped">
              <header className="dl-column-group__head">Presenter / computed</header>
              <table className="dl-columns">
                <thead>
                  <tr>
                    <th>Field</th>
                    <th>Provenance</th>
                  </tr>
                </thead>
                <tbody>
                  {unmapped.map((col) => (
                    <tr key={`unmapped-${col.name}`}>
                      <td>
                        <code>{col.name}</code>
                        {col.label ? <span className="dl-field-label">{col.label}</span> : null}
                      </td>
                      <td>{col.provenance}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ) : null}
        </div>
        ) : null}
      </div>
    </div>
  );
};

const DataLineagePresenter = ({
  rows = [],
  orientation = 'tables',
  display = 'grid',
  roleFilter = '',
  userFilter = '',
  recency = '30d',
  scopeFilter = 'used',
  sharedOnly = false,
  sourceFilter = '',
  componentFilter = '',
  includeCoConsumers = false,
  viewsCoConsumers = false,
  onIncludeCoConsumers,
  showLogicalLinks = false,
  sourceOptions = [],
  componentOptions = [],
  categoryFilter = CATEGORY_FILTER_DEFAULT,
  categoryOptions = [],
  keyFilter = KEY_FILTER_DEFAULT,
  coverageFilter = COVERAGE_FILTER_DEFAULT,
  coverageSummary = null,
  userEmails = [],
  onRoleFilter,
  onUserFilter,
  onRecency,
  onScopeFilter,
  onSharedOnly,
  onSourceFilter,
  onComponentFilter,
  onCategoryFilter,
  onKeyFilter,
  onCoverageFilter,
  onSetKey,
  keySaving = false,
  selectedId,
  onSelect,
  detail,
  diagramModel = null,
  showFilters = true,
  showDetails = true,
  showProvenance = false,
  showColumnFilters = true,
  showLegends = true,
  reportShellClassName = 'talia-report',
  usageError = null,
  usageLoading = false,
  catalogGeneratedAt = null,
  remapDiffRows = [],
  panelInstanceId,
  panelComponentId,
}) => {
  const isRemapOrientation = orientation === 'need'
    || orientation === 'have'
    || orientation === 'diff';
  const tableRef = useRef(null);
  const instanceRef = useRef(null);
  const tableBuiltRef = useRef(false);
  const rowsRef = useRef(rows);
  const onSelectRef = useRef(onSelect);
  const stageRef = useRef(null);
  const diagramFrameRef = useRef(null);
  const { expandedKey, toggleExpandedKey } = useSubpanelExpansion(null);
  const detailExpanded = expandedKey === 'detail';
  const [sideWidth, setSideWidth] = useState(SIDE_WIDTH_DEFAULT);

  rowsRef.current = rows;
  onSelectRef.current = onSelect;

  useEffect(() => {
    if (!detail && detailExpanded) toggleExpandedKey('detail');
  }, [detail, detailExpanded, toggleExpandedKey]);

  const onResizeStart = useCallback((event) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = sideWidth;
    const stageWidth = stageRef.current?.getBoundingClientRect()?.width || 900;

    const onMove = (moveEvent) => {
      const delta = startX - moveEvent.clientX;
      const next = Math.min(
        SIDE_WIDTH_MAX,
        Math.max(SIDE_WIDTH_MIN, startWidth + delta),
      );
      const maxAllowed = Math.max(SIDE_WIDTH_MIN, Math.floor(stageWidth * 0.65));
      setSideWidth(Math.min(next, maxAllowed));
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }, [sideWidth]);

  const filtersLabel = useMemo(() => {
    const scope = SCOPE_OPTIONS.find((o) => o.id === scopeFilter)?.label || scopeFilter;
    const role = roleFilter || 'All roles';
    const user = userFilter || 'All users';
    const rec = RECENCY_OPTIONS.find((o) => o.id === recency)?.label || recency;
    const source = sourceFilter || 'All sources';
    const component = componentOptions.find((o) => o.id === componentFilter)?.title
      || (componentFilter ? componentFilter : 'All components');
    if (orientation === 'need') {
      return `Need · client data-access ask · first + seed domains`;
    }
    if (isRemapOrientation) {
      return `Remap · ${orientation} · first wave · ${source} · ${component}`;
    }
    if (orientation === 'fields') {
      return `${scope} · ${sharedOnly ? 'Shared only' : 'All fields'} · ${source} · ${component} · ${role} · ${user} · ${rec}`;
    }
    let category = 'All categories';
    if (categoryFilter === CATEGORY_FILTER_APPLICATION) category = 'Application';
    else if (categoryFilter === CATEGORY_FILTER_ADMIN) category = 'Admin';
    else if (categoryFilter && categoryFilter !== CATEGORY_FILTER_ALL) category = categoryFilter;
    const key = KEY_FILTER_OPTIONS.find((o) => o.id === keyFilter)?.label || keyFilter;
    const cov = COVERAGE_FILTER_OPTIONS.find((o) => o.id === coverageFilter)?.label || coverageFilter;
    return `${scope} · ${category} · ${key} · ${cov} · ${source} · ${component} · ${role} · ${user} · ${rec}`;
  }, [
    orientation,
    isRemapOrientation,
    scopeFilter,
    sharedOnly,
    sourceFilter,
    componentFilter,
    componentOptions,
    categoryFilter,
    keyFilter,
    coverageFilter,
    roleFilter,
    userFilter,
    recency,
  ]);

  useEffect(() => registerPanelDataExport({
    panelInstanceId,
    panelComponentId: panelComponentId || 'data-lineage',
    getPayload: async () => {
      if (orientation === 'need') {
        return payloadFromReport({
          title: 'Talia Data Lineage — Need data-access recommendation',
          markdown: buildNeedContractsMarkdown({
            wave: 'client',
            generatedAt: catalogGeneratedAt,
          }),
          columns: NEED_EXPORT_COLUMNS,
          rows: buildNeedExportRows(rows),
        });
      }
      if (isRemapOrientation) {
        const diffRows = orientation === 'diff' ? rows : (remapDiffRows || []);
        const markdown = [
          '# Diff remapping pack (internal)',
          '',
          'Reconcile preferred vs current Synapse feeds. Component / Key panel usage is for remapping workshops — not the client Need pack.',
          `Orientation: ${orientation}.`,
          catalogGeneratedAt ? `Catalog build: ${catalogGeneratedAt}` : '',
          '',
        ].filter(Boolean).join('\n');
        return payloadFromReport({
          title: 'Talia Data Lineage — Diff remapping pack',
          markdown,
          columns: REMAP_EXPORT_COLUMNS,
          rows: buildRemapExportRows(diffRows),
        });
      }
      let diagramSvg = '';
      const mermaidSource = diagramModel?.mermaidSource || '';
      if (mermaidSource && (diagramModel?.nodeCount || 0) > 0) {
        try {
          diagramSvg = await renderLineageDiagramSvg(
            toPrintableLineageDiagramSource(mermaidSource),
          );
        } catch {
          diagramSvg = '';
        }
        if (!diagramSvg) {
          const live = diagramFrameRef.current?.querySelector?.('.pd-mermaid svg');
          if (live) diagramSvg = live.outerHTML;
        }
      }
      return {
        title: detail?.title ? `Data Lineage — ${detail.title}` : 'Data Lineage',
        html: buildDataLineageExportHtml({
          detail,
          listRows: rows,
          orientation,
          filtersLabel,
          diagramSvg,
        }),
        columns: DATA_LINEAGE_EXPORT_COLUMNS,
        rows: buildDataLineageExportRows({
          detail,
          listRows: rows,
          orientation,
        }),
      };
    },
  }), [
    panelInstanceId,
    panelComponentId,
    detail,
    rows,
    orientation,
    isRemapOrientation,
    filtersLabel,
    diagramModel,
    remapDiffRows,
    catalogGeneratedAt,
  ]);

  const columns = useMemo(() => {
    if (orientation === 'components') return componentColumns;
    if (orientation === 'fields') return fieldColumns;
    if (orientation === 'need') return needColumns;
    if (orientation === 'have') return haveColumns;
    if (orientation === 'diff') return diffColumns;
    return tableColumns;
  }, [orientation]);

  const subtitle = useMemo(() => {
    if (orientation === 'need') {
      return `${rows.length} required concepts (first wave) · preferred Synapse sources`;
    }
    if (orientation === 'have') {
      const multi = rows.filter((r) => (r.candidateCount || 0) > 1).length;
      return `${rows.length} consumed fields · ${multi} with multiple source candidates`;
    }
    if (orientation === 'diff') {
      const open = rows.filter((r) => r.status && r.status !== 'aligned').length;
      return `${rows.length} concepts · ${open} need client action · export remapping pack via ⬇`;
    }
    const grain = orientation === 'components'
      ? 'components'
      : orientation === 'fields'
        ? 'fields'
        : 'tables';
    const used = rows.filter((r) => (r.usageCount || 0) > 0).length;
    return `${rows.length} ${grain} · ${used} with refreshes in window${usageLoading ? ' · updating usage…' : ''}`;
  }, [rows, orientation, usageLoading]);

  const orientationLabel = orientation === 'components'
    ? 'Components'
    : orientation === 'fields'
      ? 'Fields'
      : orientation === 'need'
        ? 'Need'
        : orientation === 'have'
          ? 'Have'
          : orientation === 'diff'
            ? 'Diff'
            : 'Tables';

  const displayLabel = display === 'table'
    ? 'Table'
    : display === 'diagram'
      ? 'Diagram'
      : 'Grid';

  // Rebuild Tabulator when orientation changes (different columns).
  useEffect(() => {
    if (display !== 'table') {
      if (instanceRef.current) {
        try { instanceRef.current.destroy(); } catch { /* noop */ }
        instanceRef.current = null;
        tableBuiltRef.current = false;
      }
      return undefined;
    }

    let cancelled = false;

    const initTable = async () => {
      if (!tableRef.current || cancelled) return;
      try {
        const Tabulator = await initTabulator();
        if (cancelled || !tableRef.current) return;

        if (instanceRef.current) {
          try { instanceRef.current.destroy(); } catch { /* noop */ }
          instanceRef.current = null;
        }

        instanceRef.current = new Tabulator(tableRef.current, getTabulatorOptions({
          data: [],
          columns,
          initialSort: orientation === 'fields'
            ? [
              { column: 'componentCount', dir: 'desc' },
              { column: 'usageCount', dir: 'desc' },
            ]
            : [{ column: 'usageCount', dir: 'desc' }],
          height: '100%',
          selectableRows: 1,
          resizableColumns: true,
          movableColumns: true,
          headerFilterLiveFilter: true,
          headerFilterLiveFilterDelay: 300,
          pagination: false,
          panelComponentId: panelComponentId || 'data-lineage',
          panelInstanceId: panelInstanceId || null,
        }));

        instanceRef.current.on('tableBuilt', () => {
          tableBuiltRef.current = true;
          const next = Array.isArray(rowsRef.current) ? rowsRef.current : [];
          const scroll = captureTableScroll(instanceRef.current);
          const refreshPromise = Promise.resolve(instanceRef.current.replaceData(next))
            .catch(() => { /* noop */ });
          afterTabulatorDataRefresh(instanceRef.current, refreshPromise, scroll);
        });

        instanceRef.current.on('rowClick', (_e, row) => {
          const data = row?.getData?.() || {};
          if (data.id) onSelectRef.current?.(data.id);
        });
      } catch (err) {
        console.error('[DataLineage] Error initializing table:', err);
      }
    };

    initTable();

    return () => {
      cancelled = true;
      tableBuiltRef.current = false;
      if (instanceRef.current) {
        try { instanceRef.current.destroy(); } catch { /* noop */ }
        instanceRef.current = null;
      }
    };
  }, [display, columns, orientation, panelComponentId, panelInstanceId]);

  useEffect(() => {
    const table = instanceRef.current;
    if (display !== 'table' || !table || !tableBuiltRef.current) return;
    const next = Array.isArray(rows) ? rows : [];
    const scroll = captureTableScroll(table);
    const refreshPromise = Promise.resolve(table.replaceData(next)).catch(() => { /* noop */ });
    afterTabulatorDataRefresh(table, refreshPromise, scroll);
  }, [rows, display]);

  useEffect(() => {
    const root = tableRef.current?.closest?.('.talia-report') || null;
    if (!root) return;
    root.classList.toggle('talia-column-filters-hidden', showColumnFilters === false);
  }, [showColumnFilters, display]);

  const shellClass = [
    'focus-panel',
    'data-lineage',
    reportShellClassName || 'talia-report',
  ].filter(Boolean).join(' ');

  return (
    <div
      className={shellClass}
      role="region"
      aria-label="Data lineage"
      data-panel-instance-id={panelInstanceId || undefined}
      data-panel-component-id={panelComponentId || undefined}
    >
      <header className="talia-report__header">
        <div className="talia-report__header-left">
          <h2 className="talia-report__title">Data Lineage</h2>
          <p className="talia-report__subtitle">
            {subtitle}
            {' · '}
            {orientationLabel}
            {' / '}
            {displayLabel}
            {' (Views)'}
            {display === 'diagram' ? ' · Source lineage — not FK relationships' : ''}
            {display === 'diagram' && includeCoConsumers && componentFilter
              ? ' · Co-consumers on'
              : ''}
            {display === 'diagram' && showLogicalLinks
              ? ' · Logical links (advisory)'
              : ''}
          </p>
        </div>
      </header>

      {showFilters ? (
        <div className="talia-report-filters data-lineage__filters" aria-label="Data lineage filters">
          {!isRemapOrientation ? (
          <div className="talia-report-filters__group talia-report-filters__group--inline">
            <label className="talia-report-filters__label" htmlFor="dl-scope">Data</label>
            <select
              id="dl-scope"
              className="talia-report-filters__input"
              value={scopeFilter}
              onChange={(e) => onScopeFilter?.(e.target.value)}
            >
              {SCOPE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>{opt.label}</option>
              ))}
            </select>
          </div>
          ) : (
          <div className="talia-report-filters__group talia-report-filters__group--inline">
            <span className="talia-report-filters__label">
              {orientation === 'need' ? 'Need ask' : 'Remap'}
            </span>
            <span className="talia-report-filters__value">
              {orientation === 'need'
                ? 'Client data-access recommendation · frequency · reason · modelling priority (first + seed)'
                : 'Have / Diff (Views → Orientation) · internal remapping · first-wave domains'}
            </span>
          </div>
          )}
          <div className="talia-report-filters__group talia-report-filters__group--inline">
            <label className="talia-report-filters__label" htmlFor="dl-source">Source</label>
            <select
              id="dl-source"
              className="talia-report-filters__input"
              value={sourceFilter}
              onChange={(e) => onSourceFilter?.(e.target.value)}
            >
              <option value="">All sources</option>
              {sourceOptions.map((src) => (
                <option key={src} value={src}>{src}</option>
              ))}
            </select>
          </div>
          <div className="talia-report-filters__group talia-report-filters__group--inline">
            <label className="talia-report-filters__label" htmlFor="dl-component">Component</label>
            <select
              id="dl-component"
              className="talia-report-filters__input"
              value={componentFilter}
              onChange={(e) => onComponentFilter?.(e.target.value)}
            >
              <option value="">All components</option>
              {componentOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>{opt.title}</option>
              ))}
            </select>
          </div>
          {componentFilter ? (
            <div className="talia-report-filters__group talia-report-filters__group--inline">
              <label
                className="talia-report-filters__label"
                htmlFor="dl-co-consumers"
                title={viewsCoConsumers
                  ? 'Also on in Views → Co-consumers (turn off there to disable)'
                  : 'Show other panels that share these tables/fields'}
              >
                <input
                  id="dl-co-consumers"
                  type="checkbox"
                  checked={Boolean(includeCoConsumers)}
                  disabled={Boolean(viewsCoConsumers)}
                  onChange={(e) => onIncludeCoConsumers?.(e.target.checked)}
                />
                {' '}
                Co-consumers
              </label>
            </div>
          ) : null}
          {orientation === 'fields' ? (
            <div className="talia-report-filters__group talia-report-filters__group--inline">
              <label className="talia-report-filters__label" htmlFor="dl-shared">
                <input
                  id="dl-shared"
                  type="checkbox"
                  checked={Boolean(sharedOnly)}
                  onChange={(e) => onSharedOnly?.(e.target.checked)}
                />
                {' '}
                Shared only
              </label>
            </div>
          ) : null}
          {orientation === 'components' ? (
            <>
              <div className="talia-report-filters__group talia-report-filters__group--inline">
                <label className="talia-report-filters__label" htmlFor="dl-category">Category</label>
                <select
                  id="dl-category"
                  className="talia-report-filters__input"
                  value={categoryFilter}
                  onChange={(e) => onCategoryFilter?.(e.target.value)}
                >
                  <option value={CATEGORY_FILTER_ALL}>All</option>
                  <option value={CATEGORY_FILTER_APPLICATION}>Application</option>
                  <option value={CATEGORY_FILTER_ADMIN}>Admin</option>
                  {categoryOptions
                    .filter((cat) => String(cat).trim().toLowerCase() !== 'admin')
                    .map((cat) => (
                      <option key={cat} value={cat}>{cat}</option>
                    ))}
                </select>
              </div>
              <div className="talia-report-filters__group talia-report-filters__group--inline">
                <label className="talia-report-filters__label" htmlFor="dl-key">Key</label>
                <select
                  id="dl-key"
                  className="talia-report-filters__input"
                  value={keyFilter}
                  onChange={(e) => onKeyFilter?.(e.target.value)}
                >
                  {KEY_FILTER_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>{opt.label}</option>
                  ))}
                </select>
              </div>
              <div className="talia-report-filters__group talia-report-filters__group--inline">
                <label className="talia-report-filters__label" htmlFor="dl-coverage">Coverage</label>
                <select
                  id="dl-coverage"
                  className="talia-report-filters__input"
                  value={coverageFilter}
                  onChange={(e) => onCoverageFilter?.(e.target.value)}
                >
                  {COVERAGE_FILTER_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>{opt.label}</option>
                  ))}
                </select>
              </div>
            </>
          ) : null}
          <div className="talia-report-filters__group talia-report-filters__group--inline">
            <label className="talia-report-filters__label" htmlFor="dl-role">Role</label>
            <select
              id="dl-role"
              className="talia-report-filters__input"
              value={roleFilter}
              onChange={(e) => onRoleFilter?.(e.target.value)}
            >
              <option value="">All roles</option>
              {ROLE_FILTER_OPTIONS.filter(Boolean).map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </div>
          <div className="talia-report-filters__group talia-report-filters__group--inline">
            <label className="talia-report-filters__label" htmlFor="dl-user">User</label>
            <select
              id="dl-user"
              className="talia-report-filters__input"
              value={userFilter}
              onChange={(e) => onUserFilter?.(e.target.value)}
            >
              <option value="">All users</option>
              {userEmails.map((email) => (
                <option key={email} value={email}>{email}</option>
              ))}
            </select>
          </div>
          <div className="talia-report-filters__group talia-report-filters__group--inline">
            <label className="talia-report-filters__label" htmlFor="dl-recency">Recency</label>
            <select
              id="dl-recency"
              className="talia-report-filters__input"
              value={recency}
              onChange={(e) => onRecency?.(e.target.value)}
            >
              {RECENCY_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>{opt.label}</option>
              ))}
            </select>
          </div>
        </div>
      ) : null}

      {usageError ? (
        <div className="talia-callout" role="status">
          Usage aggregates unavailable:
          {' '}
          {usageError}
        </div>
      ) : null}

      {coverageSummary?.keyIssueCount > 0 ? (
        <div className="talia-callout talia-callout--warning" role="status">
          {coverageSummary.keyIssueCount}
          {' '}
          key panel
          {coverageSummary.keyIssueCount === 1 ? '' : 's'}
          {' '}
          with lineage gaps
          {coverageSummary.keyCount != null ? ` (${coverageSummary.keyCount} key total)` : ''}
          . Highlighted for source remapping — not a runtime failure.
        </div>
      ) : coverageSummary?.keyCount > 0 ? (
        <div className="talia-callout" role="status">
          {coverageSummary.keyCount}
          {' '}
          key panel
          {coverageSummary.keyCount === 1 ? '' : 's'}
          {' tracked'}
          {coverageSummary.suggestedCount
            ? ` · ${coverageSummary.suggestedCount} suggested from 4-week refreshes`
            : ''}
          .
        </div>
      ) : null}

      <main className="talia-report__content">
        <div
          ref={stageRef}
          className={[
            'dl-stage',
            showDetails ? '' : 'dl-stage--details-hidden',
            detailExpanded ? 'dl-stage--detail-expanded' : '',
          ].filter(Boolean).join(' ')}
          style={showDetails && !detailExpanded ? { '--dl-side-width': `${sideWidth}px` } : undefined}
        >
          <div className="dl-main">
            {display === 'diagram' ? (
              <div className="dl-diagram-wrap">
                {diagramModel?.truncated ? (
                  <div className="talia-callout" role="status">
                    Component nodes omitted to keep the diagram readable — set the Component filter
                    (or switch Orientation to Components) to include them.
                  </div>
                ) : null}
                {showLogicalLinks ? (
                  <div className="talia-callout" role="status">
                    Logical links are advisory Talia↔Talia relationships for remapping discussion —
                    not Synapse FKs and not used at runtime. Only drawn when both tables are already
                    on the canvas
                    {diagramModel?.logicalLinkCount
                      ? ` (${diagramModel.logicalLinkCount} visible).`
                      : ' (none for current filters).'}
                  </div>
                ) : null}
                {componentFilter && !includeCoConsumers && display === 'diagram' ? (
                  <div className="talia-callout" role="status">
                    Showing only the selected component. Enable Co-consumers
                    (or Views → Co-consumers) to see other panels that share these tables/fields.
                  </div>
                ) : null}
                <LineageDiagramFrame
                  frameRef={diagramFrameRef}
                  source={diagramModel?.mermaidSource || ''}
                  nodeToRowId={diagramModel?.nodeToRowId || {}}
                  labelToRowId={diagramModel?.labelToRowId || {}}
                  onNodeSelect={onSelect}
                  showLegends={showLegends}
                />
              </div>
            ) : display === 'grid' ? (
              <div className="dl-grid" role="list">
                {rows.map((row) => (
                  <LineageCard
                    key={row.id}
                    row={row}
                    orientation={orientation}
                    selected={row.id === selectedId}
                    onSelect={onSelect}
                  />
                ))}
              </div>
            ) : (
              <div className="dl-table-wrap">
                <div ref={tableRef} className="focus-panel__table" />
              </div>
            )}
          </div>

          {showDetails && !detailExpanded ? (
            <button
              type="button"
              className="dl-resize-handle"
              aria-label="Resize details panel"
              title="Drag to resize details"
              onPointerDown={onResizeStart}
            />
          ) : null}

          <ReportDataDetails visible={showDetails} className="dl-side">
            {detail ? (
              <DetailBody
                detail={detail}
                expanded={detailExpanded}
                onToggleExpand={() => toggleExpandedKey('detail')}
                onSetKey={onSetKey}
                keySaving={keySaving}
              />
            ) : (
              <div className="dl-empty-side">
                <p className="dl-muted">
                  {orientation === 'diff'
                    ? 'Select a Diff row for preferred vs current sources, point-in-time need, and the remapping action.'
                    : orientation === 'need'
                      ? 'Select a Need concept for reason, frequency, modelling priority, and preferred Synapse feed.'
                      : orientation === 'have'
                        ? 'Select a Have field to see every source candidate Talia currently consumes.'
                        : orientation === 'fields'
                          ? 'Select a field to see source and components with refresh counts.'
                          : 'Select a card or row to inspect Synapse → Talia → columns.'}
                </p>
              </div>
            )}
          </ReportDataDetails>
        </div>

        <ReportProvenance visible={showProvenance}>
          <p>
            Primary edge is Synapse → Talia from sync.config (
            <code>DATA_LINEAGE_SYNC_SOURCES</code>
            ) with
            {' '}
            <code>tableSources</code>
            fallback.
            {' '}
            <code>etl_table_parameters</code>
            {' '}
            is a Seaware/original reference only. Need is the client data-access recommendation
            (frequency, reason, modelling priority) from
            {' '}
            <code>dataLineageNeedCatalog</code>
            {' '}
            (first + seed domains — not the full estate). Have / Diff reconcile multi-candidate
            remapping internally. Export Need or Diff via the tab ⬇ control. Catalog build
            {' '}
            <code>{catalogGeneratedAt || 'unknown'}</code>
            . See Documents
            {' '}
            <strong>D015</strong>
            {' / '}
            <strong>D018</strong>
            .
          </p>
        </ReportProvenance>
      </main>
    </div>
  );
};

export default DataLineagePresenter;
