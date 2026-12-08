/**
 * MR Retrospect — for a sailing window or one group, step days before departure
 * and compare what Talia MR would have suggested with the named outcome.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTableDataWithContext } from '../../../hooks/data/useTableDataWithContext';
import { useGlobalDateWindow } from '../../../hooks/useGlobalDateWindow';
import { useGlobalDepartureMonth } from '../../../hooks/useGlobalDepartureMonth';
import { isShipFilterActive, useGlobalShipFilter } from '../../../hooks/useGlobalShipFilter';
import usePanelTrackedFetch from '../../../hooks/usePanelTrackedFetch';
import useReportPanelLoading from '../../../hooks/useReportPanelLoading';
import { formatCriteriaDateSummary, resolveEffectiveCriteriaDateWindow } from '../../../lib/globalCriteriaDateWindow';
import {
  emitGroupSelect,
  extractGroupIdFromEvent,
  extractSailCodeFromEvent,
  extractShipCodeFromEvent,
  GROUP_CLEAR_EVENT,
  GROUP_SELECT_EVENT,
  SAIL_CLEAR_EVENT,
  SAIL_SELECT_EVENT,
  shouldFollowGroupSelect,
} from '../../../lib/eventBus';
import { useReportShellOptions } from '../../../hooks/useReportShellOptions';
import {
  aggregateDtdSeries,
  buildCompareRetrospect,
  buildDtdSeries,
  buildRetrospectAnnotations,
} from '../../../lib/mrRetrospect';
import { rescorePathDays } from '../../../lib/mrPathRescore.js';
import {
  ACCURACY_LENS,
  aggregateAccuracyBySegment,
  buildAccuracyLeaderboard,
  buildGroupModelAccuracyRows,
  deriveAccuracySegmentAttrs,
  modelNeedsPeerPrior,
} from '../../../lib/mrModels/index.js';
import {
  enrichSailSeriesForMr02,
  enrichSeriesWithMr02Peers,
} from '../../../services/data/mr02PeerPriorService.js';
import { resolveSourceMrPathEmptyState } from '../../../lib/sourceMrPathEmpty';
import PanelDataState from '../../shared/PanelDataState';
import MrRetrospectPresenter from './MrRetrospectPresenter';

const COMPONENT = 'MrRetrospect';
const SAIL_SERIES_LIMIT = 40;

const isActiveForwardGroup = (row) => row && !row.cancelled;

const PATH_QUERY = `
  query MrRetrospectPath($shipCode: String, $dateFrom: String, $dateTo: String) {
    sourceMrPath(shipCode: $shipCode, dateFrom: $dateFrom, dateTo: $dateTo) {
      feedThrough
      namesFromHistory
      assumptions
      sailedGroupCount
      unfilteredSailedCount
      ships
      sailDateMin
      sailDateMax
      sourceExpectedGuests
      taliaExpectedGuests
      namedGuests
      groups {
        groupId
        shipCode
        sailDateFrom
        sailDateTo
        status
        currentStatus
        changeDays
        holdDate
        requestedGuests
        namedGuests
        sourceMr
        taliaMr
        sourceExpectedGuests
        taliaExpectedGuests
        manual
        highlighted
        cancelled
      }
      highlights {
        groupId
        shipCode
        sailDateFrom
      }
    }
  }
`;

const DAYS_QUERY = `
  query MrRetrospectDays($groupId: ID!) {
    sourceMrPathDays(groupId: $groupId) {
      groupId
      namesFromHistory
      sailDateFrom
      namedGuests
      assumptions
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

const sailDatesFromDetail = (detail, masterSailRows) => {
  const row = detail?.row_data && typeof detail.row_data === 'object' ? detail.row_data : {};
  const directFrom = dateKey(detail?.sail_date_from || row.sail_date_from || row.sail_from_date);
  const directTo = dateKey(detail?.sail_date_to || row.sail_date_to || row.sail_to_date);
  if (directFrom) return { from: directFrom, to: directTo || directFrom };
  const code = String(extractSailCodeFromEvent(detail) || '').trim();
  if (!code) return null;
  const match = (masterSailRows || []).find((item) => item.sail_code === code);
  if (!match) return null;
  const from = dateKey(match.sail_date_from);
  if (!from) return null;
  return { from, to: dateKey(match.sail_date_to) || from };
};

const MrRetrospectContainer = ({ panelInstanceId, panelComponentId }) => {
  const [path, setPath] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [shipChoice, setShipChoice] = useState('global');
  const [datesFollowGlobal, setDatesFollowGlobal] = useState(false);
  const [localFrom, setLocalFrom] = useState('');
  const [localTo, setLocalTo] = useState('');
  const [selectedGroupId, setSelectedGroupId] = useState(null);
  const [scopeMode, setScopeMode] = useState('group');
  const [selectedDtd, setSelectedDtd] = useState(30);
  const [groupSeries, setGroupSeries] = useState(null);
  const [sailSeriesList, setSailSeriesList] = useState([]);
  const [seriesLoading, setSeriesLoading] = useState(false);
  const [accuracyLens, setAccuracyLens] = useState(ACCURACY_LENS.FAR_120);
  const [segmentKey, setSegmentKey] = useState('sizeBand');
  const { isPaused, shouldSkipRefresh, fetchGraphql, onResumeFetch } = usePanelTrackedFetch(
    panelInstanceId,
    panelComponentId
  );
  const loadPathRef = useRef(null);
  const {
    useSourceNudge,
    mrModelId,
    mr01Params,
    compareModelIds,
  } = useReportShellOptions(panelComponentId, panelInstanceId);

  const scoreOptions = useMemo(() => ({
    modelId: mrModelId,
    mr01Params,
    useSourceNudge,
  }), [mrModelId, mr01Params, useSourceNudge]);

  const overlayModelIds = useMemo(() => {
    const ids = [...(compareModelIds || [])];
    if (mrModelId && !ids.includes(mrModelId)) ids.unshift(mrModelId);
    return ids.length ? ids : [mrModelId || 'MR01'];
  }, [compareModelIds, mrModelId]);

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
  const queryFrom = effectiveFrom || null;
  const queryTo = effectiveTo || null;

  const { data: masterSailRows } = useTableDataWithContext({
    tableName: 'master_sail',
    panelInstanceId,
    panelComponentId,
    fetchWithoutContext: true,
    limit: 20000,
    columns: ['sail_code', 'ship_code', 'sail_date_from', 'sail_date_to'],
  });

  const groups = path?.groups || [];
  const forwardGroups = useMemo(
    () => groups.filter(isActiveForwardGroup),
    [groups]
  );

  const loadPath = useCallback(async () => {
    if (shouldSkipRefresh()) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await fetchGraphql({
        query: PATH_QUERY,
        variables: { shipCode: queryShip, dateFrom: queryFrom, dateTo: queryTo },
        component: panelComponentId || COMPONENT,
        purpose: 'Load MR retrospect path',
        tableName: 'sw_etl_group',
      });
      setPath(data?.sourceMrPath || null);
    } catch (err) {
      if (err?.code === 'PANEL_PAUSED') return;
      setError(err?.message || 'Failed to load MR retrospect');
      setPath(null);
    } finally {
      setLoading(false);
    }
  }, [fetchGraphql, panelComponentId, queryFrom, queryShip, queryTo, shouldSkipRefresh]);

  loadPathRef.current = loadPath;

  useEffect(() => {
    onResumeFetch(() => { loadPathRef.current?.(); });
    return () => onResumeFetch(null);
  }, [onResumeFetch]);

  useEffect(() => {
    loadPath();
  }, [loadPath]);

  // Path lists sailed groups only. An open-sailing group.select still loads days by id —
  // never wipe that focus just because the sailed filter list is empty.
  useEffect(() => {
    if (!groups.length) return;
    setSelectedGroupId((current) => {
      if (current && groups.some((row) => row.groupId === current)) return current;
      const fromBus = extractGroupIdFromEvent(window.lastGroupSelectEvent?.detail);
      if (fromBus) return fromBus;
      if (current) return current;
      return groups[0].groupId;
    });
  }, [groups]);

  useEffect(() => {
    if (scopeMode !== 'group' || !selectedGroupId) {
      setGroupSeries(null);
      return undefined;
    }
    if (isPaused) {
      shouldSkipRefresh();
      return undefined;
    }
    let cancelled = false;
    setSeriesLoading(true);
    fetchGraphql({
      query: DAYS_QUERY,
      variables: { groupId: selectedGroupId },
      component: panelComponentId || COMPONENT,
      purpose: 'Load MR retrospect group days',
      tableName: 'sw_etl_group_header',
    }).then((data) => {
      if (!cancelled) setGroupSeries(data?.sourceMrPathDays || null);
    }).catch((err) => {
      if (!cancelled && err?.code !== 'PANEL_PAUSED') setGroupSeries(null);
    }).finally(() => {
      if (!cancelled) setSeriesLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [fetchGraphql, isPaused, panelComponentId, scopeMode, selectedGroupId, shouldSkipRefresh]);

  useEffect(() => {
    if (scopeMode !== 'sail') {
      setSailSeriesList([]);
      return undefined;
    }
    if (isPaused) {
      shouldSkipRefresh();
      return undefined;
    }
    const ids = forwardGroups.slice(0, SAIL_SERIES_LIMIT).map((row) => row.groupId).filter(Boolean);
    if (!ids.length) {
      setSailSeriesList([]);
      return undefined;
    }
    let cancelled = false;
    setSeriesLoading(true);
    Promise.all(ids.map((groupId) => fetchGraphql({
      query: DAYS_QUERY,
      variables: { groupId },
      component: panelComponentId || COMPONENT,
      purpose: 'Load MR retrospect sail group days',
      tableName: 'sw_etl_group_header',
    }).then((data) => data?.sourceMrPathDays || null).catch(() => null)))
      .then((rows) => {
        if (!cancelled) setSailSeriesList(rows.filter(Boolean));
      })
      .finally(() => {
        if (!cancelled) setSeriesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchGraphql, forwardGroups, isPaused, panelComponentId, scopeMode, shouldSkipRefresh]);

  useEffect(() => {
    const onSailSelect = (event) => {
      const detail = event?.detail;
      const ship = extractShipCodeFromEvent(detail);
      const dates = sailDatesFromDetail(detail, masterSailRows);
      if (ship) setShipChoice(String(ship).trim().toUpperCase());
      if (dates?.from) {
        setDatesFollowGlobal(false);
        setLocalFrom(dates.from);
        setLocalTo(dates.to || dates.from);
        if (!extractGroupIdFromEvent(detail) && !window.lastGroupSelectEvent) {
          setScopeMode('sail');
        }
      }
    };
    const onSailClear = () => {
      setShipChoice('global');
      setDatesFollowGlobal(false);
      setLocalFrom('');
      setLocalTo('');
    };
    const onGroupSelect = (event) => {
      if (!shouldFollowGroupSelect(event?.detail)) return;
      const groupId = extractGroupIdFromEvent(event?.detail);
      if (!groupId) return;
      setScopeMode('group');
      setSelectedGroupId(groupId);
      const ship = extractShipCodeFromEvent(event?.detail);
      const dates = sailDatesFromDetail(event?.detail, masterSailRows);
      if (ship) setShipChoice(String(ship).trim().toUpperCase());
      if (dates?.from) {
        setDatesFollowGlobal(false);
        setLocalFrom(dates.from);
        setLocalTo(dates.to || dates.from);
      }
    };
    const onGroupClear = () => {
      setSelectedGroupId(null);
      setScopeMode('sail');
    };
    if (window.lastSailSelectEvent?.detail) onSailSelect({ detail: window.lastSailSelectEvent.detail });
    if (window.lastGroupSelectEvent?.detail) onGroupSelect({ detail: window.lastGroupSelectEvent.detail });
    window.addEventListener(SAIL_SELECT_EVENT, onSailSelect);
    window.addEventListener(SAIL_CLEAR_EVENT, onSailClear);
    window.addEventListener(GROUP_SELECT_EVENT, onGroupSelect);
    window.addEventListener(GROUP_CLEAR_EVENT, onGroupClear);
    return () => {
      window.removeEventListener(SAIL_SELECT_EVENT, onSailSelect);
      window.removeEventListener(SAIL_CLEAR_EVENT, onSailClear);
      window.removeEventListener(GROUP_SELECT_EVENT, onGroupSelect);
      window.removeEventListener(GROUP_CLEAR_EVENT, onGroupClear);
    };
  }, [masterSailRows]);

  const scoredByModel = useMemo(() => {
    const map = {};
    const needsPeers = overlayModelIds.some((id) => modelNeedsPeerPrior(id));
    const sailEnriched = needsPeers && scopeMode === 'sail'
      ? enrichSailSeriesForMr02(sailSeriesList)
      : sailSeriesList;
    const groupEnriched = needsPeers && scopeMode === 'group' && groupSeries
      ? enrichSeriesWithMr02Peers(groupSeries, sailSeriesList.length ? sailSeriesList : [groupSeries])
      : groupSeries;
    overlayModelIds.forEach((modelId) => {
      const opts = { ...scoreOptions, modelId };
      if (scopeMode === 'sail') {
        const sourceList = modelNeedsPeerPrior(modelId) ? sailEnriched : sailSeriesList;
        map[modelId] = (sourceList || [])
          .map((series) => rescorePathDays(series, opts))
          .filter(Boolean);
      } else {
        const source = modelNeedsPeerPrior(modelId) ? groupEnriched : groupSeries;
        map[modelId] = source ? rescorePathDays(source, opts) : null;
      }
    });
    return map;
  }, [groupSeries, overlayModelIds, sailSeriesList, scopeMode, scoreOptions]);

  const retrospectByModel = useMemo(() => {
    const map = {};
    overlayModelIds.forEach((modelId) => {
      const scored = scoredByModel[modelId];
      if (scopeMode === 'sail') {
        map[modelId] = aggregateDtdSeries(scored || []);
      } else {
        map[modelId] = scored ? buildDtdSeries(scored) : null;
      }
    });
    return map;
  }, [overlayModelIds, scopeMode, scoredByModel]);

  const retrospect = useMemo(
    () => buildCompareRetrospect(retrospectByModel, overlayModelIds),
    [overlayModelIds, retrospectByModel]
  );

  const leaderboard = useMemo(() => {
    const series = overlayModelIds.map((modelId) => {
      const steps = retrospectByModel[modelId]?.steps || [];
      return {
        modelId,
        points: steps.map((step) => ({
          dtd: step.dtd,
          expected: step.taliaExpectedGuests,
          outcomeNamed: step.outcomeNamed,
        })),
      };
    });
    return buildAccuracyLeaderboard(series, undefined, { lens: accuracyLens });
  }, [accuracyLens, overlayModelIds, retrospectByModel]);

  const portfolioSegments = useMemo(() => {
    if (scopeMode !== 'sail' || !sailSeriesList.length) return [];
    const groupsForAccuracy = sailSeriesList.map((series, index) => {
      const meta = forwardGroups.find((g) => String(g.groupId) === String(series.groupId)) || {};
      const dayRequested = (series.days || [])
        .map((day) => Number(day.requestedGuests))
        .filter((n) => Number.isFinite(n))
        .reduce((max, n) => Math.max(max, n), 0);
      const models = {};
      overlayModelIds.forEach((modelId) => {
        const scoredList = scoredByModel[modelId];
        const scored = Array.isArray(scoredList) ? scoredList[index] : null;
        if (!scored) return;
        const built = buildDtdSeries(scored);
        models[modelId] = (built?.steps || []).map((step) => ({
          dtd: step.dtd,
          expected: step.taliaExpectedGuests,
          outcomeNamed: step.outcomeNamed,
        }));
      });
      return {
        groupId: series.groupId,
        segmentAttrs: deriveAccuracySegmentAttrs({
          requestedGuests: dayRequested || meta.requestedGuests,
          sailDateFrom: series.sailDateFrom || meta.sailDateFrom,
          shipCode: meta.shipCode,
          status: meta.currentStatus || meta.status,
          product: meta.product,
          market: meta.market,
          groupType: meta.groupType,
        }),
        models,
      };
    });
    const rows = buildGroupModelAccuracyRows(groupsForAccuracy);
    return aggregateAccuracyBySegment(rows, { segmentKey, lens: accuracyLens });
  }, [
    accuracyLens,
    forwardGroups,
    overlayModelIds,
    scopeMode,
    scoredByModel,
    sailSeriesList,
    segmentKey,
  ]);

  const annotations = useMemo(() => {
    if (scopeMode !== 'group') return [];
    const primary = scoredByModel[overlayModelIds[0]];
    if (!primary) return [];
    return buildRetrospectAnnotations(primary);
  }, [overlayModelIds, scopeMode, scoredByModel]);

  useReportPanelLoading(panelInstanceId, panelComponentId, loading || seriesLoading);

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
      loadingMessage="Loading MR retrospect…"
      error={error}
      errorTitle="MR Retrospect is not available"
      empty={!loading && !error && emptyState.empty}
      emptyTitle={emptyState.title}
      emptyMessage={emptyState.message}
      onRetry={loadPath}
    >
      <MrRetrospectPresenter
        path={path}
        retrospect={retrospect}
        leaderboard={leaderboard}
        portfolioSegments={portfolioSegments}
        accuracyLens={accuracyLens}
        onAccuracyLens={setAccuracyLens}
        segmentKey={segmentKey}
        onSegmentKey={setSegmentKey}
        compareModelIds={overlayModelIds}
        activeModelId={mrModelId}
        annotations={annotations}
        groups={groups}
        selectedGroupId={selectedGroupId}
        seriesLoading={seriesLoading}
        onSelectGroup={(groupId) => {
          const id = groupId == null ? null : String(groupId).trim();
          setSelectedGroupId(id);
          if (!id) return;
          const row = groups.find((group) => group.groupId === id);
          emitGroupSelect({
            group_id: id,
            ship_code: row?.shipCode || null,
            selection_origin: 'mr-retrospect',
            row_data: {
              group_id: id,
              ship_code: row?.shipCode || null,
              sail_date_from: row?.sailDateFrom || null,
            },
          });
        }}
        scopeMode={scopeMode}
        onScopeMode={setScopeMode}
        selectedDtd={selectedDtd}
        onSelectedDtd={setSelectedDtd}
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
        criteriaSummary={formatCriteriaDateSummary({
          dateFrom: globalWindow.from,
          dateTo: globalWindow.to,
          departureMonth: globalMonth,
          source: globalWindow.source,
        })}
        panelInstanceId={panelInstanceId}
        panelComponentId={panelComponentId || 'mr-retrospect'}
      />
    </PanelDataState>
  );
};

export default MrRetrospectContainer;
