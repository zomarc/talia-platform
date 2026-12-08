/**
 * MR02 peer-prior service — client-side resolution for Retrospect / Explorer.
 *
 * Builds guest-grain historic observations from path series already loaded in
 * the panel (sailed groups in window). A future GraphQL RPC can replace the
 * pool source without changing scoreHold / ladder APIs.
 *
 * Contract (future RPC):
 *   mr02PeerPrior(target: Mr02TargetInput!, dtd: Int!): Mr02PeerPriorResult
 *   mr02PeerPriorBatch(targets: [Mr02TargetInput!]!, dtds: [Int!]!): [Mr02PeerPriorResult!]!
 */

import {
  attachPeerPriorsToDays,
  observationFromHistoricHold,
  mergeMr02Params,
  excludeOutlierRows,
} from '../../lib/mrModels/index.js';
import { asOfAtDtd as asOfHold } from '../../lib/mrRetrospect.js';
import { DEFAULT_DTD_STEPS } from '../../lib/dtdHorizon.js';

// Re-export attach for callers that only import the service.
export { attachPeerPriorsToDays };

/**
 * Collect peer observations at one DTD from sibling path series.
 * @param {object[]} seriesList HistoricMrPath-style series (groupId, sailDateFrom, days, …)
 * @param {number} dtd
 * @param {{ excludeGroupId?: string, outcomeByGroup?: Record<string, number> }} [opts]
 */
export function peerHoldsAtDtd(seriesList = [], dtd, opts = {}) {
  const exclude = opts.excludeGroupId != null ? String(opts.excludeGroupId) : null;
  const outcomeByGroup = opts.outcomeByGroup || {};
  const holds = [];
  for (const series of seriesList || []) {
    const groupId = String(series.groupId || series.group_id || '');
    if (!groupId || (exclude && groupId === exclude)) continue;
    const hold = asOfHold(series.days, series.sailDateFrom || series.sail_date_from, dtd);
    if (!hold) continue;
    const outcome = outcomeByGroup[groupId]
      ?? series.finalNamedGuests
      ?? series.outcomeNamed
      ?? series.namedGuests
      ?? null;
    const obs = observationFromHistoricHold({
      groupId,
      agency_id: series.agencyId || series.agency_id,
      market: series.market,
      bookingType: series.bookingType,
      groupType: series.groupType,
      product: series.product,
      sail_date_from: series.sailDateFrom || series.sail_date_from,
      status: hold.status,
      requestedGuests: hold.requestedGuests,
      finalNamedGuests: outcome != null ? outcome : hold.namedAtHold,
      dtd: hold.dtd,
    }, { dtd: hold.dtd });
    if (obs) holds.push(obs);
  }
  return holds;
}

/**
 * Attach MR02 peer priors to one series using sibling series as the peer universe.
 */
export function enrichSeriesWithMr02Peers(series, siblingSeries = [], params = {}) {
  if (!series) return null;
  const siblings = (siblingSeries || []).filter(Boolean);
  let all = siblings.length ? siblings : [series];
  // Optional IQR-outlier strip (MR04 / Views → Exclude outliers).
  if (params.excludeOutliers !== false && params.outlierGroupIds) {
    all = excludeOutlierRows(all, params.outlierGroupIds);
    if (!all.some((s) => String(s.groupId || s.group_id) === String(series.groupId || series.group_id))) {
      all = [series, ...all];
    }
  }
  const dtds = new Set();
  (series.days || []).forEach((day) => {
    const dtd = Number(day.holdDtd ?? day.dtd);
    if (Number.isFinite(dtd)) dtds.add(dtd);
  });
  // Also derive DTDs from retrospect as-of helpers when days lack holdDtd
  const sail = series.sailDateFrom || series.sail_date_from;
  (series.days || []).forEach((day) => {
    if (day.holdDtd != null || day.dtd != null) return;
    const hold = asOfHold([day], sail, 0);
    if (hold && Number.isFinite(hold.holdDtd)) dtds.add(hold.holdDtd);
  });

  const historicByDtd = {};
  const outcomeByGroup = {};
  for (const s of all) {
    const gid = String(s.groupId || s.group_id || '');
    if (!gid) continue;
    const lastNamed = [...(s.days || [])]
      .map((d) => Math.round(Number(d.namedGuests) || 0))
      .reduce((max, n) => Math.max(max, n), 0);
    outcomeByGroup[gid] = s.finalNamedGuests ?? s.outcomeNamed ?? lastNamed;
  }

  // Use shared DTD ladder so peers exist even when day lacks dtd
  const checkpointDtds = dtds.size
    ? [...dtds]
    : [...DEFAULT_DTD_STEPS];

  for (const dtd of checkpointDtds) {
    historicByDtd[dtd] = peerHoldsAtDtd(all, dtd, {
      excludeGroupId: series.groupId || series.group_id,
      outcomeByGroup,
    });
  }

  // Stamp holdDtd on days when missing so attachPeerPriorsToDays can resolve
  const daysWithDtd = (series.days || []).map((day) => {
    if (day.holdDtd != null || day.dtd != null) return day;
    const fromSail = asOfHold([day], sail, 0);
    // Approximate DTD from changedDate vs sail
    const changed = String(day.changedDate || '').slice(0, 10);
    const sailKey = String(sail || '').slice(0, 10);
    if (changed && sailKey) {
      const ms = Date.parse(`${sailKey}T00:00:00Z`) - Date.parse(`${changed}T00:00:00Z`);
      const dtd = Math.round(ms / 86_400_000);
      if (Number.isFinite(dtd) && dtd >= 0) return { ...day, holdDtd: dtd, dtd };
    }
    return { ...day, holdDtd: fromSail?.holdDtd };
  });

  const stamped = { ...series, days: daysWithDtd };
  return attachPeerPriorsToDays(stamped, historicByDtd, mergeMr02Params(params));
}

/**
 * Enrich every series in a sail window for MR02 compare.
 */
export function enrichSailSeriesForMr02(seriesList = [], params = {}) {
  const list = (seriesList || []).filter(Boolean);
  return list.map((series) => enrichSeriesWithMr02Peers(series, list, params));
}
