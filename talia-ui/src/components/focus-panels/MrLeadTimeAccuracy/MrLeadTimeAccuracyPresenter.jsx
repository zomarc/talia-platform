/**
 * MR Lead-Time Accuracy presenter — model bubbles vs DTD (D024).
 */

import React, { useEffect, useMemo, useRef } from 'react';
import { Chart, registerables } from 'chart.js';
import {
  applyAxisLabelVisibility,
  getChartColors,
} from '../../../lib/chartConfig';
import {
  ACCURACY_DTD_CHECKPOINTS,
  DEFAULT_LEAD_TIME_MIN_N,
  DEFAULT_LEAD_TIME_X_SCALE,
  LEAD_TIME_MODEL_IDS,
  LEAD_TIME_X_SCALES,
  LEAD_TIME_Y_METRICS,
  OUTCOME_CLOSENESS_BANDS,
  buildLeadTimeAccuracyChartModel,
  formatSizeBandLabel,
  summarizeLeadTimeAccuracy,
  winnerByDtd,
} from '../../../lib/mrModels/index.js';
import {
  getMrModelColor,
  withMrColorAlpha,
} from '../../../lib/mrModels/display.js';
import {
  DTD_LINEAR_AXIS_REVERSE,
  DTD_LOG_AXIS_FLOOR,
  formatDtdAxisTitle,
} from '../../../lib/dtdHorizon.js';
import { useReportShellOptions } from '../../../hooks/useReportShellOptions';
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
  bubbles = [],
  seriesLoading = false,
  yMetric = LEAD_TIME_Y_METRICS.MAE,
  onYMetric,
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
  groupTypes = [],
  onGroupTypes,
  groupTypeOptions = [],
  modelIds = [],
  onModelIds,
  selectedBubble = null,
  onSelectBubble,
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
  const bubbleIndexRef = useRef([]);
  const onSelectBubbleRef = useRef(onSelectBubble);
  onSelectBubbleRef.current = onSelectBubble;

  const chartModel = useMemo(() => buildLeadTimeAccuracyChartModel(bubbles, {
    modelIds,
    yMetric,
    xScale,
    logFloor: DTD_LOG_AXIS_FLOOR,
    minN,
    hideBelowMinN: true,
  }), [bubbles, minN, modelIds, xScale, yMetric]);

  const winners = useMemo(
    () => winnerByDtd(bubbles, { yMetric, minN }),
    [bubbles, minN, yMetric]
  );

  const summary = useMemo(
    () => summarizeLeadTimeAccuracy(bubbles, { yMetric, minN }),
    [bubbles, minN, yMetric]
  );

  const focusDtd = selectedBubble?.dtd != null ? Number(selectedBubble.dtd) : null;
  const focusWinner = focusDtd != null ? winners.get(focusDtd) : null;
  const headlineDtd = focusDtd != null && Number.isFinite(focusDtd)
    ? focusDtd
    : (summary.farWinners.find((row) => row.modelId)?.dtd ?? null);
  const headline = headlineDtd != null ? winners.get(headlineDtd) : null;

  const globalShipLabel = !globalShip || globalShip === SHIP_FILTER_ALL ? 'All' : globalShip;

  useEffect(() => {
    if (!showGraph || !canvasRef.current) return undefined;
    const colors = getChartColors();
    const datasets = (chartModel.datasets || []).map((ds) => {
      const color = getMrModelColor(ds.modelId);
      return {
        ...ds,
        backgroundColor: withMrColorAlpha(color, 0.45),
        borderColor: withMrColorAlpha(color, 0.9),
        borderWidth: 1.5,
      };
    });

    bubbleIndexRef.current = datasets.flatMap((ds, datasetIndex) => (
      (ds.data || []).map((point, index) => ({ datasetIndex, index, point }))
    ));

    if (chartRef.current) {
      chartRef.current.destroy();
      chartRef.current = null;
    }

    const isWinRate = chartModel.yMetric === LEAD_TIME_Y_METRICS.WIN_RATE;
    const isLogX = chartModel.xScale === LEAD_TIME_X_SCALES.LOG;
    const maxDtd = Math.max(...(chartModel.dtds?.length ? chartModel.dtds : [180]));
    // Use scatter (not bubble): Chart.js bubble + parsing:false drops `r` → invisible points.
    // Size comes from pointRadius reading raw.r (same pattern as MrModelAccuracy).
    const scatterDatasets = datasets.map((ds) => ({
      ...ds,
      type: 'scatter',
      showLine: false,
      pointRadius: (ctx) => {
        const r = Number(ctx?.raw?.r);
        return Number.isFinite(r) && r > 0 ? r : 6;
      },
      pointHoverRadius: (ctx) => {
        const r = Number(ctx?.raw?.r);
        return (Number.isFinite(r) && r > 0 ? r : 6) + 2;
      },
      pointBackgroundColor: ds.backgroundColor,
      pointBorderColor: ds.borderColor,
      pointBorderWidth: ds.borderWidth ?? 1.5,
    }));

    chartRef.current = new Chart(canvasRef.current, {
      type: 'scatter',
      data: { datasets: scatterDatasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        parsing: false,
        interaction: { mode: 'nearest', intersect: true },
        onClick: (_event, elements) => {
          if (!elements?.length) {
            onSelectBubbleRef.current?.(null);
            return;
          }
          const hit = elements[0];
          const row = scatterDatasets[hit.datasetIndex]?.data?.[hit.index];
          if (!row) return;
          onSelectBubbleRef.current?.({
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
            // Departure on the left — matches Retrospect visual (see DTD_LINEAR_AXIS_REVERSE).
            type: isLogX ? 'logarithmic' : 'linear',
            reverse: DTD_LINEAR_AXIS_REVERSE,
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
              text: chartModel.yLabel,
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

    applyAxisLabelVisibility(chartRef.current, showAxisLabels !== false);
    return () => {
      chartRef.current?.destroy();
      chartRef.current = null;
    };
  }, [chartModel, showAxisLabels, showGraph, showLegends, showTooltip]);

  const winnerRows = useMemo(() => {
    const dtds = [...winners.keys()].sort((a, b) => b - a);
    return dtds.map((dtd) => {
      const row = winners.get(dtd);
      return { dtd, ...row };
    });
  }, [winners]);

  const snapshotItems = [
    { key: 'groups', label: 'Groups loaded', value: String(loadedCount) },
    { key: 'bubbles', label: 'Bubbles (n≥min)', value: String(summary.nBubbles ?? 0) },
    ...summary.farWinners.filter((row) => row.modelId).map((row) => ({
      key: `far-${row.dtd}`,
      label: `DTD ${row.dtd} winner`,
      value: `${row.modelId} · ${formatMaePhrase(row.mae)}`,
    })),
  ];

  return (
    <article className={['focus-panel', 'talia-report', 'mr-lead-time-accuracy', reportShellClassName].filter(Boolean).join(' ')}>
      <header className="talia-report__header">
        <div className="talia-report__header-left">
          <h2 className="talia-report__title">MR Lead-Time Accuracy</h2>
          <p className="talia-report__subtitle">
            Which model would have been better at each lead time · Y = average error in guests (MAE) or win rate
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
            <span className="talia-report-filters__label">Y metric</span>
            <select
              className="talia-report-filters__input"
              value={yMetric}
              onChange={(e) => onYMetric?.(e.target.value)}
            >
              <option value={LEAD_TIME_Y_METRICS.MAE}>Average error in guests (MAE) — lower better</option>
              <option value={LEAD_TIME_Y_METRICS.WIN_RATE}>Win rate % — how often this model was closest</option>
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
                {formatMaePhrase(focusWinner.mae)}
                {focusWinner.nextModelId
                  ? ` vs ${focusWinner.nextModelId} ${formatMaePhrase(focusWinner.nextMae)}`
                  : ''}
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
                {formatMaePhrase(headline.mae)}
                {headline.nextModelId
                  ? ` vs ${headline.nextModelId} ${formatMaePhrase(headline.nextMae)}`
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
              aria-label="Model accuracy bubbles by lead time"
            >
              <canvas ref={canvasRef} />
            </div>
            <p className="mr-lead-time-accuracy__note">
              X = days before departure (departure on the left, same as Retrospect)
              {xScale === LEAD_TIME_X_SCALES.LOG ? ' · log scale' : ' · linear'}
              {' · Y = '}
              {yMetric === LEAD_TIME_Y_METRICS.WIN_RATE
                ? 'win rate % (how often this model was closest)'
                : 'average error in guests / MAE (how far the prediction was from named outcome — lower better)'}
              {' · bubble size = n groups · checkpoints '}
              {ACCURACY_DTD_CHECKPOINTS.join(', ')}
              {' when history exists · min n = '}
              {minN}
              .
            </p>
          </>
        ) : (
          <p className="mr-lead-time-accuracy__note">Turn on Views → Graph to show the bubbles.</p>
        )}

        {!bubbles.length && !seriesLoading ? (
          <div className="talia-callout" role="status">
            <p>
              No lead-time bubbles for the current filters.
              Widen dates, clear size/outcome filters, or load more groups.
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
          {selectedBubble ? (
            <div className="talia-card">
              <p className="mr-lead-time-accuracy__kicker">Selected bubble</p>
              <p>
                <strong>{selectedBubble.modelId}</strong>
                {' · DTD '}
                {selectedBubble.dtd}
              </p>
              <p className="mr-lead-time-accuracy__muted">
                {formatMaePhrase(selectedBubble.mae)}
                {' (MAE) · won '}
                {formatPct(selectedBubble.winRate)}
                {' of groups'}
                {' · n='}
                {selectedBubble.n}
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
                    <th title="Average error in guests — how far the prediction was from named outcome (MAE). Lower is better.">Avg error (MAE)</th>
                    <th title="Share of groups this model predicted closest. Higher is better.">Win %</th>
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
                      <td>{formatMetric(row.mae)}</td>
                      <td>{formatPct(row.winRate)}</td>
                      <td>{row.n}</td>
                      <td>
                        {row.nextModelId
                          ? `${row.nextModelId} (${formatMaePhrase(row.nextMae)})`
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
