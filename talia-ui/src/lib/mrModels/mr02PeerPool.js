/**
 * Build historic peer observations for MR02 from Retrospect / path-style group rows.
 * Guest-grain proxy: rate = finalNamedGuests / requestedGuestsAtHold.
 *
 * One unique group ID per DTD observation — callers should pass the as-of hold
 * for the DTD being scored (not every change day).
 */

import {
  dtdBand,
  departurePeriodBand,
  sizeBand,
  resolvePeerPrior,
} from './mr02PeerLadder.js';
import { mergeMr02Params } from './mr02Params.js';

/**
 * Normalize a sailed historic group hold into a peer observation.
 * @param {object} row
 * @param {{ dtd?: number }} [opts]
 */
export function observationFromHistoricHold(row = {}, opts = {}) {
  const groupId = String(row.groupId ?? row.group_id ?? row.id ?? '').trim();
  if (!groupId) return null;

  // Already-normalized peer observation (from peerHoldsAtDtd / prior build).
  if (row.requestedAtHold != null && row.rate != null && row.dtdBand != null) {
    return {
      ...row,
      id: groupId,
      groupId,
    };
  }

  const requestedAtHold = Math.round(
    Number(
      row.requestedAtHold
      ?? row.requestedGuests
      ?? row.requested_pax
      ?? row.requested
      ?? 0
    ) || 0
  );
  const finalNamed = Math.round(
    Number(
      row.finalNamed
      ?? row.finalNamedGuests
      ?? row.final_named_guests
      ?? row.outcomeNamed
      ?? row.namedGuests
      ?? 0
    ) || 0
  );
  // Cancelled / zero-production still count (rate 0) when requested > 0
  if (requestedAtHold <= 0) return null;

  const status = String(row.status || row.res_status || '').trim().toUpperCase();
  const sailDate = String(row.sailDateFrom || row.sail_date_from || row.sailDate || '').slice(0, 10);
  const dtd = Number(opts.dtd ?? row.dtd ?? row.holdDtd);
  if (!Number.isFinite(dtd) || dtd < 0) return null;

  // Guest-grain: band on requested guests; cabins only when guest count missing
  const size = Math.round(
    Number(
      row.exactSize
      ?? row.requestedGuests
      ?? row.requested_pax
      ?? row.requestedAtHold
      ?? row.requestedCabins
      ?? row.requested_cabins
      ?? requestedAtHold
    ) || requestedAtHold
  );
  const rate = row.rate != null && Number.isFinite(Number(row.rate))
    ? Math.min(1, Math.max(0, Number(row.rate)))
    : Math.min(1, Math.max(0, finalNamed / requestedAtHold));

  return {
    id: groupId,
    groupId,
    accountId: row.agencyId ?? row.agency_id ?? row.accountId ?? null,
    market: row.market ?? null,
    bookingType: row.bookingType ?? row.booking_type ?? 'GROUP',
    groupType: row.groupType ?? row.group_type ?? null,
    product: row.product ?? row.itinerary ?? row.productCode ?? null,
    sailDate,
    departureMonth: sailDate ? Number(sailDate.slice(5, 7)) : null,
    departurePeriod: departurePeriodBand(sailDate),
    exactSize: size,
    sizeBand: sizeBand(size),
    status: status || 'OF',
    dtd,
    dtdBand: dtdBand(dtd),
    requestedAtHold,
    finalNamed,
    volume: Number(row.volume) || requestedAtHold,
    rate,
  };
}

/**
 * Filter pool to trailing historyMonths from asOfDate (or sail dates before target).
 */
export function filterPeerPoolByHistory(pool, {
  asOfDate = null,
  historyMonths = 36,
  excludeGroupId = null,
} = {}) {
  const asOf = asOfDate ? String(asOfDate).slice(0, 10) : null;
  const asOfMs = asOf ? Date.parse(`${asOf}T00:00:00Z`) : Date.now();
  const windowMs = historyMonths * 30.4375 * 24 * 60 * 60 * 1000;
  const exclude = excludeGroupId != null ? String(excludeGroupId) : null;

  return (pool || []).filter((peer) => {
    if (!peer) return false;
    if (exclude && String(peer.id) === exclude) return false;
    const sail = String(peer.sailDate || '').slice(0, 10);
    if (!sail) return true;
    const sailMs = Date.parse(`${sail}T00:00:00Z`);
    if (!Number.isFinite(sailMs)) return true;
    if (sailMs > asOfMs) return false;
    return (asOfMs - sailMs) <= windowMs;
  });
}

/**
 * Build peer pool from an array of historic holds at a shared DTD checkpoint.
 * Dedupes by group id (first wins — callers should pass one obs per id).
 */
export function buildPeerPool(holds = [], opts = {}) {
  const byId = new Map();
  for (const row of holds) {
    const obs = observationFromHistoricHold(row, opts);
    if (!obs) continue;
    if (!byId.has(obs.id)) byId.set(obs.id, obs);
  }
  return [...byId.values()];
}

/**
 * Resolve MR02 peer prior for a target using a historic hold list at the same DTD.
 */
export function peerPriorForHold(target, historicHolds = [], params = {}) {
  const p = mergeMr02Params(params);
  const dtd = Number(target.dtd);
  const pool = filterPeerPoolByHistory(
    buildPeerPool(historicHolds, { dtd }),
    {
      asOfDate: target.asOfDate || target.sailDate || target.sail_date_from,
      historyMonths: p.historyMonths,
      excludeGroupId: target.groupId || target.group_id,
    }
  );
  return resolvePeerPrior(target, pool, p);
}

/**
 * Attach peerPrior onto path days for MR02 rescoring.
 * `historicByDtd` is Map|object: dtd → array of peer holds (other groups).
 */
export function attachPeerPriorsToDays(series, historicByDtd = {}, params = {}) {
  if (!series) return null;
  const getPool = (dtd) => {
    if (historicByDtd instanceof Map) return historicByDtd.get(dtd) || [];
    return historicByDtd[dtd] || historicByDtd[String(dtd)] || [];
  };
  const days = (series.days || []).map((day) => {
    const dtd = Number(day.holdDtd ?? day.dtd);
    const target = {
      groupId: series.groupId || series.group_id,
      agency_id: series.agencyId || series.agency_id,
      market: series.market,
      bookingType: series.bookingType,
      groupType: series.groupType,
      product: series.product,
      sailDate: series.sailDateFrom || series.sail_date_from,
      status: day.status,
      dtd: Number.isFinite(dtd) ? dtd : undefined,
      requested: day.requestedGuests,
      size: day.requestedGuests,
      asOfDate: day.changedDate || day.asOfDate,
    };
    if (!Number.isFinite(target.dtd)) {
      return { ...day, peerPrior: null };
    }
    const resolved = peerPriorForHold(target, getPool(target.dtd), params);
    return {
      ...day,
      peerPrior: resolved.rate,
      peerMatchLevel: resolved.matchLevel,
      peerSampleSize: resolved.sampleSize,
      peerMatchLabel: resolved.matchLabel,
      peerReasons: resolved.reasons,
      peerIds: resolved.peerIds,
    };
  });
  return { ...series, days };
}
