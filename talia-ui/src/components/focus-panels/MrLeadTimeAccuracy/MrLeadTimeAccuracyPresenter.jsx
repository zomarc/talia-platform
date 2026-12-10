/**
 * MR Lead-Time Accuracy presenter — stacked model wins vs DTD (D024).
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { Chart, registerables } from 'chart.js';
import {
  applyAxisLabelVisibility,
  getChartColors,
} from '../../../lib/chartConfig';
import {
  ACCURACY_DTD_CHECKPOINTS,
  CHANGE_FREQ_BANDS,
  DEFAULT_LEAD_TIME_BUBBLE_Y,
  DEFAULT_LEAD_TIME_CHART_VIEW,
  DEFAULT_LEAD_TIME_MIN_N,
  DEFAULT_LEAD_TIME_STACK_MODE,
  DEFAULT_LEAD_TIME_STACK_Y,
  DEFAULT_LEAD_TIME_X_SCALE,
  LEAD_TIME_CHART_VIEWS,
  LEAD_TIME_MODEL_IDS,
  LEAD_TIME_STACK_MODE,
  LEAD_TIME_STACK_Y,
  LEAD_TIME_X_SCALES,
  LEAD_TIME_Y_METRICS,
  NAMED_RECENCY_BANDS,
  OUTCOME_CLOSENESS_BANDS,
  buildLeadTimeAccuracyChartModel,
  buildLeadTimeWinStackChartModel,
  formatSizeBandLabel,
  summarizeLeadTimeAccuracy,
  winnerByDtd,
} from '../../../lib/mrModels/index.js';
import {
  getMrModelColor,
  withMrColorAlpha,
} from '../../../lib/mrModels/display.js';
import {
  DTD_LOG_AXIS_FLOOR,
  formatDtdAxisTitle,
} from '../../../lib/dtdHorizon.js';
import { useReportShellOptions } from '../../../hooks/useReportShellOptions';
import { useDtdAxisDirection } from '../../../hooks/useDtdAxisDirection';
import { SHIP_FILTER_ALL } from '../../../hooks/useGlobalShipFilter';
import ReportSnapshot from '../../shared/ReportSnapshot';
import ReportDataDetails from '../../shared/ReportDataDetails';
import ReportProvenance from '../../shared/ReportProvenance';
import './mr-lead-time-accuracy.css';

Chart.register(...registerables);

const formatMetric = (value, digits = 1) => {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  return Number(value).toFixed(digits);
};

const formatPct = (value) => {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  return `${(Number(value) * 100).toFixed(0)}%`;
};

const formatCount = (value, digits = 1) => {
  if (value == null || !Number.isFinite(Number(value))) return '—';
  const n = Number(value);
  return Number.isInteger(n) ? String(n) : n.toFixed(digits);
};

/** Plain-language MAE: average |expected − named outcome| in guests. */
const formatMaePhrase = (value) => {
  const n = formatMetric(value);
  return n === '—'
    ? 'average error —'
    : `average error ${n} guests`;
};

const toggleInList = (list, value) => {
  const key = String(value);
  const set = new Set((list || []).map(String));
  if (set.has(key)) set.delete(key);
  else set.add(key);
  return [...set];
};

const MrLeadTimeAccuracyPresenter = ({
  path,
  stacks = [],
  seriesLoading = false,
  chartView = DEFAULT_LEAD_TIME_CHART_VIEW,
  onChartView,
  stackY = DEFAULT_LEAD_TIME_STACK_Y,
  onStackY,
  stackMode = DEFAULT_LEAD_TIME_STACK_MODE,
  onStackMode,
  bubbleY = DEFAULT_LEAD_TIME_BUBBLE_Y,
  onBubbleY,
  xScale = DEFAULT_LEAD_TIME_X_SCALE,
  onXScale,
  minN = DEFAULT_LEAD_TIME_MIN_N,
  onMinN,
  excludeOutliers = true,
  onExcludeOutliers,
  outlierCount = 0,
  sizeBands = [],
  onSizeBands,
  sizeBandOptions = [],
  outcomeCloseness = [],
  onOutcomeCloseness,
  changeFreqBands = [],
  onChangeFreqBands,
  namedRecencyBands = [],
  onNamedRecencyBands,
  groupTypes = [],
  onGroupTypes,
  groupTypeOptions = [],
  modelIds = [],
  onModelIds,
  selectedBar = null,
  onSelectBar,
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
  const onSelectBarRef = useRef(onSelectBar);
  onSelectBarRef.current = onSelectBar;
  const { departureLeft, categoryReverse, linearReverse } = useDtdAxisDirection();
  const isBubble = chartView === LEAD_TIME_CHART_VIEWS.BUBBLE;

  const stackChartModel = useMemo(() => buildLeadTimeWinStackChartModel(stacks, {
    modelIds,
    stackY,
    stackMode,
    minN,
    hideBelowMinN: true,
  }), [minN, modelIds, stackMode, stackY, stacks]);

  const bubbleChartModel = useMemo(() => buildLeadTimeAccuracyChartModel(stacks, {
    modelIds,
    yMetric: bubbleY === LEAD_TIME_Y_METRICS.WIN_RATE
      ? LEAD_TIME_Y_METRICS.WIN_RATE
      : LEAD_TIME_Y_METRICS.MAE,
    xScale,
    logFloor: DTD_LOG_AXIS_FLOOR,
    minN,
    hideBelowMinN: true,
  }), [bubbleY, minN, modelIds, stacks, xScale]);

  const winnerMetric = isBubble ? bubbleY : stackY;
  const winners = useMemo(
    () => winnerByDtd(stacks, { yMetric: winnerMetric, minN }),
    [minN, stacks, winnerMetric]
  );

  const summary = useMemo(
    () => summarizeLeadTimeAccuracy(stacks, { yMetric: winnerMetric, minN }),
    [minN, stacks, winnerMetric]
  );

  const focusDtd = selectedBar?.dtd != null ? Number(selectedBar.dtd) : null;
  const focusWinner = focusDtd != null ? winners.get(focusDtd) : null;
  const headlineDtd = focusDtd != null && Number.isFinite(focusDtd)
    ? focusDtd
    : (summary.farWinners.find((row) => row.modelId)?.dtd ?? null);
  const headline = headlineDtd != null ? winners.get(headlineDtd) : null;

  const globalShipLabel = !globalShip || globalShip === SHIP_FILTER_ALL ? 'All' : globalShip;
  const isPax = stackY === LEAD_TIME_STACK_Y.PAX;
  const isShare = stackMode === LEAD_TIME_STACK_MODE.SHARE;

  useEffect(() => {
    if (!showGraph || !canvasRef.current) return undefined;
    const colors = getChartColors();

    if (chartRef.current) {
      chartRef.current.destroy();
      chartRef.current = null;
    }

    if (isBubble) {
      const isWinRate = bubbleChartModel.yMetric === LEAD_TIME_Y_METRICS.WIN_RATE;
      const isLogX = bubbleChartModel.xScale === LEAD_TIME_X_SCALES.LOG;
      const maxDtd = Math.max(...(bubbleChartModel.dtds?.length ? bubbleChartModel.dtds : [180]));
      const datasets = (bubbleChartModel.datasets || []).map((ds) => {
        const color = getMrModelColor(ds.modelId);
        return {
          ...ds,
          type: 'scatter',
          showLine: false,
          backgroundColor: withMrColorAlpha(color, 0.45),
          borderColor: withMrColorAlpha(color, 0.9),
          borderWidth: 1.5,
          pointRadius: (ctx) => {
            const r = Number(ctx?.raw?.r);
            return Number.isFinite(r) && r > 0 ? r : 6;
          },
          pointHoverRadius: (ctx) => {
            const r = Number(ctx?.raw?.r);
            return (Number.isFinite(r) && r > 0 ? r : 6) + 2;
          },
          pointBackgroundColor: withMrColorAlpha(color, 0.45),
          pointBorderColor: withMrColorAlpha(color, 0.9),
          pointBorderWidth: 1.5,
        };
      });

      chartRef.current = new Chart(canvasRef.current, {
        type: 'scatter',
        data: { datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          parsing: false,
          interaction: { mode: 'nearest', intersect: true },
          onClick: (_event, elements) => {
            if (!elements?.length) {
              onSelectBarRef.current?.(null);
              return;
            }
            const hit = elements[0];
            const row = datasets[hit.datasetIndex]?.data?.[hit.index];
            if (!row) return;
            onSelectBarRef.current?.({
              modelId: row.modelId,
              dtd: row.dtd,
              mae: row.mae,
              winRate: row.winRate,
              n: row.n,
            });
          },
          plugins: {
            legend: {
              display: showLegends !== false,
              labels: { color: colors.text },
            },
            tooltip: {
              enabled: showTooltip !== false,
              callbacks: {
                title: (items) => {
                  const raw = items?.[0]?.raw;
                  return raw?.dtd != null ? `DTD ${raw.dtd}` : '';
                },
                label: (item) => {
                  const raw = item.raw || {};
                  const yPart = isWinRate
                    ? `won ${formatPct(raw.winRate)} of groups (closest prediction)`
                    : `${formatMaePhrase(raw.mae)} (MAE)`;
                  return `${raw.modelId || item.dataset.label}: ${yPart} · n=${raw.n ?? '—'}`;
                },
              },
            },
          },
          scales: {
            x: {
              type: isLogX ? 'logarithmic' : 'linear',
              reverse: linearReverse,
              title: {
                display: showAxisLabels !== false,
                text: isLogX
                  ? `${formatDtdAxisTitle('days')} (log)`
                  : formatDtdAxisTitle('days'),
                color: colors.textSecondary,
              },
              ticks: {
                color: colors.textSecondary,
                callback: (value) => {
                  const n = Number(value);
                  if (!Number.isFinite(n)) return '';
                  if (isLogX && n <= DTD_LOG_AXIS_FLOOR) return '0';
                  if (n >= 100) return String(Math.round(n));
                  if (Number.isInteger(n)) return String(n);
                  return '';
                },
              },
              grid: { color: colors.grid },
              min: isLogX ? DTD_LOG_AXIS_FLOOR : 0,
              max: Math.max(maxDtd, isLogX ? DTD_LOG_AXIS_FLOOR * 2 : 1),
            },
            y: {
              title: {
                display: showAxisLabels !== false,
                text: bubbleChartModel.yLabel,
                color: colors.textSecondary,
              },
              ticks: { color: colors.textSecondary },
              grid: { color: colors.grid },
              beginAtZero: true,
              suggestedMax: isWinRate ? 100 : undefined,
            },
          },
        },
      });
    } else {
      const datasets = (stackChartModel.datasets || []).map((ds) => {
        const color = getMrModelColor(ds.modelId);
        return {
          ...ds,
          type: 'bar',
          backgroundColor: withMrColorAlpha(color, 0.75),
          borderColor: withMrColorAlpha(color, 0.95),
          borderWidth: 1,
          data: (ds.data || []).map((row) => Number(row.y) || 0),
          rawRows: ds.data || [],
        };
      });

      chartRef.current = new Chart(canvasRef.current, {
        type: 'bar',
        data: {
          labels: stackChartModel.labels || [],
          datasets,
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          onClick: (_event, elements) => {
            if (!elements?.length) {
              onSelectBarRef.current?.(null);
              return;
            }
            const hit = elements[0];
            const row = datasets[hit.datasetIndex]?.rawRows?.[hit.index];
            if (!row) return;
            onSelectBarRef.current?.({
              modelId: row.modelId,
              dtd: row.dtd,
              mae: row.mae,
              winRate: row.winRate,
              winsGroups: row.winsGroups,
              winsPax: row.winsPax,
              shareGroups: row.shareGroups,
              sharePax: row.sharePax,
              n: row.n,
            });
          },
          plugins: {
            legend: {
              display: showLegends !== false,
              labels: { color: colors.text },
            },
            tooltip: {
              enabled: showTooltip !== false,
              callbacks: {
                title: (items) => {
                  const dtd = items?.[0]?.label;
                  return dtd != null ? `DTD ${dtd}` : '';
                },
                label: (item) => {
                  const row = datasets[item.datasetIndex]?.rawRows?.[item.dataIndex] || {};
                  const share = isPax ? row.sharePax : row.shareGroups;
                  const abs = isPax ? row.winsPax : row.winsGroups;
                  const absLabel = isPax
                    ? `${formatCount(abs, 0)} requested guests`
                    : `${formatCount(abs, 1)} groups`;
                  return `${row.modelId || item.dataset.label}: ${absLabel} · ${formatPct(share)} · n=${row.n ?? '—'}`;
                },
              },
            },
          },
          scales: {
            x: {
              stacked: true,
              reverse: categoryReverse,
              title: {
                display: showAxisLabels !== false,
                text: 'Days before departure (DTD)',
                color: colors.textSecondary,
              },
              ticks: { color: colors.textSecondary },
              grid: { color: colors.grid },
            },
            y: {
              stacked: true,
              title: {
                display: showAxisLabels !== false,
                text: stackChartModel.yLabel,
                color: colors.textSecondary,
              },
              ticks: {
                color: colors.textSecondary,
                callback: (value) => (isShare ? `${value}%` : value),
              },
              grid: { color: colors.grid },
              beginAtZero: true,
              max: stackChartModel.max100 ? 100 : undefined,
            },
          },
        },
      });
    }

    applyAxisLabelVisibility(chartRef.current, showAxisLabels !== false);
    return () => {
      chartRef.current?.destroy();
      chartRef.current = null;
    };
  }, [
    bubbleChartModel,
    categoryReverse,
    isBubble,
    isPax,
    isShare,
    linearReverse,
    showAxisLabels,
    showGraph,
    showLegends,
    showTooltip,
    stackChartModel,
  ]);

  const winnerRows = useMemo(() => {
    const dtds = [...winners.keys()].sort((a, b) => b - a);
    return dtds.map((dtd) => {
      const row = winners.get(dtd);
      return { dtd, ...row };
    });
  }, [winners]);

  const snapshotItems = [
    { key: 'groups', label: 'Groups loaded', value: String(loadedCount) },
    { key: 'stacks', label: 'Model×DTD (n≥min)', value: String(summary.nBubbles ?? 0) },
    ...summary.farWinners.filter((row) => row.modelId).map((row) => ({
      key: `far-${row.dtd}`,
      label: `DTD ${row.dtd} winner`,
      value: `${row.modelId} · ${formatPct(row.winRate)} wins`,
    })),
  ];

  const winPhrase = (row) => {
    if (!row) return '';
    if (isBubble) {
      return bubbleY === LEAD_TIME_Y_METRICS.WIN_RATE
        ? `${formatPct(row.winRate)} win rate`
        : formatMaePhrase(row.mae);
    }
    if (isPax) {
      return `${formatCount(row.winsPax, 0)} pax (${formatPct(row.sharePax)})`;
    }
    return `${formatCount(row.winsGroups, 1)} groups (${formatPct(row.shareGroups)})`;
  };

  return (
    <article className={['focus-panel', 'talia-report', 'mr-lead-time-accuracy', reportShellClassName].filter(Boolean).join(' ')}>
      <header className="talia-report__header">
        <div className="talia-report__header-left">
          <h2 className="talia-report__title">MR Lead-Time Accuracy</h2>
          <p className="talia-report__subtitle">
            {isBubble
              ? 'Which model would have been better at each lead time · bubbles = MAE / win rate'
              : 'Which model wins at each lead time · stacked share of closest predictions'}
            {seriesLoading ? ' · loading / scoring…' : ''}
          </p>
        </div>
      </header>

      {showFilters ? (
        <div className="talia-report-filters" aria-label="Lead-time accuracy filters">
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
            <span className="talia-report-filters__label">Chart</span>
            <select
              className="talia-report-filters__input"
              value={chartView}
              onChange={(e) => onChartView?.(e.target.value)}
            >
              <option value={LEAD_TIME_CHART_VIEWS.STACK}>Stacked wins (client)</option>
              <option value={LEAD_TIME_CHART_VIEWS.BUBBLE}>Bubble scatter (detail)</option>
            </select>
          </label>
          {isBubble ? (
            <>
              <label className="talia-report-filters__group">
                <span className="talia-report-filters__label">Y metric</span>
                <select
                  className="talia-report-filters__input"
                  value={bubbleY}
                  onChange={(e) => onBubbleY?.(e.target.value)}
                >
                  <option value={LEAD_TIME_Y_METRICS.MAE}>Average error in guests (MAE)</option>
                  <option value={LEAD_TIME_Y_METRICS.WIN_RATE}>Win rate % (closest prediction)</option>
                </select>
              </label>
              <label className="talia-report-filters__group">
                <span className="talia-report-filters__label">X scale</span>
                <select
                  className="talia-report-filters__input"
                  value={xScale}
                  onChange={(e) => onXScale?.(e.target.value)}
                >
                  <option value={LEAD_TIME_X_SCALES.LINEAR}>Linear (actual days)</option>
                  <option value={LEAD_TIME_X_SCALES.LOG}>Logarithmic</option>
                </select>
              </label>
            </>
          ) : (
            <>
              <label className="talia-report-filters__group">
                <span className="talia-report-filters__label">Y axis</span>
                <select
                  className="talia-report-filters__input"
                  value={stackY}
                  onChange={(e) => onStackY?.(e.target.value)}
                >
                  <option value={LEAD_TIME_STACK_Y.GROUPS}>Number of groups won</option>
                  <option value={LEAD_TIME_STACK_Y.PAX}>Requested guests in groups won</option>
                </select>
              </label>
              <label className="talia-report-filters__group">
                <span className="talia-report-filters__label">Stack</span>
                <select
                  className="talia-report-filters__input"
                  value={stackMode}
                  onChange={(e) => onStackMode?.(e.target.value)}
                >
                  <option value={LEAD_TIME_STACK_MODE.SHARE}>Share (100%)</option>
                  <option value={LEAD_TIME_STACK_MODE.ABSOLUTE}>Absolute</option>
                </select>
              </label>
            </>
          )}
          <label className="talia-report-filters__group">
            <span className="talia-report-filters__label">Min n</span>
            <input
              type="number"
              min={1}
              max={100}
              className="talia-report-filters__input"
              value={minN}
              onChange={(e) => onMinN?.(Math.max(1, Number(e.target.value) || DEFAULT_LEAD_TIME_MIN_N))}
            />
          </label>
          <label className="talia-report-filters__group mr-lead-time-accuracy__check">
            <input
              type="checkbox"
              checked={excludeOutliers !== false}
              onChange={(e) => onExcludeOutliers?.(e.target.checked)}
            />
            <span>
              Exclude outliers
              {outlierCount ? ` (${outlierCount} @ DTD 180)` : ''}
            </span>
          </label>
          <div className="talia-report-filters__group mr-lead-time-accuracy__chips" aria-label="Requested guests">
            <span className="talia-report-filters__label">Requested guests</span>
            <div className="mr-lead-time-accuracy__chip-row">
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
          </div>
          <div className="talia-report-filters__group mr-lead-time-accuracy__chips" aria-label="Change frequency">
            <span className="talia-report-filters__label">Change frequency</span>
            <div className="mr-lead-time-accuracy__chip-row">
              {CHANGE_FREQ_BANDS.map((band) => {
                const active = !changeFreqBands.length
                  || changeFreqBands.map(String).includes(band.id);
                return (
                  <button
                    key={band.id}
                    type="button"
                    className={`talia-btn talia-btn--secondary${active && changeFreqBands.length ? ' is-active' : ''}`}
                    onClick={() => onChangeFreqBands?.(toggleInList(changeFreqBands, band.id))}
                  >
                    {band.label}
                  </button>
                );
              })}
              {changeFreqBands.length ? (
                <button type="button" className="talia-btn talia-btn--secondary" onClick={() => onChangeFreqBands?.([])}>
                  All frequencies
                </button>
              ) : null}
            </div>
            <p className="mr-lead-time-accuracy__filter-hint">
              Header change-day count (how often the group was revised before sail).
            </p>
          </div>
          <div className="talia-report-filters__group mr-lead-time-accuracy__chips" aria-label="Named recency">
            <span className="talia-report-filters__label">Named recency</span>
            <div className="mr-lead-time-accuracy__chip-row">
              {NAMED_RECENCY_BANDS.map((band) => {
                const active = !namedRecencyBands.length
                  || namedRecencyBands.map(String).includes(band.id);
                return (
                  <button
                    key={band.id}
                    type="button"
                    className={`talia-btn talia-btn--secondary${active && namedRecencyBands.length ? ' is-active' : ''}`}
                    onClick={() => onNamedRecencyBands?.(toggleInList(namedRecencyBands, band.id))}
                  >
                    {band.label}
                  </button>
                );
              })}
              {namedRecencyBands.length ? (
                <button type="button" className="talia-btn talia-btn--secondary" onClick={() => onNamedRecencyBands?.([])}>
                  All named
                </button>
              ) : null}
            </div>
            <p className="mr-lead-time-accuracy__filter-hint">
              Named ÷ requested at the observation hold (how named the group was when scored).
            </p>
          </div>
          <div className="talia-report-filters__group mr-lead-time-accuracy__chips" aria-label="Outcome closeness">
            <span className="talia-report-filters__label">Outcome closeness</span>
            <div className="mr-lead-time-accuracy__chip-row">
              {OUTCOME_CLOSENESS_BANDS.map((band) => {
                const active = !outcomeCloseness.length
                  || outcomeCloseness.map(String).includes(band.id);
                return (
                  <button
                    key={band.id}
                    type="button"
                    className={`talia-btn talia-btn--secondary${active && outcomeCloseness.length ? ' is-active' : ''}`}
                    onClick={() => onOutcomeCloseness?.(toggleInList(outcomeCloseness, band.id))}
                  >
                    {band.label}
                  </button>
                );
              })}
              {outcomeCloseness.length ? (
                <button type="button" className="talia-btn talia-btn--secondary" onClick={() => onOutcomeCloseness?.([])}>
                  All outcomes
                </button>
              ) : null}
            </div>
            <p className="mr-lead-time-accuracy__filter-hint">
              Final named ÷ requested at sail (how close the group got to filling).
            </p>
          </div>
          <div className="talia-report-filters__group mr-lead-time-accuracy__chips" aria-label="Group types">
            <span className="talia-report-filters__label">Group type</span>
            <div className="mr-lead-time-accuracy__chip-row">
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
          <div className="talia-report-filters__group mr-lead-time-accuracy__chips" aria-label="Models">
            <span className="talia-report-filters__label">Models</span>
            <div className="mr-lead-time-accuracy__chip-row">
              {LEAD_TIME_MODEL_IDS.map((id) => {
                const active = modelIds.includes(id);
                return (
                  <button
                    key={id}
                    type="button"
                    className={`talia-btn talia-btn--secondary${active ? ' is-active' : ''}`}
                    onClick={() => {
                      const next = toggleInList(modelIds, id);
                      onModelIds?.(next.length ? next : [...LEAD_TIME_MODEL_IDS]);
                    }}
                  >
                    <span
                      className="mr-lead-time-accuracy__swatch"
                      style={{ background: getMrModelColor(id) }}
                      aria-hidden
                    />
                    {id}
                  </button>
                );
              })}
            </div>
          </div>
          <button type="button" className="talia-btn talia-btn--secondary" onClick={onUseHeaderDates}>
            Use header dates
          </button>
          <button type="button" className="talia-btn talia-btn--secondary" onClick={onFullHistory}>
            Full sailed history
          </button>
          {datesFollowGlobal ? (
            <p className="mr-lead-time-accuracy__note">
              Following header dates{criteriaSummary ? ` · ${criteriaSummary}` : ''}.
            </p>
          ) : null}
        </div>
      ) : null}

      {showSnapshot ? <ReportSnapshot items={snapshotItems} /> : null}

      {headline?.modelId ? (
        <p className="mr-lead-time-accuracy__winner" role="status">
          {focusWinner?.modelId
            ? (
              <>
                At DTD
                {' '}
                <strong>{focusDtd}</strong>
                {' · '}
                <strong>{focusWinner.modelId}</strong>
                {' '}
                wins ·
                {' '}
                {winPhrase(focusWinner)}
                {focusWinner.nextModelId
                  ? ` vs ${focusWinner.nextModelId}`
                  : ''}
                {' · '}
                {formatMaePhrase(focusWinner.mae)}
                {' · n='}
                {focusWinner.n}
              </>
            )
            : (
              <>
                At DTD
                {' '}
                <strong>{headlineDtd}</strong>
                {' · '}
                <strong>{headline.modelId}</strong>
                {' '}
                would have been better ·
                {' '}
                {winPhrase(headline)}
                {headline.nextModelId
                  ? ` vs ${headline.nextModelId}`
                  : ''}
                {' · n='}
                {headline.n}
              </>
            )}
        </p>
      ) : null}

      <main className="talia-report__content talia-report__content--scroll mr-lead-time-accuracy__content">
        {showGraph ? (
          <>
            <div
              className="mr-lead-time-accuracy__chart-host"
              role="img"
              aria-label={isBubble
                ? 'Model accuracy bubbles by lead time'
                : 'Model win share stacked by lead time'}
            >
              <canvas ref={canvasRef} />
            </div>
            <p className="mr-lead-time-accuracy__note">
              X = days before departure
              {departureLeft
                ? ' (departure on the left — Appearance → Time direction)'
                : ' (departure on the right — Appearance → Time direction)'}
              {isBubble && xScale === LEAD_TIME_X_SCALES.LOG ? ' · log scale' : ''}
              {' · Y = '}
              {isBubble
                ? (bubbleY === LEAD_TIME_Y_METRICS.WIN_RATE
                  ? 'win rate % (how often this model was closest) · bubble size = n'
                  : 'average error in guests / MAE · bubble size = n')
                : (isShare
                  ? (isPax
                    ? 'share of requested guests in groups each model won'
                    : 'share of groups each model won (100% stack)')
                  : (isPax
                    ? 'requested guests in groups won'
                    : 'number of groups won'))}
              {' · win = closest expected to final named · checkpoints '}
              {ACCURACY_DTD_CHECKPOINTS.join(', ')}
              {' when history exists · min n = '}
              {minN}
              .
            </p>
          </>
        ) : (
          <p className="mr-lead-time-accuracy__note">Turn on Views → Graph to show the chart.</p>
        )}

        {!stacks.length && !seriesLoading ? (
          <div className="talia-callout" role="status">
            <p>
              No lead-time wins for the current filters.
              Widen dates, clear size / change / named filters, or load more groups.
            </p>
          </div>
        ) : null}

        <div className="talia-report__actions-bar" aria-label="Load more groups">
          <span className="mr-lead-time-accuracy__note">
            Loaded {loadedCount} of {availableCount} sailed groups in window.
          </span>
          {loadedCount < availableCount ? (
            <button type="button" className="talia-btn talia-btn--secondary" onClick={onLoadMore}>
              Load more
            </button>
          ) : null}
        </div>

        <ReportDataDetails visible={showDetails} className="mr-lead-time-accuracy__details" as="aside">
          {selectedBar ? (
            <div className="talia-card">
              <p className="mr-lead-time-accuracy__kicker">
                {isBubble ? 'Selected bubble' : 'Selected stack'}
              </p>
              <p>
                <strong>{selectedBar.modelId}</strong>
                {' · DTD '}
                {selectedBar.dtd}
              </p>
              <p className="mr-lead-time-accuracy__muted">
                {isBubble
                  ? (
                    <>
                      {formatMaePhrase(selectedBar.mae)}
                      {' (MAE) · won '}
                      {formatPct(selectedBar.winRate)}
                      {' of groups · n='}
                      {selectedBar.n}
                    </>
                  )
                  : (
                    <>
                      {formatCount(selectedBar.winsGroups, 1)}
                      {' groups ('}
                      {formatPct(selectedBar.shareGroups)}
                      {') · '}
                      {formatCount(selectedBar.winsPax, 0)}
                      {' pax ('}
                      {formatPct(selectedBar.sharePax)}
                      {') · '}
                      {formatMaePhrase(selectedBar.mae)}
                      {' · n='}
                      {selectedBar.n}
                    </>
                  )}
              </p>
            </div>
          ) : null}

          {winnerRows.length ? (
            <div className="talia-card">
              <p className="mr-lead-time-accuracy__kicker">Winner by lead time</p>
              <table className="mr-lead-time-accuracy__table">
                <thead>
                  <tr>
                    <th>DTD</th>
                    <th>Winner</th>
                    <th title="Groups won (fractional ties).">Groups</th>
                    <th title="Requested guests in groups won.">Pax</th>
                    <th title="Share of groups won.">Win %</th>
                    <th title="Average error in guests (MAE). Lower is better.">Avg error</th>
                    <th>n</th>
                    <th>Next</th>
                  </tr>
                </thead>
                <tbody>
                  {winnerRows.map((row) => (
                    <tr key={row.dtd}>
                      <td>{row.dtd}</td>
                      <td>
                        <span
                          className="mr-lead-time-accuracy__swatch"
                          style={{ background: getMrModelColor(row.modelId) }}
                          aria-hidden
                        />
                        {row.modelId}
                      </td>
                      <td>{formatCount(row.winsGroups, 1)}</td>
                      <td>{formatCount(row.winsPax, 0)}</td>
                      <td>{formatPct(row.shareGroups ?? row.winRate)}</td>
                      <td>{formatMetric(row.mae)}</td>
                      <td>{row.n}</td>
                      <td>
                        {row.nextModelId
                          ? `${row.nextModelId}`
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </ReportDataDetails>

        <ReportProvenance visible={showProvenance}>
          <p>sourceMrPath / sourceMrPathDays · scored client-side at each present DTD checkpoint (D024).</p>
          {path?.feedThrough ? <p>{path.feedThrough}</p> : null}
          {path?.assumptions ? <p>{path.assumptions}</p> : null}
        </ReportProvenance>
      </main>
    </article>
  );
};

export default MrLeadTimeAccuracyPresenter;
