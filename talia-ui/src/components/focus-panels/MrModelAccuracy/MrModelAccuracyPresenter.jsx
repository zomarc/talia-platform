/**
 * MR Model Accuracy presenter — scatter + cumulative MAE over sail time.
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { Chart, registerables } from 'chart.js';
import {
  applyAxisLabelVisibility,
  getChartColors,
} from '../../../lib/chartConfig';
import {
  ACCURACY_OVER_TIME_MODEL_IDS,
  buildAccuracyOverTimeChartModel,
  formatSizeBandLabel,
  OBSERVATION_DTD_OPTIONS,
  pointRadiusForRequested,
  SR00_ID,
} from '../../../lib/mrModels/index.js';
import {
  getMrModelColor,
  withMrColorAlpha,
} from '../../../lib/mrModels/display.js';
import { useReportShellOptions } from '../../../hooks/useReportShellOptions';
import { SHIP_FILTER_ALL } from '../../../hooks/useGlobalShipFilter';
import ReportSnapshot from '../../shared/ReportSnapshot';
import ReportDataDetails from '../../shared/ReportDataDetails';
import ReportProvenance from '../../shared/ReportProvenance';
import './mr-model-accuracy.css';

Chart.register(...registerables);

const formatMetric = (value) => {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  return Number(value).toFixed(1);
};

const withAlpha = (color, alpha) => withMrColorAlpha(color, alpha);
const modelColor = (modelId) => getMrModelColor(modelId);

const SCATTER_ALPHA_DIM = 0.22;
const SCATTER_ALPHA_DEFAULT = 0.42;
const SCATTER_ALPHA_FOCUS = 0.82;
const SCATTER_BORDER_ALPHA_DIM = 0.35;
const SCATTER_BORDER_ALPHA_DEFAULT = 0.55;
const SCATTER_BORDER_ALPHA_FOCUS = 0.95;

const toggleInList = (list, value) => {
  const key = String(value);
  const set = new Set((list || []).map(String));
  if (set.has(key)) set.delete(key);
  else set.add(key);
  return [...set];
};

const MrModelAccuracyPresenter = ({
  path,
  points = [],
  summary = {},
  sr00Outliers = [],
  seriesLoading = false,
  observationDtd,
  onObservationDtd,
  sizeBands = [],
  onSizeBands,
  sizeBandOptions = [],
  groupTypes = [],
  onGroupTypes,
  groupTypeOptions = [],
  modelIds = [],
  onModelIds,
  useSigned = false,
  onUseSigned,
  highlightOutliers = true,
  onHighlightOutliers,
  excludeOutliers = false,
  onExcludeOutliers,
  selectedPoint = null,
  onSelectPoint,
  onLinkSelectedGroup,
  shipChoice,
  ships = [],
  onShipChoice,
  globalShip,
  dateFrom,
  dateTo,
  datesFollowGlobal,
  onDateFrom,
  onDateTo,
  onUseHeaderDates,
  onFullHistory,
  loadedCount = 0,
  availableCount = 0,
  onLoadMore,
  criteriaSummary,
  panelInstanceId,
  panelComponentId,
}) => {
  const {
    showSnapshot,
    showDetails,
    showFilters,
    showProvenance,
    showGraph,
    showTooltip,
    showLegends,
    showAxisLabels,
    reportShellClassName,
  } = useReportShellOptions(panelComponentId, panelInstanceId);

  const canvasRef = useRef(null);
  const chartRef = useRef(null);
  const pointIndexRef = useRef([]);
  const onSelectPointRef = useRef(onSelectPoint);
  const onLinkSelectedGroupRef = useRef(onLinkSelectedGroup);
  onSelectPointRef.current = onSelectPoint;
  onLinkSelectedGroupRef.current = onLinkSelectedGroup;

  const chartModel = useMemo(() => buildAccuracyOverTimeChartModel(points, {
    modelIds,
    useSigned,
    excludeOutliers,
    highlightOutliers,
  }), [excludeOutliers, highlightOutliers, modelIds, points, useSigned]);

  const globalShipLabel = !globalShip || globalShip === SHIP_FILTER_ALL ? 'All' : globalShip;

  // Emphasize the model of the clicked / linked point; otherwise the sole visible model.
  const focusModelId = selectedPoint?.modelId
    || (modelIds.length === 1 ? modelIds[0] : null);
  const focusGroupId = selectedPoint?.groupId != null
    ? String(selectedPoint.groupId)
    : null;

  const applyFocusStylesToDatasets = (datasets, focusId, groupId = null) => {
    const groupKey = groupId != null && groupId !== '' ? String(groupId) : null;
    (datasets || []).forEach((ds) => {
      const modelId = ds.modelId;
      if (!modelId) return;
      const color = modelColor(modelId);
      const isOutlierLayer = String(ds.label || '').includes('outliers');
      const isLine = ds.type === 'line';
      const isFocus = Boolean(focusId) && modelId === focusId;
      const isDimmed = Boolean(focusId) && !isFocus;
      if (isLine) {
        ds.borderColor = withAlpha(color, isFocus ? 0.95 : (isDimmed ? 0.35 : 0.7));
        ds.borderWidth = isFocus ? 2.5 : 1.5;
        return;
      }

      const defaultFill = isFocus
        ? SCATTER_ALPHA_FOCUS
        : (isDimmed ? SCATTER_ALPHA_DIM : SCATTER_ALPHA_DEFAULT);
      const defaultBorder = isFocus
        ? SCATTER_BORDER_ALPHA_FOCUS
        : (isDimmed ? SCATTER_BORDER_ALPHA_DIM : SCATTER_BORDER_ALPHA_DEFAULT);

      if (groupKey && Array.isArray(ds.data)) {
        // Linked / selected group: punch that point; soft-dim the rest of the cloud.
        ds.backgroundColor = isOutlierLayer
          ? 'transparent'
          : ds.data.map((pt) => {
            const match = String(pt?.groupId) === groupKey;
            return withAlpha(color, match ? SCATTER_ALPHA_FOCUS : Math.min(defaultFill, 0.16));
          });
        ds.borderColor = ds.data.map((pt) => {
          const match = String(pt?.groupId) === groupKey;
          if (isOutlierLayer) {
            return withAlpha(color, match ? 0.98 : (isDimmed ? 0.25 : 0.35));
          }
          return withAlpha(color, match ? SCATTER_BORDER_ALPHA_FOCUS : Math.min(defaultBorder, 0.28));
        });
        ds.borderWidth = ds.data.map((pt) => {
          const match = String(pt?.groupId) === groupKey;
          if (isOutlierLayer) return match ? 3 : 1.5;
          return match ? 2 : 1;
        });
        ds.pointRadius = (ctx) => {
          const base = pointRadiusForRequested(ctx?.raw?.requested);
          const match = String(ctx?.raw?.groupId) === groupKey;
          const ring = isOutlierLayer ? 4 : 0;
          return match ? base + ring + 5 : Math.max(2, base + ring - 1);
        };
        ds.pointHoverRadius = (ctx) => {
          const base = pointRadiusForRequested(ctx?.raw?.requested);
          const match = String(ctx?.raw?.groupId) === groupKey;
          const ring = isOutlierLayer ? 4 : 0;
          return (match ? base + ring + 5 : Math.max(2, base + ring - 1)) + 2;
        };
        return;
      }

      ds.backgroundColor = isOutlierLayer ? 'transparent' : withAlpha(color, defaultFill);
      ds.borderColor = withAlpha(
        color,
        isOutlierLayer ? (isFocus ? 0.95 : (isDimmed ? 0.4 : 0.7)) : defaultBorder
      );
      ds.borderWidth = isOutlierLayer ? 2.5 : (isFocus ? 1.25 : 1);
      ds.pointRadius = (ctx) => {
        const base = pointRadiusForRequested(ctx?.raw?.requested);
        return isOutlierLayer ? base + 4 : base;
      };
      ds.pointHoverRadius = (ctx) => {
        const base = pointRadiusForRequested(ctx?.raw?.requested);
        return (isOutlierLayer ? base + 4 : base) + 2;
      };
    });
  };

  useEffect(() => {
    if (!showGraph || !canvasRef.current) return undefined;
    const colors = getChartColors();
    const datasets = [];
    const index = [];

    chartModel.scatter.forEach((series) => {
      const isOutlierLayer = series.kind === 'outlier';
      // Chart.js: lower `order` paints later (on top). Rings above fills; fills above lines.
      const drawOrder = isOutlierLayer ? 0 : 2;
      datasets.push({
        type: 'scatter',
        label: isOutlierLayer ? `${series.modelId} outliers` : series.modelId,
        data: series.data,
        backgroundColor: 'transparent',
        borderColor: modelColor(series.modelId),
        borderWidth: isOutlierLayer ? 2.5 : 1,
        pointRadius: (ctx) => {
          const base = pointRadiusForRequested(ctx?.raw?.requested);
          // Ring sits outside the solid bubble so it stays visible.
          return isOutlierLayer ? base + 4 : base;
        },
        pointHoverRadius: (ctx) => {
          const base = pointRadiusForRequested(ctx?.raw?.requested);
          return (isOutlierLayer ? base + 4 : base) + 2;
        },
        showLine: false,
        modelId: series.modelId,
        order: drawOrder,
      });
      series.data.forEach((pt, i) => {
        index.push({ datasetIndex: datasets.length - 1, index: i, point: pt, modelId: series.modelId });
      });
    });

    chartModel.cumulative.forEach((series) => {
      datasets.push({
        type: 'line',
        label: `${series.modelId} cumulative`,
        data: series.data.map((row) => ({ x: row.x, y: row.y })),
        borderColor: modelColor(series.modelId),
        backgroundColor: 'transparent',
        borderWidth: 1.5,
        pointRadius: 0,
        tension: 0.15,
        modelId: series.modelId,
        order: 3,
      });
    });

    applyFocusStylesToDatasets(datasets, focusModelId, focusGroupId);

    if (focusGroupId) {
      const highlightData = [];
      chartModel.scatter.forEach((series) => {
        if (series.kind === 'outlier') return;
        (series.data || []).forEach((pt) => {
          if (String(pt?.groupId) === String(focusGroupId)) highlightData.push(pt);
        });
      });
      if (highlightData.length) {
        datasets.push({
          type: 'scatter',
          label: 'Selected group',
          data: highlightData,
          backgroundColor: 'rgba(255, 214, 102, 0.95)',
          borderColor: '#ffffff',
          borderWidth: 2,
          pointRadius: (ctx) => pointRadiusForRequested(ctx?.raw?.requested) + 7,
          pointHoverRadius: (ctx) => pointRadiusForRequested(ctx?.raw?.requested) + 9,
          showLine: false,
          order: -1,
        });
      }
    }

    pointIndexRef.current = index;

    if (chartRef.current) {
      chartRef.current.destroy();
      chartRef.current = null;
    }

    const options = applyAxisLabelVisibility({
      responsive: true,
      maintainAspectRatio: false,
      parsing: false,
      interaction: { mode: 'nearest', intersect: true },
      plugins: {
        legend: {
          display: showLegends !== false,
          labels: {
            filter: (item) => item.text !== 'Selected group',
          },
        },
        tooltip: {
          enabled: showTooltip !== false,
          callbacks: {
            label(ctx) {
              const raw = ctx.raw || {};
              if (raw.groupId) {
                const req = Number.isFinite(Number(raw.requested))
                  ? ` · req ${Math.round(Number(raw.requested))}`
                  : '';
                return `${ctx.dataset.label}: ${raw.groupId}${req} · |gap|=${formatMetric(raw.gapAbs)} · ${raw.sailDate}`;
              }
              return `${ctx.dataset.label}: ${formatMetric(ctx.parsed.y)}`;
            },
            footer(items) {
              const raw = items?.[0]?.raw;
              return raw?.groupId ? 'Double-click to link panels' : '';
            },
          },
          footerFont: { weight: '600' },
        },
      },
      scales: {
        x: {
          type: 'linear',
          reverse: true,
          title: { display: true, text: 'Sail date (newest left)' },
          ticks: {
            color: colors.textMuted,
            callback(value) {
              try {
                return new Date(Number(value)).toISOString().slice(0, 10);
              } catch {
                return value;
              }
            },
          },
          grid: { color: colors.grid },
        },
        y: {
          title: {
            display: true,
            text: useSigned ? 'Signed gap (expected − named)' : 'Abs gap (guests)',
          },
          ticks: { color: colors.textMuted },
          grid: { color: colors.grid },
        },
      },
      onClick: (_event, elements) => {
        if (!elements?.length) return;
        const hit = elements[0];
        const ds = chartRef.current?.data?.datasets?.[hit.datasetIndex];
        const raw = ds?.data?.[hit.index];
        if (raw?.groupId) {
          onSelectPointRef.current?.({
            ...raw,
            modelId: raw.modelId || ds?.modelId || null,
          });
        }
      },
    }, showAxisLabels);

    chartRef.current = new Chart(canvasRef.current, {
      data: { datasets },
      options,
    });

    const canvas = canvasRef.current;
    const onDblClick = (nativeEvent) => {
      const chart = chartRef.current;
      if (!chart) return;
      const elements = chart.getElementsAtEventForMode(
        nativeEvent,
        'nearest',
        { intersect: true },
        true
      );
      if (!elements?.length) return;
      const hit = elements[0];
      const ds = chart.data?.datasets?.[hit.datasetIndex];
      const raw = ds?.data?.[hit.index];
      if (!raw?.groupId) return;
      const point = {
        ...raw,
        modelId: raw.modelId || ds?.modelId || null,
      };
      // Link selects locally and broadcasts — skip the click-only emit.
      onLinkSelectedGroupRef.current?.(point);
    };
    canvas?.addEventListener('dblclick', onDblClick);

    return () => {
      canvas?.removeEventListener('dblclick', onDblClick);
      try { chartRef.current?.destroy?.(); } catch { /* noop */ }
      chartRef.current = null;
    };
    // focusModelId stays in the light update; focusGroupId rebuilds so the ring dataset exists.
  }, [
    chartModel,
    focusGroupId,
    showAxisLabels,
    showGraph,
    showLegends,
    showTooltip,
    useSigned,
  ]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart?.data?.datasets) return;
    applyFocusStylesToDatasets(chart.data.datasets, focusModelId, focusGroupId);
    chart.update('none');
  }, [focusGroupId, focusModelId]);

  const meanItems = ACCURACY_OVER_TIME_MODEL_IDS
    .filter((id) => !modelIds.length || modelIds.includes(id))
    .map((id) => ({
      key: `mean-${id}`,
      label: `${id} mean |gap|`,
      value: formatMetric(summary.meanByModel?.[id]),
    }));

  return (
    <article className={['focus-panel', 'talia-report', 'mr-model-accuracy', reportShellClassName].filter(Boolean).join(' ')}>
      <header className="talia-report__header">
        <div className="talia-report__header-left">
          <h2 className="talia-report__title">MR Model Accuracy</h2>
          <p className="talia-report__subtitle">
            Abs gap at DTD {observationDtd} vs named outcome over sail time · cumulative mean overlay (D023)
            {seriesLoading ? ' · loading / scoring…' : ''}
          </p>
        </div>
      </header>

      {showFilters ? (
        <div className="talia-report-filters" aria-label="MR accuracy filters">
          <label className="talia-report-filters__group">
            <span className="talia-report-filters__label">Ship</span>
            <select
              className="talia-report-filters__input"
              value={shipChoice}
              onChange={(e) => onShipChoice?.(e.target.value)}
            >
              <option value="global">Header ({globalShipLabel})</option>
              <option value={SHIP_FILTER_ALL}>All ships</option>
              {(ships || []).map((ship) => (
                <option key={ship} value={ship}>{ship}</option>
              ))}
            </select>
          </label>
          <label className="talia-report-filters__group">
            <span className="talia-report-filters__label">Date from</span>
            <input
              type="date"
              className="talia-report-filters__input"
              value={dateFrom || ''}
              onChange={(e) => onDateFrom?.(e.target.value)}
            />
          </label>
          <label className="talia-report-filters__group">
            <span className="talia-report-filters__label">Date to</span>
            <input
              type="date"
              className="talia-report-filters__input"
              value={dateTo || ''}
              onChange={(e) => onDateTo?.(e.target.value)}
            />
          </label>
          <label className="talia-report-filters__group">
            <span className="talia-report-filters__label">Observation DTD</span>
            <select
              className="talia-report-filters__input"
              value={observationDtd}
              onChange={(e) => onObservationDtd?.(Number(e.target.value))}
            >
              {OBSERVATION_DTD_OPTIONS.map((dtd) => (
                <option key={dtd} value={dtd}>{dtd}</option>
              ))}
            </select>
          </label>
          <div className="talia-report-filters__group mr-model-accuracy__chips" aria-label="Requested guests">
            <span className="talia-report-filters__label">Requested guests</span>
            <div className="mr-model-accuracy__chip-row">
              {(sizeBandOptions || []).map((band) => {
                const id = String(band.band);
                const active = !sizeBands.length || sizeBands.map(String).includes(id);
                return (
                  <button
                    key={id}
                    type="button"
                    className={`talia-btn talia-btn--secondary${active && sizeBands.length ? ' is-active' : ''}`}
                    onClick={() => onSizeBands?.(toggleInList(sizeBands, id))}
                    title={`Requested guests ${formatSizeBandLabel(band)}`}
                  >
                    {formatSizeBandLabel(band)}
                  </button>
                );
              })}
              {sizeBands.length ? (
                <button type="button" className="talia-btn talia-btn--secondary" onClick={() => onSizeBands?.([])}>
                  All sizes
                </button>
              ) : null}
            </div>
            <p className="mr-model-accuracy__filter-hint">Filter by group size (requested guests).</p>
          </div>
          <div className="talia-report-filters__group mr-model-accuracy__chips" aria-label="Group types">
            <span className="talia-report-filters__label">Group type</span>
            <div className="mr-model-accuracy__chip-row">
              {(groupTypeOptions || []).map((type) => {
                const active = !groupTypes.length || groupTypes.map(String).includes(String(type));
                return (
                  <button
                    key={type}
                    type="button"
                    className={`talia-btn talia-btn--secondary${active && groupTypes.length ? ' is-active' : ''}`}
                    onClick={() => onGroupTypes?.(toggleInList(groupTypes, type))}
                  >
                    {type}
                  </button>
                );
              })}
              {groupTypes.length ? (
                <button type="button" className="talia-btn talia-btn--secondary" onClick={() => onGroupTypes?.([])}>
                  All types
                </button>
              ) : null}
            </div>
          </div>
          <div className="talia-report-filters__group mr-model-accuracy__chips" aria-label="Models">
            <span className="talia-report-filters__label">Models</span>
            <div className="mr-model-accuracy__chip-row">
              {ACCURACY_OVER_TIME_MODEL_IDS.map((id) => {
                const active = modelIds.includes(id);
                return (
                  <button
                    key={id}
                    type="button"
                    className={`talia-btn talia-btn--secondary${active ? ' is-active' : ''}`}
                    onClick={() => {
                      const next = toggleInList(modelIds, id);
                      onModelIds?.(next.length ? next : [...ACCURACY_OVER_TIME_MODEL_IDS]);
                    }}
                  >
                    {id}
                  </button>
                );
              })}
            </div>
          </div>
          <label className="talia-report-filters__group mr-model-accuracy__check">
            <input type="checkbox" checked={useSigned} onChange={(e) => onUseSigned?.(e.target.checked)} />
            <span>Signed bias (Y)</span>
          </label>
          <label className="talia-report-filters__group mr-model-accuracy__check">
            <input
              type="checkbox"
              checked={highlightOutliers}
              onChange={(e) => onHighlightOutliers?.(e.target.checked)}
            />
            <span>Highlight outliers</span>
          </label>
          <label className="talia-report-filters__group mr-model-accuracy__check">
            <input
              type="checkbox"
              checked={excludeOutliers}
              onChange={(e) => onExcludeOutliers?.(e.target.checked)}
            />
            <span>Exclude outliers</span>
          </label>
          <button type="button" className="talia-btn talia-btn--secondary" onClick={onUseHeaderDates}>
            Use header dates
          </button>
          <button type="button" className="talia-btn talia-btn--secondary" onClick={onFullHistory}>
            Full sailed history
          </button>
          {datesFollowGlobal ? (
            <p className="mr-model-accuracy__note">Following header dates{criteriaSummary ? ` · ${criteriaSummary}` : ''}.</p>
          ) : null}
        </div>
      ) : null}

      {showSnapshot ? (
        <ReportSnapshot
          items={[
            { key: 'groups', label: 'Groups', value: String(summary.nGroups ?? 0) },
            { key: 'points', label: 'Points', value: String(summary.nPoints ?? 0) },
            { key: 'outliers', label: 'Outliers', value: String(summary.outlierCount ?? 0), tone: summary.outlierCount ? 'negative' : 'positive' },
            {
              key: 'sr00',
              label: 'SR00 outliers',
              value: String(summary.sr00OutlierCount ?? 0),
              tone: summary.sr00OutlierCount ? 'negative' : 'positive',
            },
            ...meanItems,
          ]}
        />
      ) : null}

      <main className="talia-report__content talia-report__content--scroll mr-model-accuracy__content">
        {showGraph ? (
          <>
            <div className="mr-model-accuracy__chart-host" role="img" aria-label="Model accuracy scatter and cumulative mean">
              <canvas ref={canvasRef} />
            </div>
            <p className="mr-model-accuracy__note">
              Newest sail dates on the left · point size = requested guests (log scale) · click selects locally · linked group.select highlights the related point · double-click links to other panels.
            </p>
          </>
        ) : (
          <p className="mr-model-accuracy__note">Turn on Views → Graph to show the scatter.</p>
        )}

        {!points.length && !seriesLoading ? (
          <div className="talia-callout" role="status">
            <p>
              No points at DTD {observationDtd} for the current filters.
              Try a nearer observation DTD, widen dates, or load more groups.
            </p>
          </div>
        ) : null}

        <div className="talia-report__actions-bar" aria-label="Load more groups">
          <span className="mr-model-accuracy__note">
            Loaded {loadedCount} of {availableCount} sailed groups in window.
          </span>
          {loadedCount < availableCount ? (
            <button type="button" className="talia-btn talia-btn--secondary" onClick={onLoadMore}>
              Load more
            </button>
          ) : null}
        </div>

        <ReportDataDetails visible={showDetails} className="mr-model-accuracy__details" as="aside">
          {selectedPoint ? (
            <div className="talia-card">
              <p className="mr-model-accuracy__kicker">Selected point</p>
              <p>
                <strong>{selectedPoint.groupId}</strong>
                {' · '}
                {selectedPoint.sailDate}
                {' · '}
                {selectedPoint.modelId || '—'}
              </p>
              <p className="mr-model-accuracy__muted">
                |gap| {formatMetric(selectedPoint.gapAbs)}
                {' · signed '}
                {formatMetric(selectedPoint.gapSigned)}
                {' · outcome '}
                {selectedPoint.outcomeNamed}
                {' · requested '}
                {selectedPoint.requested}
                {' · guests '}
                {formatSizeBandLabel(selectedPoint.sizeBand, sizeBandOptions)}
                {' · type '}
                {selectedPoint.groupType || 'unknown'}
              </p>
              {selectedPoint.sourceMr != null ? (
                <p className="mr-model-accuracy__muted">Source MR at hold: {formatMetric(selectedPoint.sourceMr)}</p>
              ) : null}
              <div className="mr-model-accuracy__selection-actions">
                <button
                  type="button"
                  className="talia-btn talia-btn--primary"
                  onClick={() => onLinkSelectedGroup?.()}
                >
                  Link panels
                </button>
                <button
                  type="button"
                  className="talia-btn talia-btn--secondary"
                  onClick={() => onSelectPoint?.(null)}
                >
                  Clear
                </button>
              </div>
              <p className="mr-model-accuracy__filter-hint">
                Or double-click the scatter point. Links Peer Match, Retrospect, Master Sailing Explorer, and Groups Explorer.
              </p>
            </div>
          ) : (
            <div className="talia-card">
              <p className="mr-model-accuracy__kicker">Selection</p>
              <p className="mr-model-accuracy__muted">
                Click a scatter point to emphasize that model here. Linked group.select from other panels highlights the matching point. Double-click (or use Link panels) when you want other panels to follow.
              </p>
            </div>
          )}

          <div className="talia-card">
            <p className="mr-model-accuracy__kicker">SR00 outliers</p>
            {sr00Outliers.length ? (
              <ul className="mr-model-accuracy__outlier-list">
                {sr00Outliers.slice(0, 40).map((row) => (
                  <li key={`${row.groupId}-${row.sailDate}`}>
                    <button
                      type="button"
                      className="mr-model-accuracy__outlier-btn"
                      onClick={() => onSelectPoint?.({ ...row, modelId: SR00_ID })}
                    >
                      <strong>{row.groupId}</strong>
                      {' · '}
                      {row.sailDate}
                      {' · |gap| '}
                      {formatMetric(row.gapAbs)}
                      {row.sourceMr != null ? ` · src ${formatMetric(row.sourceMr)}` : ''}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mr-model-accuracy__muted">
                No SR00 IQR outliers in the current filter — widen the window or disable Exclude outliers.
              </p>
            )}
          </div>
        </ReportDataDetails>

        <ReportProvenance visible={showProvenance}>
          <p>
            Each point is one sailed group × model at the selected observation DTD (default 180).
            Y is abs guest gap vs <code>finalNamedGuests</code> (or signed bias when toggled).
            Cumulative lines are running mean |gap| by sail date. Outliers use 1.5×IQR within the
            filtered set (D021 / D023). Checkpoints are never invented — missing DTD history omits the group.
          </p>
          {path?.feedThrough ? <p>Feed through {path.feedThrough}.</p> : null}
        </ReportProvenance>
      </main>
    </article>
  );
};

export default MrModelAccuracyPresenter;
