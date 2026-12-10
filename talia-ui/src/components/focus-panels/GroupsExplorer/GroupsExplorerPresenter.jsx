/**
 * Groups Explorer Presenter — GRM table with Full/Compact density + details card.
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { afterTabulatorDataRefresh } from '../../../hooks/useTabulatorLayoutSync';
import {
  bindTabulatorRowSelectionHandlers,
  captureTableScroll,
  getTabulatorOptions,
  initTabulator,
  restoreTableScrollSoon,
} from '../../../lib/tabulatorConfig';
import { useReportShellOptions } from '../../../hooks/useReportShellOptions';
import {
  chainRowFormatters,
  createReferenceRowFormatter,
  refreshReferenceRowClasses,
} from '../../../lib/tabulatorReferenceSelection';
import { clipAnchorRectToViewport } from '../../../lib/clipAnchorRect';
import { formatDayMonYy } from '../../../lib/dateFormat';
import {
  clearExternalSelectionReveal,
  shouldScrollRevealSelection,
} from '../../../lib/selectionViewport';
import ReportSnapshot from '../../shared/ReportSnapshot';
import ReportProvenance from '../../shared/ReportProvenance';
import ReportDataDetails from '../../shared/ReportDataDetails';
import HoverPreview from '../../shared/HoverPreview';
import { formatMrPct } from './groupsMaterialisation';
import { truncateCompactAgencyName } from './groupsExplorerTransform';
import './groups-explorer.css';

const formatInt = (value) => {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  return Number(value).toLocaleString(undefined, { maximumFractionDigits: 0 });
};

const formatEur = (value) => {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  return Number(value).toLocaleString(undefined, {
    style: 'currency',
    currency: 'EUR',
    maximumFractionDigits: 0,
  });
};

const withTip = (text, title) => {
  const el = document.createElement('span');
  el.className = 'groups-explorer__tip';
  el.textContent = text == null || text === '' ? '—' : String(text);
  if (title) el.title = title;
  return el;
};

const formatRiskCell = (cell) => {
  const weak = cell.getValue() === true;
  const el = document.createElement('span');
  el.className = weak
    ? 'groups-explorer__badge groups-explorer__badge--weak'
    : 'groups-explorer__badge';
  el.textContent = weak ? 'Weak' : 'OK';
  const flags = cell.getRow()?.getData?.()?.performance_flags || [];
  el.title = flags.length ? flags.join(', ') : 'Within norms';
  return el;
};

/** Compact: Dep / Group ID / truncated agency (HoverPreview carries agency details). */
const formatCompactGroupCell = (cell) => {
  const row = cell.getRow()?.getData?.() || {};
  const fullAgency = String(row.agency_name || '').trim();
  const agencyLabel = truncateCompactAgencyName(fullAgency, 20)
    || (row.agency_id ? String(row.agency_id) : '');

  const el = document.createElement('div');
  el.className = 'groups-explorer__stack';

  const dep = document.createElement('span');
  dep.className = 'groups-explorer__stack-primary';
  dep.textContent = formatDayMonYy(row.sail_date_from, '—');

  const gid = document.createElement('span');
  gid.className = 'groups-explorer__stack-secondary';
  gid.textContent = row.group_id || '—';

  el.appendChild(dep);
  el.appendChild(gid);

  if (agencyLabel) {
    const agency = document.createElement('span');
    agency.className = 'groups-explorer__stack-agency';
    agency.textContent = agencyLabel;
    el.appendChild(agency);
  }

  return el;
};

const GroupsExplorerAgencyHover = ({ row = null }) => {
  if (!row) {
    return (
      <div className="groups-explorer-hover" role="status">
        <p className="groups-explorer-hover__empty">No agency detail</p>
      </div>
    );
  }
  const agencyName = String(row.agency_name || '').trim();
  const agencyId = row.agency_id != null ? String(row.agency_id).trim() : '';
  return (
    <div className="groups-explorer-hover" role="region" aria-label="Agency details">
      <p className="groups-explorer-hover__name">
        {agencyName || (agencyId ? `Agency ${agencyId}` : 'No agency')}
      </p>
      <dl className="groups-explorer-hover__meta">
        {agencyId ? (
          <>
            <dt>Agency ID</dt>
            <dd>{agencyId}</dd>
          </>
        ) : null}
        {row.market ? (
          <>
            <dt>Market</dt>
            <dd>{row.market}</dd>
          </>
        ) : null}
        {row.group_id ? (
          <>
            <dt>Group</dt>
            <dd>{row.group_id}</dd>
          </>
        ) : null}
        {row.sail_code ? (
          <>
            <dt>Sail</dt>
            <dd>{row.sail_code}</dd>
          </>
        ) : null}
        {row.sail_date_from ? (
          <>
            <dt>Departure</dt>
            <dd>{formatDayMonYy(row.sail_date_from, '—')}</dd>
          </>
        ) : null}
      </dl>
    </div>
  );
};

const buildGroupsColumns = ({ isCompact, showColumnFilters }) => {
  const riskCol = {
    field: 'non_performant',
    title: 'Risk',
    width: isCompact ? 64 : 72,
    hozAlign: 'center',
    headerFilter: showColumnFilters ? 'list' : false,
    headerFilterParams: { values: { true: 'Weak', false: 'OK' } },
    formatter: formatRiskCell,
  };

  if (isCompact) {
    return [
      {
        field: 'group_id',
        title: 'Group',
        titleLong: 'Departure / Group / Agency',
        minWidth: 108,
        widthGrow: 1,
        headerFilter: showColumnFilters ? 'input' : false,
        formatter: formatCompactGroupCell,
      },
      {
        ...riskCol,
        width: 52,
      },
      {
        field: 'requested_cabins',
        title: 'Req',
        titleLong: 'Requested cabins',
        hozAlign: 'right',
        width: 40,
        formatter: (cell) => formatInt(cell.getValue()),
      },
      {
        field: 'reserved_cabins',
        title: 'Res',
        titleLong: 'Reserved cabins',
        hozAlign: 'right',
        width: 40,
        formatter: (cell) => formatInt(cell.getValue()),
      },
      {
        field: 'talia_mr',
        title: 'MR',
        titleLong: 'Talia materialisation rate',
        hozAlign: 'right',
        width: 44,
        formatter: (cell) => {
          const row = cell.getRow()?.getData?.() || {};
          return withTip(
            formatMrPct(cell.getValue()),
            `Talia ${formatMrPct(row.talia_mr)} · Source ${formatMrPct(row.source_mr)}${row.mr_reason ? `\n${row.mr_reason}` : ''}`
          );
        },
      },
      {
        field: 'value_at_risk',
        title: 'At risk',
        hozAlign: 'right',
        width: 70,
        formatter: (cell) => formatEur(cell.getValue()),
      },
    ];
  }

  return [
    {
      field: 'sail_date_from',
      title: 'Dep',
      width: 72,
      formatter: (cell) => formatDayMonYy(cell.getValue(), '—'),
    },
    {
      field: 'group_id',
      title: 'Group',
      width: 88,
      headerFilter: showColumnFilters ? 'input' : false,
    },
    riskCol,
    {
      field: 'agency_name',
      title: 'Agency',
      minWidth: 110,
      headerFilter: showColumnFilters ? 'input' : false,
      formatter: (cell) => {
        const row = cell.getRow()?.getData?.() || {};
        const name = cell.getValue() || row.agency_id || '—';
        return withTip(name, row.agency_id ? `Agency ${row.agency_id}` : '');
      },
    },
    {
      field: 'requested_cabins',
      title: 'Req',
      titleLong: 'Requested cabins',
      hozAlign: 'right',
      width: 52,
      formatter: (cell) => formatInt(cell.getValue()),
    },
    {
      field: 'reserved_cabins',
      title: 'Res',
      titleLong: 'Reserved / named booked cabins',
      hozAlign: 'right',
      width: 52,
      formatter: (cell) => formatInt(cell.getValue()),
    },
    {
      field: 'source_mr',
      title: 'Src',
      titleLong: 'Source MR (display only)',
      hozAlign: 'right',
      width: 52,
      formatter: (cell) => withTip(
        formatMrPct(cell.getValue()),
        'Source probability — display only'
      ),
    },
    {
      field: 'talia_mr',
      title: 'Talia',
      titleLong: 'Talia materialisation rate',
      hozAlign: 'right',
      width: 56,
      formatter: (cell) => {
        const row = cell.getRow()?.getData?.() || {};
        return withTip(formatMrPct(cell.getValue()), row.mr_reason || 'Talia MR');
      },
    },
    {
      field: 'value_at_risk',
      title: 'At risk',
      hozAlign: 'right',
      width: 84,
      formatter: (cell) => formatEur(cell.getValue()),
    },
  ];
};

const GroupsExplorerPresenter = ({
  rows = [],
  snapshot = {},
  selectedSailCode = null,
  selectedGroupKey = null,
  selectedRow: selectedRowProp = null,
  onSelectGroup,
  panelInstanceId,
  panelComponentId,
}) => {
  const tableRef = useRef(null);
  const instanceRef = useRef(null);
  const selectedGroupKeyRef = useRef(selectedGroupKey);
  const onSelectGroupRef = useRef(onSelectGroup);
  selectedGroupKeyRef.current = selectedGroupKey;
  onSelectGroupRef.current = onSelectGroup;

  const {
    showSnapshot,
    showDetails,
    showProvenance,
    showColumnFilters,
    showTooltip,
    isCompact,
    reportShellClassName,
  } = useReportShellOptions(
    panelComponentId || 'groups-explorer',
    panelInstanceId
  );

  const showTooltipRef = useRef(showTooltip);
  showTooltipRef.current = showTooltip;
  const [hoverPreview, setHoverPreview] = useState(null);

  useEffect(() => {
    if (!showTooltip) setHoverPreview(null);
  }, [showTooltip]);

  const columns = useMemo(
    () => buildGroupsColumns({ isCompact, showColumnFilters }),
    [isCompact, showColumnFilters]
  );

  const isFocusRow = (data) => {
    const key = selectedGroupKeyRef.current;
    if (!key || !data) return false;
    return data.group_key === key || String(data.group_id || '') === key;
  };

  const scrollSelectedIntoView = (table) => {
    const key = selectedGroupKeyRef.current;
    if (!table || !key) return false;
    // Local activate+select keeps viewport; only external Link may reveal.
    if (!shouldScrollRevealSelection({ panelInstanceId })) {
      refreshReferenceRowClasses(table, isFocusRow);
      return false;
    }
    const rowsNow = typeof table.getRows === 'function' ? (table.getRows() || []) : [];
    let match = rowsNow.find((row) => {
      const data = row?.getData?.() || {};
      return data.group_key === key || String(data.group_id || '') === key;
    });
    if (!match && typeof table.getData === 'function') {
      const idx = (table.getData() || []).findIndex((row) => (
        row?.group_key === key || String(row?.group_id || '') === key
      ));
      if (idx >= 0) {
        try {
          table.scrollToRow?.(idx, 'center', false);
          refreshReferenceRowClasses(table, isFocusRow);
          clearExternalSelectionReveal(panelInstanceId);
          return true;
        } catch {
          /* fall through */
        }
      }
    }
    if (!match) return false;
    const reveal = () => {
      match.getElement?.()?.scrollIntoView?.({ block: 'center', inline: 'nearest' });
    };
    try {
      if (typeof match.scrollTo === 'function') {
        Promise.resolve(match.scrollTo('center', false)).then(reveal).catch(reveal);
      } else {
        reveal();
      }
    } catch {
      reveal();
    }
    refreshReferenceRowClasses(table, isFocusRow);
    clearExternalSelectionReveal(panelInstanceId);
    return true;
  };

  const unbindSelectionRef = useRef(() => {});

  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      if (!tableRef.current) return;
      const Tabulator = await initTabulator();
      if (cancelled || !tableRef.current) return;
      if (instanceRef.current) {
        const table = instanceRef.current;
        const key = selectedGroupKeyRef.current;
        const scroll = captureTableScroll(table);
        table.setColumns(columns);
        const refresh = table.replaceData(rows);
        if (key && shouldScrollRevealSelection({ panelInstanceId })) {
          // External Link — reveal selected row (do not restore prior scroll).
          const finish = () => {
            if (cancelled) return;
            refreshReferenceRowClasses(table, isFocusRow);
            scrollSelectedIntoView(table);
            if (typeof window !== 'undefined') {
              window.requestAnimationFrame(() => scrollSelectedIntoView(table));
              window.setTimeout(() => scrollSelectedIntoView(table), 80);
            }
          };
          Promise.resolve(refresh).then(finish).catch(finish);
        } else {
          afterTabulatorDataRefresh(table, refresh, scroll);
          Promise.resolve(refresh).then(() => {
            if (!cancelled) refreshReferenceRowClasses(table, isFocusRow);
          }).catch(() => {
            if (!cancelled) refreshReferenceRowClasses(table, isFocusRow);
          });
        }
        return;
      }
      instanceRef.current = new Tabulator(tableRef.current, getTabulatorOptions({
        data: rows,
        columns,
        layout: isCompact ? 'fitColumns' : 'fitDataStretch',
        placeholder: selectedSailCode
          ? 'No group commitments for this sailing'
          : 'Select a sailing',
        selectableRows: 1,
        panelInstanceId,
        panelComponentId: panelComponentId || 'groups-explorer',
        exportTitle: 'Groups Explorer',
        initialSort: [{ column: 'value_at_risk', dir: 'desc' }],
        rowFormatter: chainRowFormatters(createReferenceRowFormatter(isFocusRow)),
      }));
      unbindSelectionRef.current = bindTabulatorRowSelectionHandlers(instanceRef.current, {
        panelInstanceId,
        onSelect: (data) => onSelectGroupRef.current?.(data),
      });
      instanceRef.current.on('rowMouseEnter', (_event, row) => {
        if (!showTooltipRef.current) {
          setHoverPreview(null);
          return;
        }
        const rowData = row?.getData?.() || null;
        if (!rowData) {
          setHoverPreview(null);
          return;
        }
        const element = row.getElement?.();
        const rowRect = element?.getBoundingClientRect?.();
        const rect = clipAnchorRectToViewport(rowRect, tableRef.current);
        if (!rect || rect.width <= 0 || rect.height <= 0) {
          setHoverPreview(null);
          return;
        }
        setHoverPreview({ row: rowData, rect });
      });
      instanceRef.current.on('rowMouseLeave', () => {
        setHoverPreview(null);
      });
      if (selectedGroupKeyRef.current && shouldScrollRevealSelection({ panelInstanceId })) {
        window.requestAnimationFrame(() => scrollSelectedIntoView(instanceRef.current));
        window.setTimeout(() => scrollSelectedIntoView(instanceRef.current), 80);
      }
    };
    init();
    return () => {
      cancelled = true;
    };
  }, [columns, isCompact, panelComponentId, panelInstanceId, rows, selectedSailCode]);

  useEffect(() => {
    const table = instanceRef.current;
    const scroll = captureTableScroll(table);
    refreshReferenceRowClasses(table, isFocusRow);
    if (!selectedGroupKey || !table) {
      // Details card height changes on select can reflow Tabulator — keep the viewport.
      restoreTableScrollSoon(scroll);
      return undefined;
    }
    if (!shouldScrollRevealSelection({ panelInstanceId })) {
      restoreTableScrollSoon(scroll);
      return undefined;
    }
    scrollSelectedIntoView(table);
    const timers = [];
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => scrollSelectedIntoView(table));
      timers.push(window.setTimeout(() => scrollSelectedIntoView(table), 80));
      timers.push(window.setTimeout(() => scrollSelectedIntoView(table), 200));
    }
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [panelInstanceId, selectedGroupKey, rows]);

  useEffect(() => () => {
    unbindSelectionRef.current?.();
    unbindSelectionRef.current = () => {};
    setHoverPreview(null);
    try { instanceRef.current?.destroy?.(); } catch { /* noop */ }
    instanceRef.current = null;
  }, []);

  // Prefer container-resolved row (includes linked stub when not in reservation extract).
  const selectedRow = selectedRowProp
    || rows.find((row) => (
      row.group_key === selectedGroupKey || String(row.group_id) === selectedGroupKey
    ))
    || null;

  return (
    <div className={`focus-panel talia-report groups-explorer${isCompact ? ' groups-explorer--compact' : ''}${reportShellClassName ? ` ${reportShellClassName}` : ''}`}>
      <header className="talia-report__header">
        <h2 className="talia-report__title">Groups Explorer</h2>
        <p className="talia-report__subtitle">
          Group risk · commitment & materialisation
          {selectedSailCode ? ` · ${selectedSailCode}` : ''}
        </p>
      </header>

      <div className="talia-callout groups-explorer__callout" role="note">
        Source MR is warehouse display-only. Talia MR is computed separately and drives Potential / at-risk.
        Hover Talia / Group for reasons and IDs.
      </div>

      <ReportSnapshot
        visible={showSnapshot}
        items={[
          { key: 'groups', label: 'Groups', value: formatInt(snapshot.group_count) },
          { key: 'req', label: 'Req C', value: formatInt(snapshot.requested_cabins) },
          {
            key: 'mr',
            label: 'MR',
            value: formatMrPct(snapshot.portfolio_mr),
            tone: snapshot.portfolio_mr != null && snapshot.portfolio_mr < 0.4 ? 'negative' : 'neutral',
          },
          {
            key: 'risk',
            label: 'At risk',
            value: formatEur(snapshot.value_at_risk_eur),
            tone: snapshot.value_at_risk_eur > 0 ? 'negative' : 'neutral',
            concern: snapshot.weak_count > 0,
          },
          {
            key: 'weak',
            label: 'Weak',
            value: formatInt(snapshot.weak_count),
            tone: snapshot.weak_count ? 'negative' : 'positive',
          },
        ]}
      />

      <main className="talia-report__content groups-explorer__content">
        <div ref={tableRef} className="talia-table groups-explorer__table" role="grid" />

        <ReportDataDetails visible={showDetails} className="groups-explorer__details">
          {selectedRow ? (
            <article className="talia-card groups-explorer__card" aria-label={`Group ${selectedRow.group_id}`}>
              <header className="groups-explorer__card-header">
                <div className="groups-explorer__card-title">
                  <span className={selectedRow.non_performant
                    ? 'groups-explorer__badge groups-explorer__badge--weak'
                    : 'groups-explorer__badge'}
                  >
                    {selectedRow.non_performant ? 'Weak' : 'OK'}
                  </span>
                  <strong>{selectedRow.group_id}</strong>
                  <span className="groups-explorer__card-meta">
                    {formatDayMonYy(selectedRow.sail_date_from, '—')}
                    {selectedRow.sail_code ? ` · ${selectedRow.sail_code}` : ''}
                  </span>
                </div>
                <p className="groups-explorer__card-agency">
                  {selectedRow.agency_name || selectedRow.agency_id || '—'}
                </p>
              </header>
              <div className="groups-explorer__card-metrics">
                <div><span className="groups-explorer__card-label">Req / Res</span><span>{formatInt(selectedRow.requested_pax)} / {formatInt(selectedRow.reserved_pax)} pax</span></div>
                <div><span className="groups-explorer__card-label">Cabins</span><span>{formatInt(selectedRow.requested_cabins)} / {formatInt(selectedRow.reserved_cabins)}</span></div>
                <div><span className="groups-explorer__card-label">Value</span><span>{formatEur(selectedRow.group_value_eur)}</span></div>
                <div><span className="groups-explorer__card-label">At risk</span><span className={selectedRow.value_at_risk > 0 ? 'groups-explorer__card-neg' : ''}>{formatEur(selectedRow.value_at_risk)}</span></div>
                <div><span className="groups-explorer__card-label">Source MR</span><span>{formatMrPct(selectedRow.source_mr)}</span></div>
                <div><span className="groups-explorer__card-label">Talia MR</span><span>{formatMrPct(selectedRow.talia_mr)}</span></div>
                <div><span className="groups-explorer__card-label">Potential</span><span>{formatInt(selectedRow.potential_pax)}</span></div>
                <div><span className="groups-explorer__card-label">Status</span><span>{selectedRow.status_mix || '—'}</span></div>
                {selectedRow.mr_peer_level != null ? (
                  <div>
                    <span className="groups-explorer__card-label">Peer match</span>
                    <span>
                      L{selectedRow.mr_peer_level}
                      {selectedRow.mr_peer_sample != null ? ` · n=${selectedRow.mr_peer_sample}` : ''}
                    </span>
                  </div>
                ) : null}
                {selectedRow.mr_review_priority?.level ? (
                  <div>
                    <span className="groups-explorer__card-label">Review</span>
                    <span>{selectedRow.mr_review_priority.level}</span>
                  </div>
                ) : null}
              </div>
              <div className="groups-explorer__card-notes">
                <div>
                  <span className="groups-explorer__card-label">Reasons</span>
                  <p>{selectedRow.mr_reason || '—'}</p>
                </div>
                <div>
                  <span className="groups-explorer__card-label">Flags</span>
                  <p>{(selectedRow.performance_flags || []).join(', ') || 'None'}</p>
                </div>
                {selectedRow.mr_review_priority?.reasons?.length ? (
                  <div>
                    <span className="groups-explorer__card-label">Review reasons</span>
                    <p>{selectedRow.mr_review_priority.reasons.join(' · ')}</p>
                  </div>
                ) : null}
              </div>
            </article>
          ) : (
            <div className="talia-card groups-explorer__card groups-explorer__card--empty">
              <p className="groups-explorer__hint">Select a group row for detail.</p>
            </div>
          )}
        </ReportDataDetails>

        <ReportProvenance visible={showProvenance}>
          <p>
            Groups roll up from <code>reservation</code> (including <code>fact_group_alloc</code> OF rows)
            by <code>group_id</code>. Source MR uses warehouse probabilities.
            Talia MR is model-aware (Views → MR model). MR01 blends named progress with a prior; MR02 uses a
            peer-match prior (D006 guest proxy). Both stay independent of source probability (with optional
            MR01 distress rules). Agency history and peerset benchmarks arrive via the MR02 peer pool.
          </p>
        </ReportProvenance>
      </main>

      <HoverPreview
        open={Boolean(showTooltip && hoverPreview?.row)}
        anchorRect={hoverPreview?.rect || null}
        containRef={tableRef}
        placement="right"
        onRequestClose={() => setHoverPreview(null)}
      >
        <GroupsExplorerAgencyHover row={hoverPreview?.row || null} />
      </HoverPreview>
    </div>
  );
};

export default GroupsExplorerPresenter;
