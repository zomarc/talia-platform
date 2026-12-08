/**
 * Subscribe to StatusBar global dateFrom / dateTo from __taliaGlobalCriteria.
 * Combine with departure month via resolveEffectiveCriteriaDateWindow (lib).
 *
 * DATE widen requests go through StatusBar (sole criteria writer) via
 * GLOBAL_DATE_RANGE_REQUEST_EVENT — never patch-publish criteria from panels.
 */

import { useEffect, useState } from 'react';
import {
  isIsoDateInGlobalRange,
  normalizeGlobalDateRangeKey,
  pickRangeKeyIncludingDate,
  resolveGlobalDateRange,
} from '../lib/globalDateRange';
import {
  ALL_DEPARTURE_MONTH_KEY,
  normalizeGlobalDepartureMonth,
  toDepartureMonthKey,
} from '../lib/globalDepartureMonth';
import { resolveEffectiveCriteriaDateWindow } from '../lib/globalCriteriaDateWindow.js';

export {
  applyLocalDateNarrow,
  formatCriteriaDateSummary,
  resolveEffectiveCriteriaDateWindow,
} from '../lib/globalCriteriaDateWindow.js';

export const DASHBOARD_GLOBAL_CRITERIA_EVENT = 'talia:dashboard.globalCriteria';

/** Panels → StatusBar: adopt rangeKey / departureMonth (StatusBar publishes criteria). */
export const GLOBAL_DATE_RANGE_REQUEST_EVENT = 'talia:dashboard.requestGlobalDateRange';

const normalizeDate = (value) => {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed || null;
};

export const readGlobalDateWindow = () => {
  if (typeof window === 'undefined') return { dateFrom: null, dateTo: null };
  const criteria = window.__taliaGlobalCriteria;
  if (!criteria || typeof criteria !== 'object') return { dateFrom: null, dateTo: null };
  return {
    dateFrom: normalizeDate(criteria.dateFrom),
    dateTo: normalizeDate(criteria.dateTo),
  };
};

/**
 * Ask StatusBar to widen DATE (and clear MONTH if it blocks) so sailDate is visible.
 * Does not publish criteria itself — avoids fighting the header.
 * @returns {{ changed: boolean, rangeKey: string, departureMonth: string }}
 */
export const ensureGlobalDateWindowIncludes = (sailDate) => {
  if (typeof window === 'undefined') {
    return { changed: false, rangeKey: 'all_available', departureMonth: ALL_DEPARTURE_MONTH_KEY };
  }
  const raw = sailDate == null ? '' : String(sailDate).trim();
  const day = normalizeDate(/^\d{4}-\d{2}-\d{2}/.test(raw) ? raw.slice(0, 10) : raw);
  const prev = (
    window.__taliaGlobalCriteria && typeof window.__taliaGlobalCriteria === 'object'
      ? window.__taliaGlobalCriteria
      : {}
  );
  const currentRangeKey = normalizeGlobalDateRangeKey(prev.rangeKey);
  const currentMonth = normalizeGlobalDepartureMonth(prev.departureMonth);

  if (!day) {
    return { changed: false, rangeKey: currentRangeKey, departureMonth: currentMonth };
  }

  const effective = resolveEffectiveCriteriaDateWindow({
    dateFrom: prev.dateFrom,
    dateTo: prev.dateTo,
    departureMonth: currentMonth,
  });
  if (
    effective.source !== 'empty'
    && isIsoDateInGlobalRange(day, { dateFrom: effective.from, dateTo: effective.to })
  ) {
    return { changed: false, rangeKey: currentRangeKey, departureMonth: currentMonth };
  }

  let nextDepartureMonth = currentMonth;
  if (currentMonth !== ALL_DEPARTURE_MONTH_KEY) {
    const sailMonth = toDepartureMonthKey(day);
    if (sailMonth && sailMonth !== currentMonth) {
      nextDepartureMonth = ALL_DEPARTURE_MONTH_KEY;
    }
  }

  let nextRangeKey = pickRangeKeyIncludingDate(day, currentRangeKey);
  let resolved = resolveGlobalDateRange(nextRangeKey);
  const afterWiden = resolveEffectiveCriteriaDateWindow({
    dateFrom: resolved.dateFrom,
    dateTo: resolved.dateTo,
    departureMonth: nextDepartureMonth,
  });
  if (
    afterWiden.source === 'empty'
    || !isIsoDateInGlobalRange(day, { dateFrom: afterWiden.from, dateTo: afterWiden.to })
  ) {
    nextRangeKey = 'all_available';
    resolved = resolveGlobalDateRange(nextRangeKey);
    nextDepartureMonth = ALL_DEPARTURE_MONTH_KEY;
  }

  if (nextRangeKey === currentRangeKey && nextDepartureMonth === currentMonth) {
    return { changed: false, rangeKey: currentRangeKey, departureMonth: currentMonth };
  }

  window.dispatchEvent(new CustomEvent(GLOBAL_DATE_RANGE_REQUEST_EVENT, {
    detail: {
      rangeKey: nextRangeKey,
      departureMonth: nextDepartureMonth,
      reason: 'ensure-sail-date',
      sailDate: day,
    },
  }));
  return { changed: true, rangeKey: nextRangeKey, departureMonth: nextDepartureMonth };
};

export const useGlobalDateWindow = () => {
  const [windowDates, setWindowDates] = useState(readGlobalDateWindow);

  useEffect(() => {
    const sync = (event) => {
      const raw = event?.detail;
      const criteria = (
        raw?.criteria && typeof raw.criteria === 'object'
          ? raw.criteria
          : (raw && typeof raw === 'object' && (
            Object.prototype.hasOwnProperty.call(raw, 'dateFrom')
            || Object.prototype.hasOwnProperty.call(raw, 'dateTo')
            || Object.prototype.hasOwnProperty.call(raw, 'rangeKey')
          )
            ? raw
            : window.__taliaGlobalCriteria)
      );
      const next = {
        dateFrom: normalizeDate(criteria?.dateFrom ?? window.__taliaGlobalCriteria?.dateFrom),
        dateTo: normalizeDate(criteria?.dateTo ?? window.__taliaGlobalCriteria?.dateTo),
      };
      setWindowDates((prev) => (
        prev.dateFrom === next.dateFrom && prev.dateTo === next.dateTo
          ? prev
          : next
      ));
    };
    sync();
    window.addEventListener(DASHBOARD_GLOBAL_CRITERIA_EVENT, sync);
    return () => window.removeEventListener(DASHBOARD_GLOBAL_CRITERIA_EVENT, sync);
  }, []);

  return windowDates;
};

export default useGlobalDateWindow;
