/**
 * MR02 Peer Match — run the D006 peer ladder for a selected group and show
 * client bands, matched peers, fallback reasons, and the MR02 rate.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTableDataWithContext } from '../../../hooks/data/useTableDataWithContext';
import { useGlobalDateWindow } from '../../../hooks/useGlobalDateWindow';
import { isShipFilterActive, useGlobalShipFilter } from '../../../hooks/useGlobalShipFilter';
import usePanelTrackedFetch from '../../../hooks/usePanelTrackedFetch';
import useReportPanelLoading from '../../../hooks/useReportPanelLoading';
import {
  emitGroupSelect,
  extractGroupIdFromEvent,
  extractShipCodeFromEvent,
  GROUP_CLEAR_EVENT,
  GROUP_SELECT_EVENT,
  SAIL_CLEAR_EVENT,
  SAIL_SELECT_EVENT,
  shouldFollowGroupSelect,
} from '../../../lib/eventBus';
import {
  PEER_CANDIDATE_CAP,
  DTD_PRESETS,
  rankPeerCandidates,
  resolvePeerMatchViewModel,
  resolveObservationContext,
  targetFromGroupRow,
  targetFromPathGroup,
  trailingHistoryWindow,
  buildPeerObservationsAtDtd,
} from '../../../lib/mr02PeerMatchLogic.js';
import { asOfAtDtd } from '../../../lib/mrRetrospect.js';
import { indexAgenciesById, buildGroupsExplorerRows } from '../GroupsExplorer/groupsExplorerTransform';
import {
  mapSailCodesToReservationFilters,
  resolveReferenceSailCodeFromDetail,
  resolveSailCodesFromDetail,
} from '../Agency/agencyDirectoryContext';
import Mr02PeerMatchPresenter from './Mr02PeerMatchPresenter';

const COMPONENT = 'Mr02PeerMatch';

const RESERVATION_COLUMNS = [
  'res_id',
  'sail_code',
  'ship',
  'sail_from_date',
  'agency_id',
  'group_id',
  'guest_count',
  'pax_type',
  'res_status',
  'source_origin',
  'res_probability',
  'group_probability',
  'gross_ticket_revenue_eur',
  'net_ticket_revenue_eur',
  'gross_ticket_revenue',
  'net_ticket_revenue',
];

const PATH_QUERY = `
  query Mr02PeerPath($shipCode: String, $dateFrom: String, $dateTo: String) {
    sourceMrPath(shipCode: $shipCode, dateFrom: $dateFrom, dateTo: $dateTo) {
      sailedGroupCount
      groups {
        groupId
        shipCode
        sailDateFrom
        sailDateTo
        status
        currentStatus
        requestedGuests
        namedGuests
        finalNamedGuests
        sourceMr
        taliaMr
        cancelled
      }
    }
  }
`;

const DAYS_QUERY = `
  query Mr02PeerDays($groupId: ID!) {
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
        cancelled
      }
    }
  }
`;

const Mr02PeerMatchContainer = ({ panelInstanceId, panelComponentId }) => {
  const [pickedGroupId, setPickedGroupId] = useState(null);
  const [shipChoice, setShipChoice] = useState(null);
  /** Observation DTD override (required for historic; optional what-if for forward). */
  const [selectedDtd, setSelectedDtd] = useState(90);
  const [pathGroups, setPathGroups] = useState([]);
  const [pathLoading, setPathLoading] = useState(false);
  const [pathError, setPathError] = useState(null);
  const [peerSeries, setPeerSeries] = useState([]);
  const [targetSeries, setTargetSeries] = useState(null);
  const [peersLoading, setPeersLoading] = useState(false);
  const [candidateMeta, setCandidateMeta] = useState({
    totalCandidates: 0,
    cappedTo: 0,
  });
  const loadPathRef = useRef(null);
  /** Survive reservation refetch blanks — open groups are not in the sailed path universe. */
  const lastLiveByIdRef = useRef(new Map());
  const peerLoadGenRef = useRef(0);
  const lastSailHintRef = useRef('');
  const pathQueryKeyRef = useRef('');
  const pathLoadGenRef = useRef(0);

  const { isPaused, shouldSkipRefresh, fetchGraphql, onResumeFetch } = usePanelTrackedFetch(
    panelInstanceId,
    panelComponentId
  );
  const globalDates = useGlobalDateWindow();
  const globalShip = useGlobalShipFilter();

  const {
    data: agencies,
  } = useTableDataWithContext({
    tableName: 'agency',
    panelInstanceId,
    panelComponentId,
    fetchWithoutContext: true,
    limit: 50000,
    columns: ['agency_id', 'agency_name', 'agency_type', 'market'],
  });
  const agenciesById = useMemo(() => indexAgenciesById(agencies || []), [agencies]);

  const {
    data: reservationRows,
    loading: reservationLoading,
    error: reservationError,
    refetch: refetchReservation,
    context: sailContext,
  } = useTableDataWithContext({
    tableName: 'reservation',
    eventName: SAIL_SELECT_EVENT,
    panelInstanceId,
    panelComponentId,
    contextMapper: (detail) => mapSailCodesToReservationFilters(resolveSailCodesFromDetail(detail)),
    fetchWithoutContext: false,
    limit: 50000,
    columns: RESERVATION_COLUMNS,
  });

  const selectedSailCode = String(
    resolveReferenceSailCodeFromDetail(sailContext)
    || resolveSailCodesFromDetail(sailContext)[0]
    || ''
  ).trim();

  const liveRows = useMemo(
    () => (selectedSailCode
      ? buildGroupsExplorerRows(reservationRows || [], {
        modelId: 'MR02',
        agenciesById,
      })
      : []),
    [reservationRows, selectedSailCode, agenciesById]
  );

  // Enrich live rows with agency market
  const liveRowsWithMarket = useMemo(
    () => liveRows.map((row) => {
      const agency = row.agency_id ? agenciesById.get(String(row.agency_id)) : null;
      return {
        ...row,
        market: row.market || agency?.market || null,
        agency_name: row.agency_name || agency?.agency_name || agency?.name || '',
      };
    }),
    [liveRows, agenciesById]
  );

  // Cache live rows so a mid-refresh empty reservation payload cannot wipe the target
  useEffect(() => {
    if (!liveRowsWithMarket.length) return;
    const next = lastLiveByIdRef.current;
    liveRowsWithMarket.forEach((row) => {
      const id = String(row.group_id || '').trim();
      if (id) next.set(id, row);
    });
  }, [liveRowsWithMarket]);

  useEffect(() => {
    const onGroupSelect = (event) => {
      if (!shouldFollowGroupSelect(event?.detail)) return;
      const id = extractGroupIdFromEvent(event?.detail);
      if (id) setPickedGroupId(id);
      const ship = extractShipCodeFromEvent(event?.detail);
      if (ship) setShipChoice(String(ship).trim().toUpperCase());
    };
    const onGroupClear = () => setPickedGroupId(null);
    const onSailSelect = (event) => {
      const ship = extractShipCodeFromEvent(event?.detail);
      if (ship) setShipChoice(String(ship).trim().toUpperCase());
    };
    const onSailClear = () => {
      setShipChoice(null);
      setPickedGroupId(null);
    };
    if (typeof window !== 'undefined') {
      if (window.lastGroupSelectEvent?.detail) onGroupSelect({ detail: window.lastGroupSelectEvent.detail });
      if (window.lastSailSelectEvent?.detail) onSailSelect({ detail: window.lastSailSelectEvent.detail });
    }
    window.addEventListener(GROUP_SELECT_EVENT, onGroupSelect);
    window.addEventListener(GROUP_CLEAR_EVENT, onGroupClear);
    window.addEventListener(SAIL_SELECT_EVENT, onSailSelect);
    window.addEventListener(SAIL_CLEAR_EVENT, onSailClear);
    return () => {
      window.removeEventListener(GROUP_SELECT_EVENT, onGroupSelect);
      window.removeEventListener(GROUP_CLEAR_EVENT, onGroupClear);
      window.removeEventListener(SAIL_SELECT_EVENT, onSailSelect);
      window.removeEventListener(SAIL_CLEAR_EVENT, onSailClear);
    };
  }, []);

  // Default pick first live group when sailing loads (keep pick across refetch blanks)
  useEffect(() => {
    if (!liveRowsWithMarket.length) return;
    setPickedGroupId((current) => {
      if (current && (
        liveRowsWithMarket.some((r) => String(r.group_id) === String(current))
        || lastLiveByIdRef.current.has(String(current))
      )) {
        return current;
      }
      return String(liveRowsWithMarket[0].group_id);
    });
  }, [liveRowsWithMarket]);

  const sailDateHint = useMemo(() => {
    const pick = String(pickedGroupId || '');
    const live = liveRowsWithMarket.find((r) => String(r.group_id) === pick)
      || lastLiveByIdRef.current.get(pick);
    if (live?.sail_date_from) return String(live.sail_date_from).slice(0, 10);
    const path = pathGroups.find((g) => String(g.groupId) === pick);
    if (path?.sailDateFrom) return String(path.sailDateFrom).slice(0, 10);
    // Never fall back to another group's sailing — that flips the peer-universe
    // window (as-of / trailing history) and reloads path+peers in a loop.
    return lastSailHintRef.current || '';
  }, [liveRowsWithMarket, pathGroups, pickedGroupId]);

  useEffect(() => {
    if (sailDateHint) lastSailHintRef.current = sailDateHint;
  }, [sailDateHint]);

  const pinSailHint = useCallback((value) => {
    const key = String(value || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return;
    lastSailHintRef.current = key;
  }, []);

  const observation = useMemo(
    () => resolveObservationContext(sailDateHint, { dtdOverride: selectedDtd }),
    [sailDateHint, selectedDtd]
  );

  // Peer universe ends at observation as-of (not "today" for historic sailings).
  const historyWindow = useMemo(
    () => trailingHistoryWindow(36, observation.asOfDate),
    [observation.asOfDate]
  );
  const queryShip = shipChoice || (isShipFilterActive(globalShip) ? globalShip : null);
  const queryFrom = historyWindow.dateFrom || globalDates.dateFrom || null;
  const queryTo = historyWindow.dateTo || globalDates.dateTo || null;

  const fetchGraphqlRef = useRef(fetchGraphql);
  const shouldSkipRefreshRef = useRef(shouldSkipRefresh);
  fetchGraphqlRef.current = fetchGraphql;
  shouldSkipRefreshRef.current = shouldSkipRefresh;

  const loadPath = useCallback(async () => {
    if (shouldSkipRefreshRef.current?.()) {
      setPathLoading(false);
      return;
    }
    const queryKey = `${queryShip || ''}|${queryFrom || ''}|${queryTo || ''}`;
    const gen = ++pathLoadGenRef.current;
    pathQueryKeyRef.current = queryKey;
    setPathLoading(true);
    setPathError(null);
    try {
      const data = await fetchGraphqlRef.current({
        query: PATH_QUERY,
        variables: {
          shipCode: queryShip || null,
          dateFrom: queryFrom,
          dateTo: queryTo,
        },
        component: panelComponentId || COMPONENT,
        purpose: 'Load MR02 peer universe',
        tableName: 'sw_etl_group',
      });
      if (gen !== pathLoadGenRef.current || pathQueryKeyRef.current !== queryKey) return;
      const groups = (data?.sourceMrPath?.groups || []).map((g) => ({
        ...g,
        cancelled: Boolean(g.cancelled),
      }));
      setPathGroups(groups);
    } catch (err) {
      if (err?.code === 'PANEL_PAUSED') return;
      if (gen !== pathLoadGenRef.current || pathQueryKeyRef.current !== queryKey) return;
      setPathError(err?.message || 'Failed to load historic peer universe');
      setPathGroups([]);
    } finally {
      if (gen === pathLoadGenRef.current) setPathLoading(false);
    }
  }, [panelComponentId, queryFrom, queryShip, queryTo]);

  loadPathRef.current = loadPath;

  useEffect(() => {
    onResumeFetch(() => { loadPathRef.current?.(); });
    return () => onResumeFetch(null);
  }, [onResumeFetch]);

  useEffect(() => {
    loadPath();
  }, [loadPath]);

  const selectedLive = useMemo(() => {
    if (!pickedGroupId) return null;
    const id = String(pickedGroupId);
    return liveRowsWithMarket.find((r) => String(r.group_id) === id)
      || lastLiveByIdRef.current.get(id)
      || null;
  }, [liveRowsWithMarket, pickedGroupId]);

  const selectedPath = useMemo(
    () => pathGroups.find((g) => String(g.groupId) === String(pickedGroupId)) || null,
    [pathGroups, pickedGroupId]
  );

  // Initialise DTD once per sail/mode — do not fight the user's preset on every render
  useEffect(() => {
    if (!sailDateHint) return;
    if (observation.mode === 'forward' && Number.isFinite(observation.daysToSail)) {
      setSelectedDtd((current) => {
        // Keep a user/preset pick when it is still before sail; else snap to days-to-sail
        if (Number.isFinite(current) && current >= 0 && current <= observation.daysToSail) {
          return current;
        }
        return observation.daysToSail;
      });
    } else if (observation.mode === 'historic') {
      setSelectedDtd((current) => (
        DTD_PRESETS.includes(current) ? current : 90
      ));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sailDateHint, observation.mode]);

  // Hold status/size at observation DTD from the target's own path (when available)
  const targetHoldAtDtd = useMemo(() => {
    if (!targetSeries || observation.dtd == null) return null;
    return asOfAtDtd(
      targetSeries.days,
      targetSeries.sailDateFrom || sailDateHint,
      observation.dtd
    );
  }, [targetSeries, observation.dtd, sailDateHint]);

  const target = useMemo(() => {
    if (!pickedGroupId) return null;
    const opts = {
      dtd: observation.dtd,
      asOfDate: observation.asOfDate,
      status: targetHoldAtDtd?.status || undefined,
      sailCode: selectedSailCode,
      shipCode: queryShip,
      today: observation.asOfDate,
    };
    let base = null;
    if (selectedLive) {
      base = targetFromGroupRow(selectedLive, {
        ...opts,
        market: selectedLive.market,
      });
    } else if (selectedPath) {
      base = targetFromPathGroup(selectedPath, opts);
    } else if (sailDateHint) {
      // Stub so forward open groups still resolve while live rows refetch
      base = targetFromGroupRow({
        group_id: pickedGroupId,
        sail_date_from: sailDateHint,
        sail_code: selectedSailCode,
        ship_code: queryShip,
        status_mix: 'OF',
        requested_pax: 0,
        reserved_pax: 0,
      }, opts);
    }
    if (!base) return null;
    if (targetHoldAtDtd) {
      const requested = targetHoldAtDtd.requestedGuests || base.requested;
      return {
        ...base,
        status: targetHoldAtDtd.status || base.status,
        requested,
        named: targetHoldAtDtd.namedAtHold ?? base.named,
        size: requested || base.size,
        sourceMr: targetHoldAtDtd.sourceMr ?? base.sourceMr,
      };
    }
    return base;
  }, [
    pickedGroupId,
    selectedLive,
    selectedPath,
    selectedSailCode,
    queryShip,
    sailDateHint,
    observation.dtd,
    observation.asOfDate,
    targetHoldAtDtd,
  ]);

  // Load peer path days when pick / DTD / universe changes — not on every live-row field flicker
  useEffect(() => {
    if (!pickedGroupId || observation.dtd == null) {
      setPeerSeries([]);
      setTargetSeries(null);
      setCandidateMeta({ totalCandidates: 0, cappedTo: 0 });
      return undefined;
    }
    if (isPaused) {
      shouldSkipRefresh();
      return undefined;
    }

    const pickId = String(pickedGroupId);
    const live = lastLiveByIdRef.current.get(pickId) || null;
    const path = pathGroups.find((g) => String(g.groupId) === pickId) || null;
    const draftTarget = {
      groupId: pickId,
      accountId: live?.agency_id || null,
      market: live?.market || null,
      status: String(live?.status_mix || path?.status || 'OF').split(/[:\s]/)[0],
      size: live?.requested_pax || path?.requestedGuests || 0,
      requested: live?.requested_pax || path?.requestedGuests || 0,
      dtd: observation.dtd,
    };
    const ranked = rankPeerCandidates(pathGroups, draftTarget, PEER_CANDIDATE_CAP);
    setCandidateMeta({
      totalCandidates: ranked.totalCandidates,
      cappedTo: ranked.cappedTo,
    });
    const peerIds = ranked.candidates.map((g) => g.groupId).filter(Boolean);
    const ids = [pickId, ...peerIds.filter((id) => String(id) !== pickId)];

    const gen = ++peerLoadGenRef.current;
    let cancelled = false;
    setPeersLoading(true);
    Promise.all(ids.map((groupId) => fetchGraphqlRef.current({
      query: DAYS_QUERY,
      variables: { groupId },
      component: panelComponentId || COMPONENT,
      purpose: 'Load MR02 peer path days',
      tableName: 'sw_etl_group_header',
    }).then((data) => {
      const series = data?.sourceMrPathDays || null;
      if (!series) return null;
      const pathMeta = pathGroups.find((g) => String(g.groupId) === String(groupId));
      return {
        ...series,
        agencyId: pathMeta?.agencyId || null,
        market: pathMeta?.market || null,
      };
    }).catch(() => null)))
      .then((rows) => {
        if (cancelled || gen !== peerLoadGenRef.current) return;
        const list = rows.filter(Boolean);
        const self = list.find((row) => String(row.groupId) === pickId) || null;
        setTargetSeries(self);
        setPeerSeries(list.filter((row) => String(row.groupId) !== pickId));
      })
      .finally(() => {
        if (!cancelled && gen === peerLoadGenRef.current) setPeersLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    isPaused,
    panelComponentId,
    pathGroups,
    pickedGroupId,
    observation.dtd,
  ]);

  const peerHolds = useMemo(() => {
    if (!target || target.dtd == null) return [];
    return buildPeerObservationsAtDtd(peerSeries, target.dtd, agenciesById);
  }, [peerSeries, target, agenciesById]);

  const viewModel = useMemo(
    () => resolvePeerMatchViewModel({
      target,
      peerHolds,
      candidateMeta,
    }),
    [target, peerHolds, candidateMeta]
  );

  const groupOptions = useMemo(() => {
    if (liveRowsWithMarket.length) {
      return liveRowsWithMarket.map((row) => ({
        id: String(row.group_id),
        label: `${row.group_id} · ${row.status_mix || '—'} · ${row.agency_name || row.agency_id || ''}`,
      }));
    }
    return pathGroups.slice(0, 200).map((g) => ({
      id: String(g.groupId),
      label: `${g.groupId} · ${g.status || g.currentStatus || '—'} · ${g.sailDateFrom || ''}`,
    }));
  }, [liveRowsWithMarket, pathGroups]);

  // Do not flash the whole panel on reservation refetch when we already have a cached target row
  const loading = Boolean(
    pathLoading
    || peersLoading
    || (selectedSailCode && reservationLoading && !selectedLive && !lastLiveByIdRef.current.size)
  );

  useReportPanelLoading(panelInstanceId, panelComponentId, loading);

  const handlePick = (groupId) => {
    const id = groupId == null ? null : String(groupId).trim();
    setPickedGroupId(id);
    if (!id) return;
    const live = liveRowsWithMarket.find((r) => String(r.group_id) === id)
      || lastLiveByIdRef.current.get(id);
    const path = pathGroups.find((g) => String(g.groupId) === id);
    const sailDateFrom = live?.sail_date_from || path?.sailDateFrom || null;
    pinSailHint(sailDateFrom);
    // Local target change only — linked emit woke Historic/Retrospect/Accuracy/MSE
    // and reloaded sourceMrPath on every dropdown pick (felt like a constant loop).
    emitGroupSelect({
      group_id: id,
      sail_code: selectedSailCode || live?.sail_code || null,
      ship_code: live?.ship_code || path?.shipCode || shipChoice || null,
      sail_date_from: sailDateFrom,
      selection_origin: 'mr02-peer-match',
      link_panels: false,
      row_data: {
        group_id: id,
        sail_code: selectedSailCode || live?.sail_code || null,
        ship_code: live?.ship_code || path?.shipCode || null,
        sail_date_from: sailDateFrom,
      },
    });
  };

  const handlePeerClick = (peerGroupId) => {
    if (!peerGroupId) return;
    const id = String(peerGroupId).trim();
    if (!id) return;
    const path = pathGroups.find((g) => String(g.groupId) === id);
    const sailDateFrom = path?.sailDateFrom || null;
    pinSailHint(sailDateFrom);
    setPickedGroupId(id);
    emitGroupSelect({
      group_id: id,
      ship_code: path?.shipCode || shipChoice || null,
      sail_date_from: sailDateFrom,
      selection_origin: 'mr02-peer-match-peer',
      link_panels: false,
      row_data: {
        group_id: id,
        ship_code: path?.shipCode || null,
        sail_date_from: sailDateFrom,
      },
    });
  };

  const handleRefresh = () => {
    loadPath();
    if (selectedSailCode) refetchReservation?.();
  };

  return (
    <Mr02PeerMatchPresenter
      target={target}
      viewModel={viewModel}
      groupOptions={groupOptions}
      pickedGroupId={pickedGroupId}
      onPick={handlePick}
      onPeerClick={handlePeerClick}
      selectedDtd={selectedDtd}
      onDtdChange={setSelectedDtd}
      dtdPresets={DTD_PRESETS}
      observationMode={observation.mode}
      loading={loading}
      error={pathError || reservationError}
      onRetry={handleRefresh}
      selectedSailCode={selectedSailCode}
      historyWindow={historyWindow}
      queryShip={queryShip}
      peersLoading={peersLoading}
      panelInstanceId={panelInstanceId}
      panelComponentId={panelComponentId || 'mr02-peer-match'}
    />
  );
};

export default Mr02PeerMatchContainer;
