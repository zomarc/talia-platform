/**
 * Custom hook for fetching data match/completeness data.
 * Applies dashboard global criteria (selected sailing + date window)
 * unless explicitly overridden by local Data Match filters.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { trackedFetchGraphql } from '../../services/data/trackedGraphql';
import { REPORT_REFRESH_EVENT } from '../../components/dockview/eventConstants';
import usePanelRefreshGate from '../usePanelRefreshGate';
import useReportPanelLoading from '../useReportPanelLoading';

const GRAPHQL_URL = '/api/graphql';
const DASHBOARD_GLOBAL_CRITERIA_EVENT = 'talia:dashboard.globalCriteria';

const normalizeText = (value) => {
  if (value == null) return null;
  const normalized = String(value).trim();
  return normalized || null;
};

const getGlobalCriteriaSnapshot = () => {
  if (typeof window === 'undefined') {
    return { dateFrom: null, dateTo: null };
  }
  const criteria = window.__taliaGlobalCriteria || null;
  return {
    dateFrom: normalizeText(criteria?.dateFrom || null),
    dateTo: normalizeText(criteria?.dateTo || null)
  };
};

const getCleanFilters = (filters = {}, globalCriteria = {}) => {
  const localShipCode = normalizeText(filters.ship_code);
  const localSailCode = normalizeText(filters.sail_code);
  const localDateFrom = normalizeText(filters.date_from);
  const localDateTo = normalizeText(filters.date_to);

  const merged = {
    // master_sail codes are uppercase; match without forcing the user to shift-type
    ship_code: localShipCode ? localShipCode.toUpperCase() : null,
    sail_code: localSailCode ? localSailCode.toUpperCase() : null,
    date_from: localDateFrom || globalCriteria.dateFrom || null,
    date_to: localDateTo || globalCriteria.dateTo || null
  };

  const clean = Object.fromEntries(
    Object.entries(merged).filter(([, value]) => value != null)
  );
  return clean;
};

const FILTER_FETCH_DEBOUNCE_MS = 300;

export const useDataMatch = (filters = {}, options = {}) => {
  const { panelInstanceId = null, panelComponentId = null } = options;
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [globalCriteria, setGlobalCriteria] = useState(() => getGlobalCriteriaSnapshot());
  const fetchDataRef = useRef(null);
  const { shouldSkipRefresh, onResume } = usePanelRefreshGate(panelInstanceId, panelComponentId);

  const effectiveFilters = useMemo(
    () => getCleanFilters(filters, globalCriteria),
    [filters, globalCriteria]
  );
  const effectiveFiltersKey = useMemo(
    () => JSON.stringify(effectiveFilters),
    [effectiveFilters]
  );
  // Debounce local typing so "C"→"CD" does not briefly fetch an empty exact match
  // and unmount the filter shell.
  const [debouncedFilters, setDebouncedFilters] = useState(effectiveFilters);
  const debouncedFiltersKey = useMemo(
    () => JSON.stringify(debouncedFilters),
    [debouncedFilters]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedFilters(effectiveFilters);
    }, FILTER_FETCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [effectiveFilters, effectiveFiltersKey]);

  useReportPanelLoading(panelInstanceId, panelComponentId, loading);

  const fetchData = useCallback(async () => {
    if (shouldSkipRefresh()) return;
    setLoading(true);
    setError(null);
    try {
      const query = `
        query GetDataMatch($filters: DataMatchFilters) {
          dataMatch(filters: $filters) {
            rows {
              ship_code
              departure_date
              sail_code
              tableMatches {
                tableName
                matchingCount
                missingCount
              }
            }
            tables
          }
        }
      `;

      const variables = {
        filters: Object.keys(debouncedFilters).length > 0 ? debouncedFilters : undefined
      };
      const payload = await trackedFetchGraphql({
        url: GRAPHQL_URL,
        query,
        variables,
        tableName: 'data_match',
        component: 'Data Match',
        purpose: 'Fetch data match from talia graphql'
      });
      setData(payload?.dataMatch || { rows: [], tables: [] });
    } catch (err) {
      console.error('[useDataMatch] Error:', err);
      setError(err);
      // Keep prior rows so filters/shell stay mounted while Retry is available.
    } finally {
      setLoading(false);
    }
  }, [debouncedFilters, shouldSkipRefresh]);

  fetchDataRef.current = fetchData;

  useEffect(() => {
    const unsubscribe = onResume(() => { fetchDataRef.current?.(); });
    return typeof unsubscribe === 'function' ? unsubscribe : undefined;
  }, [onResume]);

  useEffect(() => {
    fetchData();
  }, [fetchData, debouncedFiltersKey]);

  useEffect(() => {
    const handleGlobalCriteriaChange = () => {
      if (shouldSkipRefresh()) return;
      setGlobalCriteria(getGlobalCriteriaSnapshot());
    };
    window.addEventListener(DASHBOARD_GLOBAL_CRITERIA_EVENT, handleGlobalCriteriaChange);
    return () => window.removeEventListener(DASHBOARD_GLOBAL_CRITERIA_EVENT, handleGlobalCriteriaChange);
  }, [shouldSkipRefresh]);

  useEffect(() => {
    const handleRefresh = (event) => {
      const detail = event?.detail || {};
      const targetPanel = detail.panelId;
      const targetInstance = detail.panelInstanceId;
      const targetComponent = detail.panelComponent;
      const scope = detail.scope;
      const isGlobal = scope === 'all' || (!targetPanel && !targetInstance && !targetComponent);
      const isMatch = (
        (panelComponentId && (targetPanel === panelComponentId || targetComponent === panelComponentId)) ||
        (panelInstanceId && (targetInstance === panelInstanceId || targetPanel === panelInstanceId))
      );
      if (!isGlobal && !isMatch) return;
      setGlobalCriteria(getGlobalCriteriaSnapshot());
      fetchData();
    };
    window.addEventListener(REPORT_REFRESH_EVENT, handleRefresh);
    return () => window.removeEventListener(REPORT_REFRESH_EVENT, handleRefresh);
  }, [fetchData, panelComponentId, panelInstanceId]);

  return {
    data,
    loading,
    error,
    refetch: fetchData,
    effectiveFilters
  };
};

