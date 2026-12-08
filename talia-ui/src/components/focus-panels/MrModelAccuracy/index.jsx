/**
 * MR Model Accuracy — scatter + cumulative error over sail time (D023).
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useGlobalDateWindow } from '../../../hooks/useGlobalDateWindow';
import { useGlobalDepartureMonth } from '../../../hooks/useGlobalDepartureMonth';
import { isShipFilterActive, useGlobalShipFilter } from '../../../hooks/useGlobalShipFilter';
import usePanelTrackedFetch from '../../../hooks/usePanelTrackedFetch';
import useReportPanelLoading from '../../../hooks/useReportPanelLoading';
import { formatCriteriaDateSummary, resolveEffectiveCriteriaDateWindow } from '../../../lib/globalCriteriaDateWindow';
import {
  emitGroupClear,
  emitGroupSelect,
  emitSailSelect,
  extractGroupIdFromEvent,
  extractShipCodeFromEvent,
  GROUP_CLEAR_EVENT,
  GROUP_SELECT_EVENT,
  SAIL_CLEAR_EVENT,
  SAIL_SELECT_EVENT,
  shouldFollowGroupSelect,
} from '../../../lib/eventBus';
import { useReportShellOptions } from '../../../hooks/useReportShellOptions';
import {
  ACCURACY_OVER_TIME_MODEL_IDS,
  buildAccuracyOverTimePoints,
  DEFAULT_OBSERVATION_DTD,
  filterAccuracyOverTimePoints,
  flagOutlierGroupIds,
  holdAtObservationDtd,
  listSr00Outliers,
  markOutliersIqr,
  SIZE_BANDS,
  summarizeAccuracyOverTime,
} from '../../../lib/mrModels/index.js';
import { resolveMasterSailSelection } from '../../../lib/resolveMasterSailCode';
import { resolveSourceMrPathEmptyState } from '../../../lib/sourceMrPathEmpty';
import PanelDataState from '../../shared/PanelDataState';
import MrModelAccuracyPresenter from './MrModelAccuracyPresenter';

const COMPONENT = 'MrModelAccuracy';
const SERIES_LIMIT = 60;
const SERIES_PAGE = 40;
const FETCH_CONCURRENCY = 8;

const PATH_QUERY = `
  query MrModelAccuracyPath($shipCode: String, $dateFrom: String, $dateTo: String) {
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
        cancelled
      }
    }
  }
`;

const DAYS_QUERY = `
  query MrModelAccuracyDays($groupId: ID!) {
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

/** Pick a scatter point for an inbound linked group.select (highlight only). */
const findAccuracyPointForGroup = (points, groupId, preferredModelIds = []) => {
  if (groupId == null || groupId === '') return null;
  const key = String(groupId);
  const matches = (points || []).filter((p) => String(p?.groupId) === key);
  if (!matches.length) return null;
  for (const modelId of preferredModelIds || []) {
    const hit = matches.find((p) => p?.modelId === modelId);
    if (hit) return hit;
  }
  return matches[0];
};

const MrModelAccuracyContainer = ({ panelInstanceId, panelComponentId }) => {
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

  const [observationDtd, setObservationDtd] = useState(DEFAULT_OBSERVATION_DTD);
  const [sizeBands, setSizeBands] = useState([]);
  const [groupTypes, setGroupTypes] = useState([]);
  const [modelIds, setModelIds] = useState([...ACCURACY_OVER_TIME_MODEL_IDS]);
  const [useSigned, setUseSigned] = useState(false);
  const [highlightOutliers, setHighlightOutliers] = useState(true);
  const [excludeOutliersLocal, setExcludeOutliersLocal] = useState(null);
  const [selectedPoint, setSelectedPoint] = useState(null);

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
      purpose: 'Load MR model accuracy path',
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
      purpose: 'Load MR accuracy group days',
      tableName: 'sw_etl_group_header',
    }).then((data) => data?.sourceMrPathDays || null).catch(() => null);

    // Bounded concurrency — avoid hundreds of parallel GraphQL calls locking the tab.
    (async () => {
      const rows = [];
      for (let i = 0; i < ids.length; i += FETCH_CONCURRENCY) {
        if (cancelled) return;
        const chunk = ids.slice(i, i + FETCH_CONCURRENCY);
        const part = await Promise.all(chunk.map(fetchOne));
        rows.push(...part);
        // Yield so the browser can paint / handle input between chunks.
        await new Promise((resolve) => window.setTimeout(resolve, 0));
      }
      if (cancelled) return;
      const metaById = Object.fromEntries(
        forwardGroups.map((g) => [String(g.groupId), g])
      );
      setSeriesList(
        rows.filter(Boolean).map((series) => ({
          ...series,
          meta: metaById[String(series.groupId)] || {},
          shipCode: metaById[String(series.groupId)]?.shipCode || null,
          groupType: metaById[String(series.groupId)]?.groupType || null,
        }))
      );
      setSeriesLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [fetchGraphql, forwardGroups, isPaused, loadLimit, panelComponentId, shouldSkipRefresh]);

  useEffect(() => {
    const onSailSelect = (event) => {
      // A group-carrying sail select (Groups Explorer row) is highlight scope.
      // Do not narrow ship/dates — that drops the related scatter point.
      if (extractGroupIdFromEvent(event?.detail)) return;
      const detail = event?.detail;
      const ship = extractShipCodeFromEvent(detail);
      if (ship) setShipChoice(String(ship).trim().toUpperCase());
      // MSE / voyage selects must pass sail dates so sourceMrPath is scoped —
      // ship-only + global dates reloads the whole extract and starves sibling panels.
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

  // Do NOT call enrichSailSeriesForMr02 here — it peer-matches every series × every DTD
  // and freezes the tab once a few hundred groups are loaded. Single-DTD scoring below is enough.
  const historicHolds = useMemo(() => (
    (seriesList || [])
      .map((series) => holdAtObservationDtd(series, observationDtd))
      .filter(Boolean)
  ), [observationDtd, seriesList]);

  // Far-horizon outlier set (DTD 180 SR00 IQR) — shared with MR04 peer cleaning.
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

    const SCORE_CHUNK = 40;
    (async () => {
      const acc = [];
      for (let i = 0; i < list.length; i += SCORE_CHUNK) {
        if (cancelled) return;
        const slice = list.slice(i, i + SCORE_CHUNK);
        const built = buildAccuracyOverTimePoints(slice, {
          observationDtd,
          modelIds,
          historicHolds,
          peerCap: 200,
          excludeOutliers,
          outlierGroupIds,
          mr04Params: { excludeOutliers, outlierGroupIds },
        });
        acc.push(...built);
        // Progressive paint so the tab stays responsive while scoring.
        setRawPoints([...acc]);
        await new Promise((resolve) => window.setTimeout(resolve, 0));
      }
      if (!cancelled) setScoreBusy(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [excludeOutliers, historicHolds, modelIds, observationDtd, outlierGroupIds, seriesList]);

  const filtered = useMemo(() => filterAccuracyOverTimePoints(rawPoints, {
    sizeBands,
    groupTypes,
    modelIds,
    dateFrom: effectiveFrom,
    dateTo: effectiveTo,
  }), [effectiveFrom, effectiveTo, groupTypes, modelIds, rawPoints, sizeBands]);

  const points = useMemo(
    () => markOutliersIqr(filtered, { useSigned }),
    [filtered, useSigned]
  );

  const pointsRef = useRef(points);
  const modelIdsRef = useRef(modelIds);
  const seriesIdsRef = useRef(new Set());
  pointsRef.current = points;
  modelIdsRef.current = modelIds;
  seriesIdsRef.current = new Set((seriesList || []).map((row) => String(row.groupId)));

  const [linkedGroupId, setLinkedGroupId] = useState(null);

  // Linked group.select (Groups Explorer and other panels) — highlight only.
  // Own scatter clicks use link_panels:false and must not loop back through here.
  useEffect(() => {
    const applyLinkedGroup = (detail) => {
      if (!shouldFollowGroupSelect(detail)) return;
      if (detail?.selection_origin === 'mr-model-accuracy') return;
      const groupId = extractGroupIdFromEvent(detail);
      if (!groupId) return;
      setLinkedGroupId(String(groupId));
      const point = findAccuracyPointForGroup(
        pointsRef.current,
        groupId,
        modelIdsRef.current
      );
      if (point) setSelectedPoint(point);
    };
    const onGroupSelect = (event) => applyLinkedGroup(event?.detail);
    const onGroupClear = () => {
      setLinkedGroupId(null);
      setSelectedPoint(null);
    };
    if (window.lastGroupSelectEvent?.detail) {
      applyLinkedGroup(window.lastGroupSelectEvent.detail);
    }
    window.addEventListener(GROUP_SELECT_EVENT, onGroupSelect);
    window.addEventListener(GROUP_CLEAR_EVENT, onGroupClear);
    return () => {
      window.removeEventListener(GROUP_SELECT_EVENT, onGroupSelect);
      window.removeEventListener(GROUP_CLEAR_EVENT, onGroupClear);
    };
  }, []);

  // Points may load after the group event — re-resolve highlight when the cloud updates.
  useEffect(() => {
    if (!linkedGroupId) return;
    const point = findAccuracyPointForGroup(points, linkedGroupId, modelIds);
    if (!point) return;
    setSelectedPoint((prev) => {
      if (
        prev
        && String(prev.groupId) === String(point.groupId)
        && prev.modelId === point.modelId
        && prev.gapAbs != null
      ) {
        return prev;
      }
      return point;
    });
  }, [linkedGroupId, modelIds, points]);

  // If the linked group is not in the loaded sailed window, fetch just that series
  // so its scatter point can be highlighted. Does not change ship/date filters.
  useEffect(() => {
    if (!linkedGroupId || isPaused) return undefined;
    if (seriesIdsRef.current.has(String(linkedGroupId))) return undefined;
    let cancelled = false;
    fetchGraphql({
      query: DAYS_QUERY,
      variables: { groupId: linkedGroupId },
      component: panelComponentId || COMPONENT,
      purpose: 'Highlight linked MR accuracy group',
      tableName: 'sw_etl_group_header',
    }).then((data) => {
      const series = data?.sourceMrPathDays;
      if (cancelled || !series?.groupId) return;
      setSeriesList((prev) => {
        if ((prev || []).some((row) => String(row.groupId) === String(series.groupId))) return prev;
        return [...(prev || []), {
          ...series,
          meta: {},
          shipCode: series.shipCode || null,
          groupType: series.groupType || null,
        }];
      });
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [fetchGraphql, isPaused, linkedGroupId, panelComponentId, seriesList]);

  const summary = useMemo(() => summarizeAccuracyOverTime(points), [points]);
  const sr00Outliers = useMemo(() => listSr00Outliers(points), [points]);

  const availableGroupTypes = useMemo(() => {
    const set = new Set();
    rawPoints.forEach((p) => set.add(p.groupType || 'unknown'));
    return [...set].sort();
  }, [rawPoints]);

  const buildAccuracySelectionPayload = useCallback((point, { selection = null } = {}) => {
    if (!point?.groupId) return null;
    const meta = forwardGroups.find((g) => String(g.groupId) === String(point.groupId));
    const shipCode = selection?.ship_code || point.shipCode || meta?.shipCode || null;
    const sailDateFrom = selection?.sail_date_from || meta?.sailDateFrom || point.sailDate || null;
    const sailDateTo = selection?.sail_date_to || meta?.sailDateTo || null;
    const voyageCode = selection?.sail_code || null;
    const referenceCode = selection?.reference_sail_code || voyageCode || null;
    const segmentCodes = (
      voyageCode && referenceCode && voyageCode !== referenceCode
        ? [voyageCode]
        : []
    );
    return {
      group_id: point.groupId,
      ship_code: shipCode,
      // Booking / voyage sail (may be a segment). Keep for GE / reservations.
      sail_code: voyageCode,
      // Master MSE should open.
      reference_sail_code: referenceCode,
      segment_sail_codes: segmentCodes,
      sail_date_from: sailDateFrom,
      sail_date_to: sailDateTo,
      row_data: {
        group_id: point.groupId,
        group_key: String(point.groupId),
        ship_code: shipCode,
        sail_code: voyageCode,
        reference_sail_code: referenceCode,
        segment_sail_codes: segmentCodes,
        sail_date_from: sailDateFrom,
        sail_date_to: sailDateTo,
        requested: point.requested ?? null,
        requested_pax: point.requested ?? null,
        namedGuests: point.outcomeNamed ?? null,
        reserved_pax: point.outcomeNamed ?? null,
        source_mr: point.sourceMr ?? null,
        status: meta?.status || meta?.currentStatus || null,
        link_note: point.modelId
          ? `Linked from MR Model Accuracy (${point.modelId}).`
          : 'Linked from MR Model Accuracy.',
      },
    };
  }, [forwardGroups]);

  // Click: publish group.select with link_panels:false (bus/StatusBar see it;
  // other panels do not follow). Clear also clears the bus so linked highlight
  // does not resurrect on the next points refresh.
  const onSelectPoint = useCallback((point) => {
    setSelectedPoint(point || null);
    if (!point) {
      emitGroupClear({
        reason: 'mr-model-accuracy-clear',
        selection_origin: 'mr-model-accuracy',
      });
      return;
    }
    const payload = buildAccuracySelectionPayload(point);
    if (!payload) return;
    emitGroupSelect({
      ...payload,
      selection_origin: 'mr-model-accuracy',
      link_panels: false,
    });
  }, [buildAccuracySelectionPayload]);

  // Link: resolve sail_code → sail.select (so Groups Explorer loads the sailing)
  // then group.select with link_panels:true (GE highlights / shows details).
  // Optional `pointOverride` for double-click (selectedPoint state may not have flushed yet).
  const onLinkSelectedGroup = useCallback(async (pointOverride = null) => {
    const point = pointOverride?.groupId ? pointOverride : selectedPoint;
    if (!point?.groupId) return;
    if (pointOverride?.groupId) {
      setSelectedPoint(point);
    }
    const meta = forwardGroups.find((g) => String(g.groupId) === String(point.groupId));
    const shipCode = point.shipCode || meta?.shipCode || null;
    const dateFrom = meta?.sailDateFrom || point.sailDate || null;
    const dateTo = meta?.sailDateTo || null;
    let selection = null;
    try {
      selection = await resolveMasterSailSelection({
        fetchGraphql,
        shipCode,
        dateFrom,
        dateTo,
        component: COMPONENT,
      });
    } catch (error) {
      console.warn('[MrModelAccuracy] sail resolve for Link failed', error);
    }
    const payload = buildAccuracySelectionPayload(point, { selection });
    if (!payload) return;
    // Always emit sail.select when we have a resolved voyage or ship+date so
    // ship-level panels (MSE) can open the master and GE can load the booking sail.
    if (payload.sail_code || (payload.ship_code && payload.sail_date_from)) {
      emitSailSelect({
        sail_code: payload.sail_code,
        reference_sail_code: payload.reference_sail_code,
        segment_sail_codes: payload.segment_sail_codes,
        ship_code: payload.ship_code,
        ship_name: selection?.ship_name || null,
        sail_date_from: payload.sail_date_from,
        sail_date_to: payload.sail_date_to,
        group_id: payload.group_id,
        selection_origin: 'mr-model-accuracy-link',
        row_data: {
          ...payload.row_data,
        },
      });
    }
    emitGroupSelect({
      ...payload,
      selection_origin: 'mr-model-accuracy-link',
      link_panels: true,
    });
  }, [buildAccuracySelectionPayload, fetchGraphql, forwardGroups, selectedPoint]);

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
      loadingMessage="Loading MR model accuracy…"
      error={error}
      errorTitle="MR Model Accuracy is not available"
      empty={!loading && !error && emptyState.empty}
      emptyTitle={emptyState.title}
      emptyMessage={emptyState.message}
      onRetry={loadPath}
    >
      <MrModelAccuracyPresenter
        path={path}
        points={points}
        summary={summary}
        sr00Outliers={sr00Outliers}
        seriesLoading={seriesLoading || scoreBusy}
        observationDtd={observationDtd}
        onObservationDtd={setObservationDtd}
        sizeBands={sizeBands}
        onSizeBands={setSizeBands}
        sizeBandOptions={SIZE_BANDS}
        groupTypes={groupTypes}
        onGroupTypes={setGroupTypes}
        groupTypeOptions={availableGroupTypes}
        modelIds={modelIds}
        onModelIds={setModelIds}
        useSigned={useSigned}
        onUseSigned={setUseSigned}
        highlightOutliers={highlightOutliers}
        onHighlightOutliers={setHighlightOutliers}
        excludeOutliers={excludeOutliers}
        onExcludeOutliers={setExcludeOutliersLocal}
        selectedPoint={selectedPoint}
        onSelectPoint={onSelectPoint}
        onLinkSelectedGroup={onLinkSelectedGroup}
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
        panelComponentId={panelComponentId || 'mr-model-accuracy'}
      />
    </PanelDataState>
  );
};

export default MrModelAccuracyContainer;
