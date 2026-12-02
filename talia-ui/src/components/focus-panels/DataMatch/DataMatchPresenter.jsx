/**
 * Data Match Presenter — sail × source-table completeness matrix.
 * Report-shell: Nested/Flat, Snapshot, Details (mismatch cards), Provenance.
 */

import React, { useRef, useEffect, useMemo, useCallback, useState } from 'react';
import { initTabulator, getTabulatorOptions } from '../../../lib/tabulatorConfig';
import { emitSailSelect } from '../../../lib/eventBus';
import { formatDayMon, formatMonYear } from '../../../lib/dateFormat';
import { useReportShellOptions } from '../../../hooks/useReportShellOptions';
import { ReportTableOrRecord } from '../../shared/ReportRecordForm';
import ReportSnapshot from '../../shared/ReportSnapshot';
import ReportDataDetails from '../../shared/ReportDataDetails';
import ReportProvenance from '../../shared/ReportProvenance';

const REPORT_GROUP_ACTION_EVENT = 'talia:report.groupAction';

const GROUP_BY = [
  (rowData) => rowData?.ship_code || 'Unknown Ship',
  (rowData) => rowData?.month_name || 'Unknown Month',
];
const GROUP_MAX_DEPTH = GROUP_BY.length;

const GROUP_HEADERS = [
  (value, count) => `<span class="data-match-group data-match-group--ship">${value} (${count})</span>`,
  (value, count) => `<span class="data-match-group data-match-group--month">${value} (${count})</span>`,
];

const parseMatchValue = (value) => {
  if (!value || typeof value !== 'string') return { match: 0, missing: 0 };
  const parts = value.split('/');
  if (parts.length !== 2) return { match: 0, missing: 0 };
  return {
    match: Number.parseInt(parts[0], 10) || 0,
    missing: Number.parseInt(parts[1], 10) || 0,
  };
};

const matchStatus = (match, missing) => {
  if (match > 0 && missing === 0) return 'Complete';
  if (match === 0 && missing > 0) return 'Missing';
  if (match > 0 && missing > 0) return 'Partial';
  return 'No records';
};

const statusRank = (status) => {
  if (status === 'Missing') return 0;
  if (status === 'Partial') return 1;
  if (status === 'No records') return 2;
  return 3;
};

const formatMatchTooltip = (tableName, value) => {
  const { match, missing } = parseMatchValue(value);
  const status = matchStatus(match, missing);
  const readableTable = String(tableName || '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
  return `${readableTable}: ${match} matching, ${missing} missing (${status})`;
};

const formatTableTitle = (tableName) => {
  const readable = String(tableName || '')
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase());
  const words = readable.split(/\s+/).filter(Boolean);
  if (words.length <= 2) return readable;
  const splitIndex = Math.ceil(words.length / 2);
  return `${words.slice(0, splitIndex).join(' ')}\n${words.slice(splitIndex).join(' ')}`;
};

const readableTableName = (tableName) => String(tableName || '')
  .replace(/_/g, ' ')
  .replace(/\b\w/g, (char) => char.toUpperCase());

const rowHasGap = (row, tables) => {
  if (!row || !tables?.length) return false;
  return tables.some((tableName) => {
    const { match, missing } = parseMatchValue(row[tableName]);
    const status = matchStatus(match, missing);
    return status === 'Missing' || status === 'Partial' || status === 'No records';
  });
};

const DataMatchPresenter = ({
  data,
  filters,
  onFiltersChange,
  onRefresh,
  panelInstanceId,
  panelComponentId,
  error = null,
}) => {
  const tableRef = useRef(null);
  const instanceRef = useRef(null);
  const tableBuiltRef = useRef(false);
  const pendingGroupActionRef = useRef(null);
  const didApplyInitialGroupOpenRef = useRef(false);
  const groupCycleDepthRef = useRef(1);
  const lastDataRef = useRef(null);
  const tablesRef = useRef([]);
  const focusedCellElRef = useRef(null);
  const [selectedRow, setSelectedRow] = useState(null);
  const [selectedCell, setSelectedCell] = useState(null);

  const {
    showSnapshot,
    showDetails,
    showProvenance,
    showFilters,
    showControls,
    viewsState,
    reportShellClassName,
  } = useReportShellOptions(panelComponentId || 'data-match', panelInstanceId);

  const viewMode = viewsState?.viewMode === 'flat' ? 'flat' : 'nested';
  const isNestedView = viewMode === 'nested';

  const tables = data?.tables || [];
  tablesRef.current = tables;

  const clearCellFocusChrome = useCallback(() => {
    if (focusedCellElRef.current) {
      focusedCellElRef.current.classList.remove('data-match__cell--focus');
      focusedCellElRef.current = null;
    }
  }, []);

  const focusCellChrome = useCallback((cell) => {
    clearCellFocusChrome();
    const el = cell?.getElement?.();
    if (!el) return;
    el.classList.add('data-match__cell--focus');
    focusedCellElRef.current = el;
  }, [clearCellFocusChrome]);

  const transformedData = useMemo(() => {
    if (!data || !data.rows || !data.tables) return [];

    return data.rows.map((row) => {
      const date = new Date(row.departure_date);
      const month = date.getMonth() + 1;
      const year = date.getFullYear();
      const monthYear = `${year}-${String(month).padStart(2, '0')}`;
      const monthName = formatMonYear(row.departure_date, 'Unknown Month');

      const rowData = {
        ship_code: row.ship_code,
        departure_date: row.departure_date,
        month_year: monthYear,
        month_name: monthName,
        sail_code: row.sail_code,
      };

      data.tables.forEach((tableName) => {
        const match = row.tableMatches.find((tm) => tm.tableName === tableName);
        const matchingCount = match?.matchingCount || 0;
        const missingCount = match?.missingCount || 0;
        rowData[tableName] = `${matchingCount}/${missingCount}`;
        rowData[`${tableName}_match`] = matchingCount;
        rowData[`${tableName}_missing`] = missingCount;
      });

      return rowData;
    });
  }, [data]);

  const snapshotStats = useMemo(() => {
    const sailings = transformedData.length;
    const tableCount = tables.length;
    let withGap = 0;
    transformedData.forEach((row) => {
      if (rowHasGap(row, tables)) withGap += 1;
    });
    return {
      sailings,
      tableCount,
      withGap,
      complete: Math.max(0, sailings - withGap),
    };
  }, [tables, transformedData]);

  const selectedTableBreakdown = useMemo(() => {
    if (!selectedRow || !tables.length) return [];
    return tables
      .map((tableName) => {
        const match = Number(selectedRow[`${tableName}_match`]) || 0;
        const missing = Number(selectedRow[`${tableName}_missing`]) || 0;
        const status = matchStatus(match, missing);
        return { tableName, match, missing, status };
      })
      .sort((a, b) => statusRank(a.status) - statusRank(b.status) || a.tableName.localeCompare(b.tableName));
  }, [selectedRow, tables]);

  const selectedGapCount = useMemo(
    () => selectedTableBreakdown.filter((row) => row.status !== 'Complete').length,
    [selectedTableBreakdown]
  );

  const selectedCellDetail = useMemo(() => {
    if (!selectedCell?.tableName || !selectedRow) return null;
    const fromRow = selectedTableBreakdown.find((item) => item.tableName === selectedCell.tableName);
    if (fromRow) return fromRow;
    const { match, missing } = parseMatchValue(selectedRow[selectedCell.tableName]);
    return {
      tableName: selectedCell.tableName,
      match,
      missing,
      status: matchStatus(match, missing),
    };
  }, [selectedCell, selectedRow, selectedTableBreakdown]);

  const statusExplanation = (status) => {
    if (status === 'Complete') return 'Rows present for this sail_code.';
    if (status === 'Missing') return 'No rows found for this sail_code in the source table.';
    if (status === 'Partial') return 'Some rows present, but missing markers remain for this sail.';
    return 'No matching or missing markers for this sail.';
  };

  const columns = useMemo(() => {
    if (!data || !data.tables) return [];

    const baseColumns = [
      {
        title: 'Ship Code',
        field: 'ship_code',
        width: 92,
        minWidth: 92,
        maxWidth: 92,
        headerSort: false,
        frozen: true,
      },
      {
        title: 'Month',
        field: 'month_name',
        width: 94,
        minWidth: 94,
        maxWidth: 94,
        headerSort: false,
        frozen: true,
      },
      {
        title: 'Departure Date',
        field: 'departure_date',
        width: 112,
        minWidth: 112,
        maxWidth: 112,
        headerSort: false,
        formatter: (cell) => {
          const value = cell.getValue();
          if (!value) return '';
          return formatDayMon(value, '');
        },
        frozen: true,
      },
      {
        title: 'Sail Code',
        field: 'sail_code',
        width: 116,
        minWidth: 116,
        maxWidth: 116,
        headerSort: false,
        frozen: true,
      },
    ];

    const tableColumns = data.tables.map((tableName) => ({
      title: formatTableTitle(tableName),
      field: tableName,
      hozAlign: 'center',
      width: 116,
      minWidth: 116,
      maxWidth: 116,
      headerWordWrap: true,
      headerSort: false,
      headerTooltip: readableTableName(tableName),
      tooltip: (_event, cell) => formatMatchTooltip(tableName, cell?.getValue?.()),
      formatter: (cell) => {
        try {
          const value = cell.getValue();
          if (!value || typeof value !== 'string') return '<span>0/0</span>';
          const { match, missing } = parseMatchValue(value);
          const status = matchStatus(match, missing);
          let cellClass = 'data-match__count-chip';
          if (status === 'Complete') cellClass += ' data-match__count-chip--ok';
          else if (status === 'Missing') cellClass += ' data-match__count-chip--error';
          else if (status === 'Partial') cellClass += ' data-match__count-chip--warn';
          return `<span class="${cellClass}">${value}</span>`;
        } catch (e) {
          console.warn('[DataMatch] Error in formatter:', e);
          const value = cell.getValue();
          return `<span>${value || '0/0'}</span>`;
        }
      },
    }));

    return [...baseColumns, ...tableColumns];
  }, [data]);

  const openFirstShipOnly = useCallback(() => {
    const table = instanceRef.current;
    if (!table || !isNestedView) return;
    const topGroups = table.getGroups?.() || [];
    if (!topGroups.length) return;
    topGroups.forEach((group, index) => {
      if (!group) return;
      if (index === 0) {
        group.show?.();
        const monthGroups = group.getSubGroups?.() || [];
        monthGroups.forEach((subGroup, subIndex) => {
          if (!subGroup) return;
          if (subIndex === 0) subGroup.show?.();
          else subGroup.hide?.();
        });
      } else {
        group.hide?.();
      }
    });
  }, [isNestedView]);

  const applyGroupDepth = useCallback((depth) => {
    const table = instanceRef.current;
    const targetDepth = Math.max(0, Math.min(depth, GROUP_MAX_DEPTH));
    groupCycleDepthRef.current = targetDepth;
    if (!table) return targetDepth;
    if (!isNestedView) return targetDepth;
    if (!tableBuiltRef.current) {
      pendingGroupActionRef.current = `depth:${targetDepth}`;
      return targetDepth;
    }
    const groupStartOpen = Array.from({ length: GROUP_MAX_DEPTH }, (_unused, index) => index < targetDepth);
    table.setGroupStartOpen?.(groupStartOpen);
    table.setGroupBy?.(GROUP_BY);
    const currentRows = table.getData?.() || [];
    table.setData?.(currentRows);
    return targetDepth;
  }, [isNestedView]);

  const collapseAllGroups = useCallback(() => {
    if (!isNestedView) return;
    applyGroupDepth(0);
  }, [applyGroupDepth, isNestedView]);

  const openAllGroups = useCallback(() => {
    if (!isNestedView) return;
    applyGroupDepth(GROUP_MAX_DEPTH);
  }, [applyGroupDepth, isNestedView]);

  const cycleGroupState = useCallback(() => {
    if (!isNestedView) return groupCycleDepthRef.current;
    const nextDepth = (groupCycleDepthRef.current + 1) % (GROUP_MAX_DEPTH + 1);
    return applyGroupDepth(nextDepth);
  }, [applyGroupDepth, isNestedView]);

  const getGroupCycleState = useCallback(() => ({
    depth: isNestedView ? groupCycleDepthRef.current : 0,
    maxDepth: GROUP_MAX_DEPTH,
  }), [isNestedView]);

  const applyViewMode = useCallback((mode) => {
    const table = instanceRef.current;
    if (!table || !tableBuiltRef.current) return;
    if (mode === 'flat') {
      table.setGroupBy?.(false);
      return;
    }
    table.setGroupBy?.(GROUP_BY);
    table.setGroupStartOpen?.([true, false]);
    if (!didApplyInitialGroupOpenRef.current) {
      openFirstShipOnly();
      didApplyInitialGroupOpenRef.current = true;
    } else {
      applyGroupDepth(groupCycleDepthRef.current);
    }
  }, [applyGroupDepth, openFirstShipOnly]);

  useEffect(() => {
    applyViewMode(viewMode);
  }, [applyViewMode, viewMode]);

  useEffect(() => {
    let cancelled = false;

    const initTable = async () => {
      if (!tableRef.current || cancelled) return;

      try {
        const Tabulator = await initTabulator();
        if (cancelled || !tableRef.current) return;

        if (instanceRef.current) {
          instanceRef.current.destroy();
        }

        const nested = viewMode !== 'flat';
        instanceRef.current = new Tabulator(tableRef.current, getTabulatorOptions({
          data: transformedData,
          columns,
          height: '100%',
          selectableRows: 1,
          ...(nested
            ? {
              groupBy: GROUP_BY,
              groupHeader: GROUP_HEADERS,
              groupStartOpen: [true, false],
              groupToggleElement: 'header',
            }
            : {}),
          pagination: true,
          paginationSize: 50,
          paginationSizeSelector: [25, 50, 100, 200],
          frozenRows: 0,
          frozenColumns: 4,
          panelInstanceId,
          panelComponentId: panelComponentId || 'data-match',
          exportTitle: 'Data Match',
        }));

        instanceRef.current.on('tableBuilt', () => {
          tableBuiltRef.current = true;
          if (nested && !didApplyInitialGroupOpenRef.current) {
            openFirstShipOnly();
            didApplyInitialGroupOpenRef.current = true;
          }
          const pendingAction = pendingGroupActionRef.current;
          if (pendingAction === 'openAll') {
            pendingGroupActionRef.current = null;
            openAllGroups();
          } else if (pendingAction === 'collapseAll') {
            pendingGroupActionRef.current = null;
            collapseAllGroups();
          } else if (typeof pendingAction === 'string' && pendingAction.startsWith('depth:')) {
            pendingGroupActionRef.current = null;
            const depth = Number.parseInt(pendingAction.split(':')[1], 10);
            applyGroupDepth(Number.isNaN(depth) ? 0 : depth);
          }
        });

        instanceRef.current.on('rowClick', (_e, row) => {
          try { row?.select?.(); } catch { /* noop */ }
        });

        instanceRef.current.on('cellClick', (_e, cell) => {
          const field = cell?.getField?.();
          const row = cell?.getRow?.();
          const rowData = row?.getData?.();
          if (rowData) {
            try { row?.select?.(); } catch { /* noop */ }
            setSelectedRow(rowData);
            emitSailSelect({
              sail_code: rowData.sail_code,
              ship_code: rowData.ship_code,
              departure_date: rowData.departure_date,
              month_name: rowData.month_name,
              row_data: rowData,
              timestamp: new Date().toISOString(),
            });
          }

          const tableNames = tablesRef.current || [];
          if (field && tableNames.includes(field)) {
            const { match, missing } = parseMatchValue(cell.getValue?.());
            setSelectedCell({
              tableName: field,
              match,
              missing,
              status: matchStatus(match, missing),
            });
            focusCellChrome(cell);
          } else {
            setSelectedCell(null);
            clearCellFocusChrome();
          }
        });

        instanceRef.current.on('rowSelected', (row) => {
          const rowData = row.getData();
          setSelectedRow(rowData);
          emitSailSelect({
            sail_code: rowData.sail_code,
            ship_code: rowData.ship_code,
            departure_date: rowData.departure_date,
            month_name: rowData.month_name,
            row_data: rowData,
            timestamp: new Date().toISOString(),
          });
        });

        instanceRef.current.on('rowDeselected', () => {
          // Keep Details context until another select.
        });

        lastDataRef.current = transformedData ? JSON.stringify(transformedData) : null;
      } catch (err) {
        console.error('[DataMatch] Error initializing table:', err);
      }
    };

    initTable();

    return () => {
      cancelled = true;
      tableBuiltRef.current = false;
      pendingGroupActionRef.current = null;
      didApplyInitialGroupOpenRef.current = false;
      if (instanceRef.current) {
        try {
          instanceRef.current.destroy();
          instanceRef.current = null;
        } catch (e) {
          console.warn('[DataMatch] Error destroying table:', e);
        }
      }
    };
    // Intentionally mount once; data/columns/viewMode applied via later effects.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!instanceRef.current) return;

    const currentDataStr = transformedData ? JSON.stringify(transformedData) : null;
    if (lastDataRef.current === currentDataStr) return;

    try {
      if (columns.length > 0) {
        instanceRef.current.setColumns(columns);
      }
      instanceRef.current.replaceData(transformedData);
      if (isNestedView && !didApplyInitialGroupOpenRef.current) {
        openFirstShipOnly();
        didApplyInitialGroupOpenRef.current = true;
      }
      lastDataRef.current = currentDataStr;

      if (selectedRow?.sail_code) {
        const next = transformedData.find((row) => row.sail_code === selectedRow.sail_code);
        setSelectedRow(next || null);
        if (!next) {
          setSelectedCell(null);
          clearCellFocusChrome();
        } else if (selectedCell?.tableName) {
          const { match, missing } = parseMatchValue(next[selectedCell.tableName]);
          setSelectedCell({
            tableName: selectedCell.tableName,
            match,
            missing,
            status: matchStatus(match, missing),
          });
        }
      }
    } catch (e) {
      console.warn('[DataMatch] Error updating data:', e);
    }
  }, [
    clearCellFocusChrome,
    columns,
    isNestedView,
    openFirstShipOnly,
    selectedCell?.tableName,
    selectedRow?.sail_code,
    transformedData,
  ]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    window.__taliaPanelGroupActions = window.__taliaPanelGroupActions || {};
    const componentKey = panelComponentId || 'data-match';
    const actions = {
      openAll: openAllGroups,
      collapseAll: collapseAllGroups,
      cycle: cycleGroupState,
      getCycleState: getGroupCycleState,
    };
    window.__taliaPanelGroupActions[componentKey] = actions;
    if (panelInstanceId) {
      window.__taliaPanelGroupActions[panelInstanceId] = actions;
    }
    return () => {
      if (!window.__taliaPanelGroupActions) return;
      delete window.__taliaPanelGroupActions[componentKey];
      if (panelInstanceId) {
        delete window.__taliaPanelGroupActions[panelInstanceId];
      }
    };
  }, [collapseAllGroups, cycleGroupState, getGroupCycleState, openAllGroups, panelComponentId, panelInstanceId]);

  useEffect(() => {
    const handleGroupAction = (event) => {
      const detail = event?.detail || {};
      const action = detail.action;
      const targetPanelInstance = detail.panelId;
      const targetPanelComponent = detail.panelComponent;
      const thisComponent = panelComponentId || 'data-match';
      const isTargeted =
        !targetPanelInstance && !targetPanelComponent
          ? true
          : targetPanelInstance === panelInstanceId || targetPanelComponent === thisComponent;
      if (!isTargeted) return;
      if (action === 'openAll') openAllGroups();
      else if (action === 'collapseAll') collapseAllGroups();
      else if (action === 'cycle') cycleGroupState();
    };
    window.addEventListener(REPORT_GROUP_ACTION_EVENT, handleGroupAction);
    document.addEventListener(REPORT_GROUP_ACTION_EVENT, handleGroupAction);
    return () => {
      window.removeEventListener(REPORT_GROUP_ACTION_EVENT, handleGroupAction);
      document.removeEventListener(REPORT_GROUP_ACTION_EVENT, handleGroupAction);
    };
  }, [collapseAllGroups, cycleGroupState, openAllGroups, panelComponentId, panelInstanceId]);

  const onRecordActive = useCallback((rowData) => {
    if (!rowData) return;
    setSelectedRow(rowData);
    setSelectedCell(null);
    clearCellFocusChrome();
    emitSailSelect({
      sail_code: rowData.sail_code,
      ship_code: rowData.ship_code,
      departure_date: rowData.departure_date,
      month_name: rowData.month_name,
      row_data: rowData,
      timestamp: new Date().toISOString(),
    });
  }, [clearCellFocusChrome]);

  return (
    <div
      className={`focus-panel talia-report data-match data-match-panel ${reportShellClassName}`}
      role="region"
      aria-label="Data Match"
    >
      <header className="talia-report__header">
        <div className="talia-report__header-left">
          <h2 className="talia-report__title">Data Match</h2>
          <p className="talia-report__subtitle">
            {snapshotStats.sailings} sailings · {snapshotStats.tableCount} source tables
            {isNestedView ? '' : ' · flat'}
          </p>
        </div>
      </header>

      <div
        className={`talia-report-filters${showFilters ? '' : ' talia-report-filters--hidden'}`}
        aria-label="Data Match filters"
        hidden={!showFilters || undefined}
      >
        <label className="talia-report-filters__group">
          <span className="talia-report-filters__label">Ship Code</span>
          <input
            type="text"
            value={filters.ship_code || ''}
            onChange={(e) => onFiltersChange({ ...filters, ship_code: e.target.value || null })}
            placeholder="Filter by ship code"
            className="talia-report-filters__input"
          />
        </label>
        <label className="talia-report-filters__group">
          <span className="talia-report-filters__label">Sail Code</span>
          <input
            type="text"
            value={filters.sail_code || ''}
            onChange={(e) => onFiltersChange({ ...filters, sail_code: e.target.value || null })}
            placeholder="Filter by sail code"
            className="talia-report-filters__input"
          />
        </label>
        <label className="talia-report-filters__group">
          <span className="talia-report-filters__label">Date From</span>
          <input
            type="date"
            value={filters.date_from || ''}
            onChange={(e) => onFiltersChange({ ...filters, date_from: e.target.value || null })}
            className="talia-report-filters__input"
          />
        </label>
        <label className="talia-report-filters__group">
          <span className="talia-report-filters__label">Date To</span>
          <input
            type="date"
            value={filters.date_to || ''}
            onChange={(e) => onFiltersChange({ ...filters, date_to: e.target.value || null })}
            className="talia-report-filters__input"
          />
        </label>
      </div>

      {showControls && isNestedView ? (
        <div className="talia-report__controls" aria-label="Data Match group controls">
          <button type="button" className="talia-btn talia-btn--secondary" onClick={openAllGroups}>
            Expand all
          </button>
          <button type="button" className="talia-btn talia-btn--secondary" onClick={collapseAllGroups}>
            Collapse all
          </button>
          <button type="button" className="talia-btn talia-btn--secondary" onClick={cycleGroupState}>
            Cycle groups
          </button>
        </div>
      ) : null}

      <div className="talia-report__actions-bar" aria-label="Data Match actions">
        <button type="button" className="talia-btn talia-btn--secondary" onClick={onRefresh}>
          Refresh
        </button>
      </div>

      <ReportSnapshot
        visible={showSnapshot}
        items={[
          { key: 'sailings', label: 'Sailings', value: String(snapshotStats.sailings) },
          { key: 'tables', label: 'Tables', value: String(snapshotStats.tableCount) },
          {
            key: 'complete',
            label: 'Complete',
            value: String(snapshotStats.complete),
            tone: 'positive',
          },
          {
            key: 'gaps',
            label: 'With gaps',
            value: String(snapshotStats.withGap),
            tone: snapshotStats.withGap ? 'negative' : 'positive',
          },
        ]}
      />

      <main className="talia-report__content talia-report__content--scroll data-match__content">
        {error ? (
          <div className="talia-callout talia-callout--warn" role="status">
            <p>Refresh failed — showing last loaded rows. {String(error?.message || error)}</p>
          </div>
        ) : null}
        {!transformedData.length ? (
          <div className="talia-callout" role="status">
            <p>
              No sailings match the current filters.
              {filters?.ship_code || filters?.sail_code || filters?.date_from || filters?.date_to
                ? ' Clear or adjust Ship / Sail / dates (codes are matched uppercase, e.g. CD, CJ, CO).'
                : ' Try Refresh, or wait for master_sail sync.'}
            </p>
          </div>
        ) : null}

        <div className={`data-match__body${showDetails ? ' data-match__body--with-details' : ''}`}>
          <div className="data-match__main">
            <ReportTableOrRecord
              data={transformedData}
              columns={columns}
              tableRef={tableRef}
              tableClassName="focus-panel__table data-match__table data-match-table"
              onRecordActive={onRecordActive}
              ariaLabel="Data match record"
            />
          </div>

          <ReportDataDetails visible={showDetails} className="data-match__details" as="aside">
            {selectedRow ? (
              <>
                <div className="talia-card">
                  <p className="data-match__kicker">Sail completeness</p>
                  <p>
                    <strong>{selectedRow.sail_code}</strong>
                    {' · '}
                    {selectedRow.ship_code}
                    {' · '}
                    {formatDayMon(selectedRow.departure_date, selectedRow.departure_date || '—')}
                  </p>
                  <p className="data-match__muted">
                    {selectedGapCount === 0
                      ? 'All checked tables have matching rows for this sail.'
                      : `${selectedGapCount} of ${tables.length} tables missing or partial.`}
                  </p>
                </div>

                {selectedCellDetail ? (
                  <div
                    className={`talia-card data-match__card--cell data-match__card--${selectedCellDetail.status
                      .toLowerCase()
                      .replace(/\s+/g, '-')}`}
                  >
                    <p className="data-match__kicker">Cell focus</p>
                    <p>
                      <strong>{readableTableName(selectedCellDetail.tableName)}</strong>
                    </p>
                    <p>
                      <span
                        className={`data-match__status data-match__status--${selectedCellDetail.status
                          .toLowerCase()
                          .replace(/\s+/g, '-')}`}
                      >
                        {selectedCellDetail.status}
                      </span>
                      {' · '}
                      {selectedCellDetail.match} matching / {selectedCellDetail.missing} missing
                    </p>
                    <p className="data-match__muted">
                      {statusExplanation(selectedCellDetail.status)}
                    </p>
                  </div>
                ) : (
                  <div className="talia-card">
                    <p className="data-match__kicker">Cell focus</p>
                    <p className="data-match__muted">
                      Click a match chip (e.g. 0/1) to inspect that table for this sail.
                    </p>
                  </div>
                )}

                {selectedTableBreakdown.map((item) => {
                  const isFocused = selectedCellDetail?.tableName === item.tableName;
                  return (
                    <div
                      key={item.tableName}
                      className={`talia-card${isFocused ? ' data-match__card--focus' : ''}`}
                    >
                      <p className="data-match__kicker">{readableTableName(item.tableName)}</p>
                      <p>
                        <span
                          className={`data-match__status data-match__status--${item.status
                            .toLowerCase()
                            .replace(/\s+/g, '-')}`}
                        >
                          {item.status}
                        </span>
                        {' · '}
                        {item.match} matching / {item.missing} missing
                      </p>
                      <p className="data-match__muted">{statusExplanation(item.status)}</p>
                    </div>
                  );
                })}
              </>
            ) : (
              <div className="talia-card">
                <p className="data-match__kicker">Mismatch details</p>
                <p className="data-match__muted">
                  Select a sailing row, or click a red/amber chip, to see gaps beside the grid.
                </p>
              </div>
            )}
          </ReportDataDetails>
        </div>

        <ReportProvenance visible={showProvenance}>
          <p>
            Rows are unique sails from <code>master_sail</code>. Each column counts rows in a
            sail_code-keyed source table (match count / missing flag). Column order follows panel
            lineage usage (most-used first). Nested view groups by ship then sail month.
            Click a chip to focus that table in the Details rail.
          </p>
        </ReportProvenance>
      </main>
    </div>
  );
};

export default DataMatchPresenter;
