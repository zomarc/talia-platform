import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import usePanelRefreshGate from '../../../hooks/usePanelRefreshGate';
import useReportPanelLoading from '../../../hooks/useReportPanelLoading';
import { useTableDataWithContext } from '../../../hooks/data/useTableDataWithContext';
import { useGlobalBookedComposition } from '../../../hooks/useGlobalBookedComposition';
import { useGlobalCommercialTargets } from '../../../hooks/useGlobalCommercialTargets';
import { useGlobalMarketDimension } from '../../../hooks/useGlobalMarketDimension';
import {
  COMMERCIAL_SAIL_COLUMNS,
  indexCommercialByVoyage,
} from '../../../lib/commercialBookTargets';
import {
  allocScopeKey,
  indexAllocRowsByShipDate,
} from '../../../lib/bookedComposition';
import {
  GROUP_CLEAR_EVENT,
  GROUP_SELECT_EVENT,
  SAIL_CLEAR_EVENT,
  SAIL_SELECT_EVENT,
  shouldFollowGroupSelect,
} from '../../../lib/eventBus';
import { ensureGlobalDateWindowIncludes } from '../../../hooks/useGlobalDateWindow';
import { setInventoryItems } from '../../../services/data/inventoryReferenceService';
import profileCompareService from '../../../services/data/profileCompareService';
import { trackedFetchGraphql } from '../../../services/data/trackedGraphql';
import PanelDataState from '../../shared/PanelDataState';
import { indexDistributionBundlesBySailCode } from '../Distribution/distributionTransform';
import MasterSailingExplorerPresenter from './MasterSailingExplorerPresenter';
import { fetchLinkedMasterSail } from './fetchLinkedMasterSail';
import {
  buildMasterSailingExplorerBundle,
  extractSelectionSailDate,
  extractSelectionShipCode,
  resolveSelectionReferenceCode,
} from './masterSailingExplorerTransform';

const MASTER_SAIL_FILTERS = { is_main: 1 };
const INVENTORY_FILTERS = { is_operational: true };

const SHIP_DAY_CAPACITY_COLUMNS = [
  'ship_code',
  'sail_code',
  'date',
  'berth_capacity',
  'berths_occupied',
  'berths_available',
  'total_cabins',
  'occupied_cabins',
  'available_cabins',
  'nameplate_cabins',
  'nameplate_berths',
  'offsale_cabins',
  'offsale_berths',
  'sellable_cabins',
  'sellable_berths',
];

const BOOKING_SUMMARY_COLUMNS = [
  'sail_code',
  'guest_count',
  'booked_guests',
  'contracted_guests',
  'estimated_guests',
  'guaranteed_cabins',
];

const RESERVATION_DISTRIBUTION_COLUMNS = [
  'sail_code',
  'agency_id',
  'group_id',
  'guest_count',
  'pax_type',
];

const AGENCY_COLUMNS = [
  'agency_id',
  'agency_type',
  'market',
];

const MARKET_ROLL_UP_COLUMNS = [
  'agency_market',
  'new_budget_roll_up',
  'active_record_flag',
];

const ALLOC_COLUMNS = [
  'ship_code',
  'sail_date_from',
  'allocation_owner_type',
  'inventory_request_type',
  'occupancy',
  'probability',
];

const toDateKey = (value) => {
  if (!value) return null;
  const text = String(value).trim();
  if (!text) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
};

const MasterSailingExplorerContainer = ({ panelInstanceId, panelComponentId }) => {
  const { isPaused, shouldSkipRefresh } = usePanelRefreshGate(panelInstanceId, panelComponentId);
  const marketDimension = useGlobalMarketDimension();
  const bookedComposition = useGlobalBookedComposition();
  const commercialEnabled = useGlobalCommercialTargets();
  const {
    data: commercialSailRows,
  } = useTableDataWithContext({
    tableName: 'commercial_book_target_sail',
    panelInstanceId,
    panelComponentId,
    fetchWithoutContext: true,
    enabled: commercialEnabled,
    limit: 5000,
    columns: COMMERCIAL_SAIL_COLUMNS,
  });
  const [distributionEnabled, setDistributionEnabled] = useState(false);
  /** Master rows pin-fetched for external Link when outside the criteria window. */
  const [linkedMasterRows, setLinkedMasterRows] = useState([]);
  /**
   * Ship-level follow status for Accuracy/GE Link.
   * idle | resolving | linked | unavailable
   */
  const [linkFollow, setLinkFollow] = useState({ state: 'idle' });
  const linkedFetchGenRef = useRef(0);

  const enableDistribution = useCallback(() => {
    setDistributionEnabled(true);
  }, []);

  const {
    data: masterSailRows,
    loading: masterLoading,
    error: masterError,
    refetch: refetchMasterSail,
  } = useTableDataWithContext({
    tableName: 'master_sail',
    eventName: null,
    panelInstanceId,
    panelComponentId,
    contextMapper: () => null,
    filters: MASTER_SAIL_FILTERS,
    // Historic SW_ETL window (~2022+) needs more than a short forward slice.
    limit: 5000,
  });

  const masterSailRowsForBundle = useMemo(() => {
    const base = Array.isArray(masterSailRows) ? masterSailRows : [];
    if (!linkedMasterRows.length) return base;
    const seen = new Set(
      base.map((row) => String(row?.sail_code || '').trim()).filter(Boolean)
    );
    const extras = linkedMasterRows.filter((row) => {
      const code = String(row?.sail_code || '').trim();
      return code && !seen.has(code);
    });
    return extras.length ? [...extras, ...base] : base;
  }, [linkedMasterRows, masterSailRows]);

  const {
    data: inventoryRows,
    loading: inventoryLoading,
    error: inventoryError,
    refetch: refetchInventory,
  } = useTableDataWithContext({
    tableName: 'inventory_item',
    eventName: null,
    panelInstanceId,
    panelComponentId,
    contextMapper: () => null,
    filters: INVENTORY_FILTERS,
    limit: 2000,
  });

  const {
    data: bookingSummaryRows,
    loading: bookingSummaryLoading,
    error: bookingSummaryError,
    refetch: refetchBookingSummary,
  } = useTableDataWithContext({
    tableName: 'sail_booking_summary',
    eventName: null,
    panelInstanceId,
    panelComponentId,
    contextMapper: () => null,
    columns: BOOKING_SUMMARY_COLUMNS,
    limit: 5000,
  });

  const {
    data: hierarchyRows,
    loading: hierarchyLoading,
    error: hierarchyError,
    refetch: refetchHierarchy,
  } = useTableDataWithContext({
    tableName: 'sailing_hierarchy',
    eventName: null,
    panelInstanceId,
    panelComponentId,
    contextMapper: () => null,
    filters: { is_operational: true },
    limit: 5000,
  });

  const {
    data: shipDayBerthRows,
    loading: shipDayLoading,
    error: shipDayError,
    refetch: refetchShipDay,
  } = useTableDataWithContext({
    tableName: 'ship_day_capacity',
    eventName: null,
    panelInstanceId,
    panelComponentId,
    contextMapper: () => null,
    columns: SHIP_DAY_CAPACITY_COLUMNS,
    limit: 60000,
  });

  // Distribution / hover payload — deferred until hover, never on sail.select.
  const {
    data: reservationCurrentStateRows,
    loading: reservationLoading,
    refetch: refetchReservations,
  } = useTableDataWithContext({
    tableName: 'reservation_current_state',
    eventName: null,
    panelInstanceId,
    panelComponentId,
    contextMapper: () => null,
    columns: RESERVATION_DISTRIBUTION_COLUMNS,
    limit: 150000,
    enabled: distributionEnabled,
  });

  const {
    data: agencies,
    loading: agenciesLoading,
    refetch: refetchAgencies,
  } = useTableDataWithContext({
    tableName: 'agency',
    panelInstanceId,
    panelComponentId,
    fetchWithoutContext: true,
    columns: AGENCY_COLUMNS,
    limit: 50000,
    enabled: distributionEnabled,
  });

  const {
    data: marketRollUpRows,
    loading: marketRollUpLoading,
    refetch: refetchMarketRollUp,
  } = useTableDataWithContext({
    tableName: 'market_roll_up',
    panelInstanceId,
    panelComponentId,
    fetchWithoutContext: true,
    columns: MARKET_ROLL_UP_COLUMNS,
    limit: 5000,
    enabled: distributionEnabled,
  });

  const {
    data: allocationRows,
    loading: allocLoading,
    refetch: refetchAlloc,
  } = useTableDataWithContext({
    tableName: 'ship_inventory_alloc',
    panelInstanceId,
    panelComponentId,
    fetchWithoutContext: true,
    columns: ALLOC_COLUMNS,
    limit: 150000,
    enabled: distributionEnabled,
  });

  useEffect(() => {
    if (inventoryRows && inventoryRows.length > 0) {
      setInventoryItems(inventoryRows);
    }
  }, [inventoryRows]);

  const filteredHierarchyRows = useMemo(
    () => (hierarchyRows || []).filter(
      (row) => row?.master_sail_code && row?.segment_sail_code
    ),
    [hierarchyRows]
  );

  const forceIncludeSailCodes = useMemo(() => (
    linkedMasterRows
      .map((row) => String(row?.sail_code || '').trim())
      .filter(Boolean)
  ), [linkedMasterRows]);

  const explorerBundle = useMemo(
    () => buildMasterSailingExplorerBundle({
      masterSailRows: masterSailRowsForBundle,
      inventoryItems: inventoryRows,
      bookingSummaryRows,
      hierarchyRows: filteredHierarchyRows,
      shipDayBerthRows,
      forceIncludeSailCodes,
    }),
    [
      masterSailRowsForBundle,
      inventoryRows,
      bookingSummaryRows,
      filteredHierarchyRows,
      shipDayBerthRows,
      forceIncludeSailCodes,
    ]
  );

  const masterSailRowsForBundleRef = useRef(masterSailRowsForBundle);
  masterSailRowsForBundleRef.current = masterSailRowsForBundle;

  // Follow linked sail/group select at ship/sailing level: widen DATE, pin-fetch
  // the master if needed, or mark link unavailable when Master Sail has no row.
  useEffect(() => {
    let debounceTimer = null;
    let pendingDetail = null;

    const findLocalMaster = ({ sailCode, referenceCode, shipCode, sailDate }) => {
      const rows = masterSailRowsForBundleRef.current || [];
      const matchCode = (want) => {
        if (!want) return null;
        return rows.find((row) => {
          const code = String(row?.sail_code || '').trim();
          const ref = String(row?.reference_sail_code || code).trim();
          const masterVoyage = String(row?.master_voyage1 || '').trim();
          return code === want || ref === want || masterVoyage === want;
        }) || null;
      };

      // Prefer explicit master reference (segment bookings carry voyage as sail_code).
      const byReference = matchCode(referenceCode);
      if (byReference) return byReference;
      const bySail = matchCode(sailCode);
      if (bySail) return bySail;

      // Ship + date — only when it hits a master already in the list (MSE is_main).
      // Segment departures often differ from the master's sail_date_from.
      if (shipCode && sailDate) {
        const byShipDate = rows.find((row) => (
          String(row?.ship_code || '').trim().toUpperCase() === shipCode
          && String(row?.sail_date_from || '').trim().slice(0, 10) === sailDate
          && (Number(row?.is_main) === 1 || row?.is_main === true)
        ));
        if (byShipDate) return byShipDate;
      }
      return null;
    };

    const markUnavailable = (focus, reason) => {
      setLinkedMasterRows([]);
      setLinkFollow({
        state: 'unavailable',
        sailCode: null,
        shipCode: focus.shipCode || null,
        sailDate: focus.sailDate || null,
        reason,
      });
    };

    const markLinked = (row, focus) => {
      // Always advertise the Master Sail code, never a foreign Synapse code.
      const code = String(row?.sail_code || '').trim() || null;
      if (!code) {
        markUnavailable(focus, 'Resolved sailing has no master sail code.');
        return;
      }
      setLinkFollow({
        state: 'linked',
        sailCode: code,
        shipCode: String(row?.ship_code || focus.shipCode || '').trim().toUpperCase() || null,
        sailDate: String(row?.sail_date_from || focus.sailDate || '').trim().slice(0, 10) || null,
        reason: null,
      });
    };

    const runPin = async (detail, { widen = true } = {}) => {
      if (!detail || typeof detail !== 'object') return;
      if (detail.selection_origin === 'master-sailing-explorer') return;

      const sailDate = extractSelectionSailDate(detail);
      // Prefer reference (master). Keep voyage/segment sail_code separately.
      const referenceCode = resolveSelectionReferenceCode(detail);
      const voyageCode = (() => {
        const raw = detail.sail_code
          || detail.row_data?.sail_code
          || null;
        if (raw == null) return null;
        const text = String(raw).trim();
        return text || null;
      })();
      const shipCode = extractSelectionShipCode(detail);
      const focus = {
        sailCode: voyageCode,
        referenceCode,
        shipCode,
        sailDate,
      };

      if (!referenceCode && !voyageCode && !(shipCode && sailDate)) {
        markUnavailable(focus, 'Link has no sail code or ship + departure date.');
        return;
      }

      setLinkFollow({
        state: 'resolving',
        sailCode: null,
        shipCode: shipCode || null,
        sailDate: sailDate || null,
        reason: null,
      });

      if (widen && sailDate) ensureGlobalDateWindowIncludes(sailDate);

      const existing = findLocalMaster(focus);
      if (existing) {
        const masterFrom = String(existing?.sail_date_from || '').trim().slice(0, 10);
        if (widen && masterFrom) ensureGlobalDateWindowIncludes(masterFrom);
        markLinked(existing, focus);
        return;
      }

      const generation = ++linkedFetchGenRef.current;
      try {
        // Resolve segment → master (master_voyage1) inside fetchLinkedMasterSail.
        const row = await fetchLinkedMasterSail({
          fetchGraphql: trackedFetchGraphql,
          sailCode: voyageCode,
          referenceSailCode: referenceCode,
          shipCode,
          sailDateFrom: sailDate,
          component: panelComponentId || 'MasterSailingExplorer',
        });
        if (generation !== linkedFetchGenRef.current) return;
        if (!row) {
          const label = [shipCode || null, sailDate || null].filter(Boolean).join(' ');
          markUnavailable(
            focus,
            `No master sailing in the Master Sail extract${label ? ` for ${label}` : ''}.`
          );
          return;
        }
        const masterFrom = String(row?.sail_date_from || '').trim().slice(0, 10);
        if (widen && masterFrom) ensureGlobalDateWindowIncludes(masterFrom);
        setLinkedMasterRows([row]);
        markLinked(row, focus);
      } catch (error) {
        console.warn('[MasterSailingExplorer] linked master pin-fetch failed', error);
        if (generation !== linkedFetchGenRef.current) return;
        markUnavailable(focus, 'Could not resolve the linked sailing (lookup failed).');
      }
    };

    // Coalesce sail.select + group.select from Accuracy Link into one resolve.
    const queuePin = (detail, { widen = true } = {}) => {
      if (!detail || typeof detail !== 'object') return;
      pendingDetail = detail;
      if (debounceTimer) window.clearTimeout(debounceTimer);
      debounceTimer = window.setTimeout(() => {
        const next = pendingDetail;
        pendingDetail = null;
        debounceTimer = null;
        void runPin(next, { widen });
      }, 40);
    };

    const onSailSelect = (event) => {
      const detail = event?.detail;
      // Local MSE click supersedes Link chrome so stale focusReferenceCode
      // cannot force-reveal the previous linked sailing after masters refresh.
      if (detail?.selection_origin === 'master-sailing-explorer') {
        linkedFetchGenRef.current += 1;
        // Avoid re-render when already idle — setState churn raced table paint.
        setLinkFollow((prev) => (prev?.state === 'idle' ? prev : { state: 'idle' }));
        return;
      }
      queuePin(detail, { widen: true });
    };
    const onGroupSelect = (event) => {
      if (!shouldFollowGroupSelect(event?.detail)) return;
      queuePin(event?.detail, { widen: true });
    };
    const onClear = () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      debounceTimer = null;
      pendingDetail = null;
      linkedFetchGenRef.current += 1;
      setLinkedMasterRows([]);
      setLinkFollow({ state: 'idle' });
    };

    window.addEventListener(SAIL_SELECT_EVENT, onSailSelect);
    window.addEventListener(GROUP_SELECT_EVENT, onGroupSelect);
    window.addEventListener(SAIL_CLEAR_EVENT, onClear);
    window.addEventListener(GROUP_CLEAR_EVENT, onClear);
    return () => {
      if (debounceTimer) window.clearTimeout(debounceTimer);
      window.removeEventListener(SAIL_SELECT_EVENT, onSailSelect);
      window.removeEventListener(GROUP_SELECT_EVENT, onGroupSelect);
      window.removeEventListener(SAIL_CLEAR_EVENT, onClear);
      window.removeEventListener(GROUP_CLEAR_EVENT, onClear);
    };
  }, [panelComponentId]);

  const distributionBySailCode = useMemo(() => {
    if (!distributionEnabled) return new Map();
    const masters = explorerBundle?.masters || [];
    if (!masters.length || !(agencies || []).length) return new Map();
    if (!(reservationCurrentStateRows || []).length) return new Map();

    const sailCodeList = [];
    const capacityBySail = new Map();
    const filterSailCodesBySail = new Map();
    const masterScopeBySail = new Map();
    const allocByScope = indexAllocRowsByShipDate(allocationRows || []);

    masters.forEach((master) => {
      const masterCode = String(master?.sail_code || '').trim();
      if (!masterCode) return;
      sailCodeList.push(masterCode);
      capacityBySail.set(masterCode, master?.total_capacity ?? null);
      const segmentCodes = (master?.segment_codes || [])
        .map((code) => String(code || '').trim())
        .filter(Boolean);
      filterSailCodesBySail.set(masterCode, [masterCode, ...segmentCodes]);
      const scopeKey = allocScopeKey(master?.ship_code, toDateKey(master?.sail_date_from));
      if (scopeKey) {
        masterScopeBySail.set(masterCode, { scopeKey });
      }
    });

    return indexDistributionBundlesBySailCode({
      reservations: reservationCurrentStateRows || [],
      agencies: agencies || [],
      marketRollUp: marketRollUpRows || [],
      sailCodeList,
      capacityBySail,
      filterSailCodesBySail,
      marketDimension,
      bookedComposition,
      allocRowsByScope: allocByScope,
      masterScopeBySail,
    });
  }, [
    agencies,
    allocationRows,
    bookedComposition,
    distributionEnabled,
    explorerBundle?.masters,
    marketDimension,
    marketRollUpRows,
    reservationCurrentStateRows,
  ]);

  const loading = masterLoading
    || inventoryLoading
    || bookingSummaryLoading
    || hierarchyLoading
    || shipDayLoading;
  // Only master_sail failure is fatal — secondary feeds must not unmount the
  // presenter (that blocked Link follow / reveal entirely).
  const fatalError = masterError;
  const hasMasters = (explorerBundle?.masters || []).length > 0;
  const linkFollowActive = linkFollow.state === 'resolving'
    || linkFollow.state === 'linked'
    || linkFollow.state === 'unavailable';

  const [reviewBySail, setReviewBySail] = useState(() => new Map());
  const [reviewLoading, setReviewLoading] = useState(false);
  const detailsLoading = reviewLoading
    || (distributionEnabled && (reservationLoading || agenciesLoading || marketRollUpLoading || allocLoading));
  useReportPanelLoading(panelInstanceId, panelComponentId, detailsLoading);

  useEffect(() => {
    const masters = explorerBundle?.masters || [];
    if (!masters.length) {
      setReviewBySail(new Map());
      setReviewLoading(false);
      return undefined;
    }
    if (isPaused) {
      shouldSkipRefresh();
      return undefined;
    }
    let cancelled = false;
    const sailCodes = [...new Set(
      masters
        .flatMap((m) => [m?.sail_code, m?.reference_sail_code])
        .map((code) => String(code || '').trim())
        .filter(Boolean)
    )];
    const actualLfPctBySail = {};
    masters.forEach((m) => {
      const code = String(m?.sail_code || '').trim();
      if (!code || m?.actual_booked_pct == null) return;
      actualLfPctBySail[code] = Number(m.actual_booked_pct);
      const ref = String(m?.reference_sail_code || '').trim();
      if (ref) actualLfPctBySail[ref] = actualLfPctBySail[code];
    });

    setReviewLoading(true);
    (async () => {
      try {
        const statuses = await profileCompareService.fetchReviewStatuses(sailCodes);
        if (cancelled) return;
        const map = new Map();
        statuses.forEach((s) => {
          const code = String(s.sailCode || '').trim();
          if (!code) return;
          const actual = actualLfPctBySail[code] ?? s.actualLfPct;
          const target = s.targetLfPct;
          let status = s.status;
          let gapPp = s.gapPp;
          if (actual != null && target != null) {
            gapPp = Math.round((actual - target) * 100) / 100;
            if (gapPp < -3) status = 'behind';
            else if (gapPp > 3) status = 'ahead';
            else status = 'on';
          }
          const next = {
            ...s,
            actualLfPct: actual,
            gapPp,
            status,
          };
          map.set(code, next);
          if (s.referenceSailCode) map.set(String(s.referenceSailCode).trim(), next);
          if (s.inventoryItemId) map.set(`item:${s.inventoryItemId}`, next);
        });
        setReviewBySail(map);
      } catch (err) {
        console.warn('[MSE] profile review statuses:', err?.message || err);
      } finally {
        if (!cancelled) setReviewLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [explorerBundle?.masters, isPaused, shouldSkipRefresh]);

  const commercialByVoyage = useMemo(
    () => (commercialEnabled ? indexCommercialByVoyage(commercialSailRows) : new Map()),
    [commercialEnabled, commercialSailRows]
  );

  const mastersWithReview = useMemo(() => {
    const masters = explorerBundle?.masters || [];
    return masters.map((m) => {
      const code = String(m?.sail_code || '').trim();
      const ref = String(m?.reference_sail_code || '').trim();
      const commercial = commercialByVoyage.get(code) || commercialByVoyage.get(ref);
      const withCommercial = commercial
        ? {
          ...m,
          commercial_fit_guests: commercial.fitGuests,
          commercial_group_guests: commercial.groupGuests,
          commercial_ticket_eur: commercial.ticketEur,
        }
        : m;
      const review = reviewBySail.get(code) || reviewBySail.get(ref);
      if (!review) {
        return reviewLoading ? { ...withCommercial, target_review_pending: true } : withCommercial;
      }
      return {
        ...withCommercial,
        target_review_status: review.status,
        target_lf_pct: review.targetLfPct,
        target_gap_pp: review.gapPp,
        target_profile_name: review.activeTargetName,
        target_review_pending: false,
      };
    });
  }, [commercialByVoyage, explorerBundle?.masters, reviewBySail, reviewLoading]);

  const handleRefresh = () => {
    refetchMasterSail();
    refetchInventory();
    refetchBookingSummary();
    refetchHierarchy();
    refetchShipDay();
    if (distributionEnabled) {
      refetchReservations();
      refetchAgencies();
      refetchMarketRollUp();
      refetchAlloc();
    }
  };

  return (
    <PanelDataState
      loading={loading && !hasMasters && !linkFollowActive}
      loadingMessage="Loading master sailing explorer..."
      error={fatalError}
      errorTitle="Failed to load Master Sailing Explorer"
      empty={!hasMasters && !linkFollowActive && !loading}
      emptyMessage="No master sailing data available"
      onRetry={handleRefresh}
    >
      <MasterSailingExplorerPresenter
        masters={mastersWithReview}
        dayDetailsByMaster={explorerBundle?.dayDetailsByMaster}
        distributionBySailCode={distributionBySailCode}
        distributionLoading={
          distributionEnabled
          && (reservationLoading || agenciesLoading || marketRollUpLoading || allocLoading)
        }
        onDistributionIntent={enableDistribution}
        marketDimension={marketDimension}
        bookedComposition={bookedComposition}
        showCommercialTargets={commercialEnabled}
        onRefresh={handleRefresh}
        panelInstanceId={panelInstanceId}
        panelComponentId={panelComponentId}
        linkFollow={linkFollow}
        focusReferenceCode={linkFollow.state === 'linked' ? linkFollow.sailCode : null}
      />
    </PanelDataState>
  );
};

export default MasterSailingExplorerContainer;
