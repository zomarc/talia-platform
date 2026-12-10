/**
 * MR Lead-Time Accuracy — model win stacks vs days-to-departure (D024).
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useGlobalDateWindow } from '../../../hooks/useGlobalDateWindow';
import { useGlobalDepartureMonth } from '../../../hooks/useGlobalDepartureMonth';
import { isShipFilterActive, useGlobalShipFilter } from '../../../hooks/useGlobalShipFilter';
import usePanelTrackedFetch from '../../../hooks/usePanelTrackedFetch';
import useReportPanelLoading from '../../../hooks/useReportPanelLoading';
import { formatCriteriaDateSummary, resolveEffectiveCriteriaDateWindow } from '../../../lib/globalCriteriaDateWindow';
import {
  extractGroupIdFromEvent,
  extractShipCodeFromEvent,
  SAIL_CLEAR_EVENT,
  SAIL_SELECT_EVENT,
} from '../../../lib/eventBus';
import { useReportShellOptions } from '../../../hooks/useReportShellOptions';
import {
  ACCURACY_DTD_CHECKPOINTS,
  DEFAULT_LEAD_TIME_BUBBLE_Y,
  DEFAULT_LEAD_TIME_CHART_VIEW,
  DEFAULT_LEAD_TIME_MIN_N,
  DEFAULT_LEAD_TIME_STACK_MODE,
  DEFAULT_LEAD_TIME_STACK_Y,
  DEFAULT_LEAD_TIME_X_SCALE,
  LEAD_TIME_MODEL_IDS,
  LEAD_TIME_STACK_MODE,
  LEAD_TIME_STACK_Y,
  SIZE_BANDS,
  aggregateLeadTimeWinStacks,
  buildLeadTimeAccuracyPoints,
  flagOutlierGroupIds,
  filterPointsExcludingOutlierGroups,
  holdAtObservationDtd,
} from '../../../lib/mrModels/index.js';
import { resolveSourceMrPathEmptyState } from '../../../lib/sourceMrPathEmpty';
import PanelDataState from '../../shared/PanelDataState';
import MrLeadTimeAccuracyPresenter from './MrLeadTimeAccuracyPresenter';

const COMPONENT = 'MrLeadTimeAccuracy';
const SERIES_LIMIT = 60;
const SERIES_PAGE = 40;
const FETCH_CONCURRENCY = 8;
/** Score a few checkpoints per yield so the tab stays responsive. */
const DTD_SCORE_CHUNK = 3;

const PATH_QUERY = `
  query MrLeadTimeAccuracyPath($shipCode: String, $dateFrom: String, $dateTo: String) {
    sourceMrPath(shipCode: $shipCode, dateFrom: $dateFrom, dateTo: $dateTo) {
      feedThrough
      assumptions
      sailedGroupCount
      unfilteredSailedCount
      ships
      sailDateMin
      sailDateMax
      groups {
        groupId
        shipCode
        sailDateFrom
        sailDateTo
        status
        currentStatus
        requestedGuests
        namedGuests
        sourceMr
        changeDays
        cancelled
      }
    }
  }
`;

const DAYS_QUERY = `
  query MrLeadTimeAccuracyDays($groupId: ID!) {
    sourceMrPathDays(groupId: $groupId) {
      groupId
      sailDateFrom
      namedGuests
      days {
        changedDate
        status
        requestedGuests
        namedGuests
        sourceMr
        taliaMr
        sourceExpectedGuests
        taliaExpectedGuests
        manual
        cancelled
      }
    }
  }
`;

const dateKey = (value) => {
  const match = String(value || '').match(/\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : '';
};

const sailDatesFromDetail = (detail) => {
  const row = detail?.row_data && typeof detail.row_data === 'object' ? detail.row_data : {};
  const from = dateKey(detail?.sail_date_from || row.sail_date_from || row.sail_from_date);
  if (!from) return null;
  const to = dateKey(detail?.sail_date_to || row.sail_date_to || row.sail_to_date) || from;
  return { from, to };
};

const isActiveForwardGroup = (row) => row && !row.cancelled;

const MrLeadTimeAccuracyContainer = ({ panelInstanceId, panelComponentId }) => {
  const [path, setPath] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [shipChoice, setShipChoice] = useState('global');
  const [datesFollowGlobal, setDatesFollowGlobal] = useState(true);
  const [localFrom, setLocalFrom] = useState('');
  const [localTo, setLocalTo] = useState('');
  const [seriesList, setSeriesList] = useState([]);
  const [seriesLoading, setSeriesLoading] = useState(false);
  const [loadLimit, setLoadLimit] = useState(SERIES_LIMIT);
  const [rawPoints, setRawPoints] = useState([]);
  const [scoreBusy, setScoreBusy] = useState(false);

  const [chartView, setChartView] = useState(DEFAULT_LEAD_TIME_CHART_VIEW);
  const [stackY, setStackY] = useState(DEFAULT_LEAD_TIME_STACK_Y);
  const [stackMode, setStackMode] = useState(DEFAULT_LEAD_TIME_STACK_MODE);
  const [bubbleY, setBubbleY] = useState(DEFAULT_LEAD_TIME_BUBBLE_Y);
  const [xScale, setXScale] = useState(DEFAULT_LEAD_TIME_X_SCALE);
  const [minN, setMinN] = useState(DEFAULT_LEAD_TIME_MIN_N);
  const [sizeBands, setSizeBands] = useState([]);
  const [outcomeCloseness, setOutcomeCloseness] = useState([]);
  const [changeFreqBands, setChangeFreqBands] = useState([]);
  const [namedRecencyBands, setNamedRecencyBands] = useState([]);
  const [groupTypes, setGroupTypes] = useState([]);
  const [modelIds, setModelIds] = useState([...LEAD_TIME_MODEL_IDS]);
  const [selectedBar, setSelectedBar] = useState(null);
  const [excludeOutliersLocal, setExcludeOutliersLocal] = useState(null);

  const { excludeMrOutliers: excludeMrOutliersView } = useReportShellOptions(
    panelComponentId,
    panelInstanceId
  );
  const excludeOutliers = excludeOutliersLocal == null
    ? excludeMrOutliersView !== false
    : excludeOutliersLocal;

  const { isPaused, shouldSkipRefresh, fetchGraphql, onResumeFetch } = usePanelTrackedFetch(
    panelInstanceId,
    panelComponentId
  );
  const loadPathRef = useRef(null);

  const globalDates = useGlobalDateWindow();
  const globalMonth = useGlobalDepartureMonth();
  const globalShip = useGlobalShipFilter();
  const globalWindow = useMemo(() => resolveEffectiveCriteriaDateWindow({
    dateFrom: globalDates.dateFrom,
    dateTo: globalDates.dateTo,
    departureMonth: globalMonth,
  }), [globalDates.dateFrom, globalDates.dateTo, globalMonth]);

  const effectiveShip = shipChoice === 'global' ? globalShip : shipChoice;
  const effectiveFrom = datesFollowGlobal ? (globalWindow.from || '') : localFrom;
  const effectiveTo = datesFollowGlobal ? (globalWindow.to || '') : localTo;
  const queryShip = isShipFilterActive(effectiveShip) ? effectiveShip : null;

  const loadPath = useCallback(() => {
    if (shouldSkipRefresh()) return;
    setLoading(true);
    setError(null);
    fetchGraphql({
      query: PATH_QUERY,
      variables: {
        shipCode: queryShip,
        dateFrom: effectiveFrom || null,
        dateTo: effectiveTo || null,
      },
      component: panelComponentId || COMPONENT,
      purpose: 'Load MR lead-time accuracy path',
      tableName: 'sw_etl_group',
    }).then((data) => {
      setPath(data?.sourceMrPath || null);
    }).catch((err) => {
      if (err?.code === 'PANEL_PAUSED') return;
      setError(err);
      setPath(null);
    }).finally(() => setLoading(false));
  }, [effectiveFrom, effectiveTo, fetchGraphql, panelComponentId, queryShip, shouldSkipRefresh]);

  loadPathRef.current = loadPath;

  useEffect(() => {
    loadPath();
  }, [loadPath]);

  useEffect(() => {
    const unsubscribe = onResumeFetch(() => { loadPathRef.current?.(); });
    return typeof unsubscribe === 'function' ? unsubscribe : undefined;
  }, [onResumeFetch]);

  const forwardGroups = useMemo(
    () => (path?.groups || []).filter(isActiveForwardGroup),
    [path]
  );

  useEffect(() => {
    if (isPaused) {
      shouldSkipRefresh();
      return undefined;
    }
    const ids = forwardGroups.slice(0, loadLimit).map((row) => row.groupId).filter(Boolean);
    if (!ids.length) {
      setSeriesList([]);
      return undefined;
    }
    let cancelled = false;
    setSeriesLoading(true);

    const fetchOne = (groupId) => fetchGraphql({
      query: DAYS_QUERY,
      variables: { groupId },
      component: panelComponentId || COMPONENT,
      purpose: 'Load MR lead-time accuracy group days',
      tableName: 'sw_etl_group_header',
    }).then((data) => data?.sourceMrPathDays || null).catch(() => null);

    (async () => {
      const rows = [];
      for (let i = 0; i < ids.length; i += FETCH_CONCURRENCY) {
        if (cancelled) return;
        const chunk = ids.slice(i, i + FETCH_CONCURRENCY);
        const part = await Promise.all(chunk.map(fetchOne));
        rows.push(...part);
        await new Promise((resolve) => window.setTimeout(resolve, 0));
      }
      if (cancelled) return;
      const metaById = Object.fromEntries(
        forwardGroups.map((g) => [String(g.groupId), g])
      );
      setSeriesList(
        rows.filter(Boolean).map((series) => {
          const meta = metaById[String(series.groupId)] || {};
          return {
            ...series,
            meta,
            shipCode: meta.shipCode || null,
            groupType: meta.groupType || null,
            changeDays: meta.changeDays,
            cancelled: Boolean(meta.cancelled),
          };
        })
      );
      setSeriesLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [fetchGraphql, forwardGroups, isPaused, loadLimit, panelComponentId, shouldSkipRefresh]);

  useEffect(() => {
    const onSailSelect = (event) => {
      if (extractGroupIdFromEvent(event?.detail)) return;
      const detail = event?.detail;
      const ship = extractShipCodeFromEvent(detail);
      if (ship) setShipChoice(String(ship).trim().toUpperCase());
      const dates = sailDatesFromDetail(detail);
      if (dates?.from) {
        setDatesFollowGlobal(false);
        setLocalFrom(dates.from);
        setLocalTo(dates.to || dates.from);
      }
    };
    const onSailClear = () => {
      setShipChoice('global');
      setDatesFollowGlobal(true);
      setLocalFrom('');
      setLocalTo('');
    };
    if (window.lastSailSelectEvent?.detail) onSailSelect({ detail: window.lastSailSelectEvent.detail });
    window.addEventListener(SAIL_SELECT_EVENT, onSailSelect);
    window.addEventListener(SAIL_CLEAR_EVENT, onSailClear);
    return () => {
      window.removeEventListener(SAIL_SELECT_EVENT, onSailSelect);
      window.removeEventListener(SAIL_CLEAR_EVENT, onSailClear);
    };
  }, []);

  const historicHolds = useMemo(() => (
    (seriesList || [])
      .map((series) => holdAtObservationDtd(series, 180))
      .filter(Boolean)
  ), [seriesList]);

  const outlierGroupIds = useMemo(
    () => flagOutlierGroupIds(seriesList || [], { observationDtd: 180 }),
    [seriesList]
  );

  useEffect(() => {
    let cancelled = false;
    const list = seriesList || [];
    if (!list.length) {
      setRawPoints([]);
      setScoreBusy(false);
      return undefined;
    }
    setScoreBusy(true);

    const checkpoints = [...ACCURACY_DTD_CHECKPOINTS];
    (async () => {
      const acc = [];
      for (let i = 0; i < checkpoints.length; i += DTD_SCORE_CHUNK) {
        if (cancelled) return;
        const slice = checkpoints.slice(i, i + DTD_SCORE_CHUNK);
        const built = buildLeadTimeAccuracyPoints(list, {
          modelIds,
          checkpoints: slice,
          historicHolds,
          peerCap: 200,
          excludeOutliers,
          outlierGroupIds,
          mr04Params: { excludeOutliers, outlierGroupIds },
        });
        acc.push(...built);
        setRawPoints([...acc]);
        await new Promise((resolve) => window.setTimeout(resolve, 0));
      }
      if (!cancelled) setScoreBusy(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [excludeOutliers, historicHolds, modelIds, outlierGroupIds, seriesList]);

  const filteredPoints = useMemo(() => filterPointsExcludingOutlierGroups(rawPoints, {
    excludeOutliers,
    outlierGroupIds,
  }), [excludeOutliers, outlierGroupIds, rawPoints]);

  const handleStackY = useCallback((next) => {
    setStackY(next);
    // Defaults: share for groups (Excel), absolute for pax (large groups visible).
    setStackMode(
      next === LEAD_TIME_STACK_Y.PAX
        ? LEAD_TIME_STACK_MODE.ABSOLUTE
        : LEAD_TIME_STACK_MODE.SHARE
    );
  }, []);

  const stacks = useMemo(() => aggregateLeadTimeWinStacks(filteredPoints, {
    sizeBands,
    groupTypes,
    modelIds,
    outcomeCloseness,
    changeFreqBands,
    namedRecencyBands,
    dateFrom: effectiveFrom,
    dateTo: effectiveTo,
    minN,
  }), [
    changeFreqBands,
    effectiveFrom,
    effectiveTo,
    filteredPoints,
    groupTypes,
    minN,
    modelIds,
    namedRecencyBands,
    outcomeCloseness,
    sizeBands,
  ]);

  const availableGroupTypes = useMemo(() => {
    const set = new Set();
    rawPoints.forEach((p) => set.add(p.groupType || 'unknown'));
    return [...set].sort();
  }, [rawPoints]);

  useReportPanelLoading(panelInstanceId, panelComponentId, loading || seriesLoading || scoreBusy);

  const emptyState = useMemo(
    () => resolveSourceMrPathEmptyState(path, {
      shipCode: queryShip,
      dateFrom: effectiveFrom || null,
      dateTo: effectiveTo || null,
    }),
    [effectiveFrom, effectiveTo, path, queryShip]
  );

  return (
    <PanelDataState
      loading={loading && !path}
      loadingMessage="Loading MR lead-time accuracy…"
      error={error}
      errorTitle="MR Lead-Time Accuracy is not available"
      empty={!loading && !error && emptyState.empty}
      emptyTitle={emptyState.title}
      emptyMessage={emptyState.message}
      onRetry={loadPath}
    >
      <MrLeadTimeAccuracyPresenter
        path={path}
        stacks={stacks}
        seriesLoading={seriesLoading || scoreBusy}
        chartView={chartView}
        onChartView={setChartView}
        stackY={stackY}
        onStackY={handleStackY}
        stackMode={stackMode}
        onStackMode={setStackMode}
        bubbleY={bubbleY}
        onBubbleY={setBubbleY}
        xScale={xScale}
        onXScale={setXScale}
        minN={minN}
        onMinN={setMinN}
        excludeOutliers={excludeOutliers}
        onExcludeOutliers={setExcludeOutliersLocal}
        outlierCount={outlierGroupIds.size}
        sizeBands={sizeBands}
        onSizeBands={setSizeBands}
        sizeBandOptions={SIZE_BANDS}
        outcomeCloseness={outcomeCloseness}
        onOutcomeCloseness={setOutcomeCloseness}
        changeFreqBands={changeFreqBands}
        onChangeFreqBands={setChangeFreqBands}
        namedRecencyBands={namedRecencyBands}
        onNamedRecencyBands={setNamedRecencyBands}
        groupTypes={groupTypes}
        onGroupTypes={setGroupTypes}
        groupTypeOptions={availableGroupTypes}
        modelIds={modelIds}
        onModelIds={setModelIds}
        selectedBar={selectedBar}
        onSelectBar={setSelectedBar}
        shipChoice={shipChoice}
        ships={path?.ships || []}
        onShipChoice={setShipChoice}
        globalShip={globalShip}
        dateFrom={effectiveFrom}
        dateTo={effectiveTo}
        datesFollowGlobal={datesFollowGlobal}
        onDateFrom={(value) => {
          setDatesFollowGlobal(false);
          setLocalFrom(value);
        }}
        onDateTo={(value) => {
          setDatesFollowGlobal(false);
          setLocalTo(value);
        }}
        onUseHeaderDates={() => {
          setDatesFollowGlobal(true);
          setLocalFrom('');
          setLocalTo('');
        }}
        onFullHistory={() => {
          setShipChoice('global');
          setDatesFollowGlobal(false);
          setLocalFrom('');
          setLocalTo('');
        }}
        loadedCount={seriesList.length}
        availableCount={forwardGroups.length}
        onLoadMore={() => setLoadLimit((n) => n + SERIES_PAGE)}
        criteriaSummary={formatCriteriaDateSummary({
          dateFrom: globalWindow.from,
          dateTo: globalWindow.to,
          departureMonth: globalMonth,
          source: globalWindow.source,
        })}
        panelInstanceId={panelInstanceId}
        panelComponentId={panelComponentId || 'mr-lead-time-accuracy'}
      />
    </PanelDataState>
  );
};

export default MrLeadTimeAccuracyContainer;
