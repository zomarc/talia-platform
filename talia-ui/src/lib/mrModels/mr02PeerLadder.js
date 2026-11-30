/**
 * MR02 peer-match ladder — D006 Step A/B (guest-grain proxy).
 *
 * Functional Celestyal ladder L1→L9 (MSh V2 shape + open-status / L9 terminal so
 * guest-grain path data can still yield a sensible prior %). Historic rate at a
 * DTD observation = finalNamed / requestedAtHold (guest proxy). Cabin Phase 2 later.
 */

import { mergeMr02Params } from './mr02Params.js';

/** DTD bands 1–11 (spec). */
export const DTD_BANDS = Object.freeze([
  { band: 1, min: 0, max: 29 },
  { band: 2, min: 30, max: 59 },
  { band: 3, min: 60, max: 89 },
  { band: 4, min: 90, max: 119 },
  { band: 5, min: 120, max: 149 },
  { band: 6, min: 150, max: 179 },
  { band: 7, min: 180, max: 269 },
  { band: 8, min: 270, max: 359 },
  { band: 9, min: 360, max: 539 },
  { band: 10, min: 540, max: 719 },
  { band: 11, min: 720, max: Infinity },
]);

/**
 * Departure period bands (spec). Month is 1–12; day used for Nov 16 / Nov 15 boundaries.
 * Band 1: 16 Nov – end Feb; 2: Mar–Apr; 3: May–Jun; 4: Jul–Aug; 5: Sep–15 Nov.
 */
export function departurePeriodBand(sailDate) {
  const key = String(sailDate || '').slice(0, 10);
  const m = key.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month === 12 || month === 1 || month === 2) return 1;
  if (month === 11 && day >= 16) return 1;
  if (month === 3 || month === 4) return 2;
  if (month === 5 || month === 6) return 3;
  if (month === 7 || month === 8) return 4;
  if (month === 9 || month === 10) return 5;
  if (month === 11 && day <= 15) return 5;
  return null;
}

/** Group size bands 1–6 — allocated cabins (or guest-proxy size when cabins missing). */
export const SIZE_BANDS = Object.freeze([
  { band: 1, min: 0, max: 8 },
  { band: 2, min: 9, max: 20 },
  { band: 3, min: 21, max: 40 },
  { band: 4, min: 41, max: 80 },
  { band: 5, min: 81, max: 120 },
  { band: 6, min: 121, max: Infinity },
]);

export function dtdBand(dtd) {
  const n = Number(dtd);
  if (!Number.isFinite(n) || n < 0) return null;
  const hit = DTD_BANDS.find((b) => n >= b.min && n <= b.max);
  return hit ? hit.band : null;
}

export function sizeBand(size) {
  const n = Number(size);
  if (!Number.isFinite(n) || n < 0) return null;
  const hit = SIZE_BANDS.find((b) => n >= b.min && n <= b.max);
  return hit ? hit.band : null;
}

const norm = (v) => {
  if (v == null || v === '') return null;
  return String(v).trim().toUpperCase();
};

const normLoose = (v) => {
  if (v == null || v === '') return null;
  return String(v).trim();
};

/**
 * Derive matching keys for a target hold / new group.
 * @param {object} target
 */
export function deriveMatchKeys(target = {}) {
  const sailDate = String(target.sailDate || target.sail_date_from || '').slice(0, 10);
  const size = Number(
    target.size
    ?? target.allocatedCabins
    ?? target.requestedCabins
    ?? target.requestedGuests
    ?? target.requested
    ?? 0
  );
  const dtd = Number(target.dtd);
  return {
    accountId: norm(target.accountId ?? target.agency_id ?? target.agencyId),
    market: norm(target.market),
    bookingType: norm(target.bookingType ?? target.booking_type) || 'GROUP',
    groupType: norm(target.groupType ?? target.group_type),
    product: normLoose(target.product ?? target.productCode ?? target.itinerary),
    departureMonth: sailDate ? Number(sailDate.slice(5, 7)) : null,
    departurePeriod: departurePeriodBand(sailDate),
    exactSize: Number.isFinite(size) ? Math.round(size) : null,
    sizeBand: sizeBand(size),
    status: norm(target.status ?? target.res_status) || 'OF',
    dtdBand: Number.isFinite(dtd) ? dtdBand(dtd) : null,
    sailDate,
  };
}

/**
 * Product kinship for Level 5 (Celestyal notes): 3↔4 night; Heavenly↔Idyllic, etc.
 * Guest proxy: match when products equal OR both missing; optional kinship map.
 */
export function productsCompatible(a, b, kinshipPairs = []) {
  const left = normLoose(a);
  const right = normLoose(b);
  if (!left || !right) return !left && !right ? true : Boolean(left) === Boolean(right);
  if (left.toUpperCase() === right.toUpperCase()) return true;
  const L = left.toUpperCase();
  const R = right.toUpperCase();
  for (const [x, y] of kinshipPairs) {
    const X = String(x).toUpperCase();
    const Y = String(y).toUpperCase();
    if ((L === X && R === Y) || (L === Y && R === X)) return true;
  }
  // Duration kinship: iconic 3/4 night style labels
  const nightA = L.match(/(\d+)\s*-?\s*NIGHT/);
  const nightB = R.match(/(\d+)\s*-?\s*NIGHT/);
  if (nightA && nightB) {
    const na = Number(nightA[1]);
    const nb = Number(nightB[1]);
    if ((na === 3 || na === 4) && (nb === 3 || nb === 4)) return true;
  }
  return false;
}

const LEVEL_DEFS = Object.freeze([
  { level: 1, label: 'Full match' },
  { level: 2, label: 'Broaden month → departure period' },
  { level: 3, label: 'Broaden size → size band' },
  { level: 4, label: 'Remove market' },
  { level: 5, label: 'Remove / kin product' },
  { level: 6, label: 'Remove size · open status family' },
  { level: 7, label: 'Remove group type · open status family' },
  { level: 8, label: 'Remove account (peer restart)' },
  { level: 9, label: 'Functional DTD peers (any status/season)' },
]);

/** Active selling statuses for L6+ — QT/quotes excluded (demand signal, not prior peers). */
export const OPEN_STATUS_FAMILY = Object.freeze([
  'OF', 'BK', 'OPTION', 'WL', 'WAITLIST', 'WAIT',
]);

/**
 * Status gate for the functional Celestyal ladder.
 * - strict: exact match (L1–L5, written spec)
 * - open: any open-book status family (L6–L8) — needed with guest-grain path data
 * - any: no status filter (L9 terminal)
 */
export function statusCompatible(targetStatus, peerStatus, mode = 'strict') {
  const t = norm(targetStatus);
  const p = norm(peerStatus);
  if (!t || !p) return true;
  if (t === p) return true;
  if (mode === 'any') return true;
  if (mode === 'open') {
    return OPEN_STATUS_FAMILY.includes(t) && OPEN_STATUS_FAMILY.includes(p);
  }
  return false;
}

/**
 * Does peer observation match target at the given fallback level?
 *
 * Functional Celestyal ladder (guest-grain):
 * - L1–L5: written intent — booking type, exact status, DTD band fixed
 * - L6–L8: relax status to open-book family (OF/BK/QT/…) so priors exist when
 *   path-summary status ≠ status-at-DTD
 * - L8 broaden drops season/size/product; L9 is DTD-band + booking-type only
 */
export function peerMatchesLevel(targetKeys, peer, level, { kinshipPairs = [], broaden = 0 } = {}) {
  const t = targetKeys;
  const p = {
    accountId: norm(peer.accountId ?? peer.agency_id),
    market: norm(peer.market),
    bookingType: norm(peer.bookingType ?? peer.booking_type) || 'GROUP',
    groupType: norm(peer.groupType ?? peer.group_type),
    product: normLoose(peer.product),
    departureMonth: peer.departureMonth ?? (peer.sailDate ? Number(String(peer.sailDate).slice(5, 7)) : null),
    departurePeriod: peer.departurePeriod ?? departurePeriodBand(peer.sailDate),
    exactSize: peer.exactSize ?? peer.size ?? peer.requestedGuests ?? peer.requestedCabins,
    sizeBand: peer.sizeBand ?? sizeBand(peer.exactSize ?? peer.size ?? peer.requestedGuests),
    status: norm(peer.status) || 'OF',
    dtdBand: peer.dtdBand ?? dtdBand(peer.dtd),
  };

  // Always keep booking type + DTD band (core of the D006 DTD peer idea)
  if (t.bookingType && p.bookingType && t.bookingType !== p.bookingType) return false;
  if (t.dtdBand != null && p.dtdBand != null && t.dtdBand !== p.dtdBand) return false;

  const statusMode = level <= 5 ? 'strict' : (level >= 9 ? 'any' : 'open');
  if (!statusCompatible(t.status, p.status, statusMode)) return false;

  // Level 9 — functional terminal: same DTD band + booking type only
  if (level >= 9) return true;

  const requireAccount = level < 8;
  const requireMarket = level <= 3;
  const requireProduct = level <= 4;
  const requireGroupType = level <= 6;
  const useExactMonth = level === 1;
  const usePeriodMonth = level >= 2 && level <= 7;
  const useExactSize = level === 1 || level === 2;
  const useSizeBand = level === 3 || level === 4 || level === 5;

  if (requireAccount && t.accountId && p.accountId && t.accountId !== p.accountId) return false;

  if (level === 8 && broaden === 0) {
    if (t.market && p.market && t.market !== p.market) return false;
    if (t.groupType && p.groupType && t.groupType !== p.groupType) return false;
    if (t.product && p.product && !productsCompatible(t.product, p.product, kinshipPairs)) return false;
    if (t.departureMonth != null && p.departureMonth != null && t.departureMonth !== p.departureMonth) return false;
    if (t.exactSize != null && p.exactSize != null && Math.round(t.exactSize) !== Math.round(p.exactSize)) return false;
    return true;
  }
  if (level === 8 && broaden > 0) {
    // Progressive broaden after account removal
    if (broaden < 4 && t.market && p.market && t.market !== p.market) return false;
    if (broaden < 5 && t.product && p.product && !productsCompatible(t.product, p.product, kinshipPairs)) return false;
    if (broaden < 7 && t.groupType && p.groupType && t.groupType !== p.groupType) return false;
    if (broaden <= 2) {
      if (t.departurePeriod != null && p.departurePeriod != null && t.departurePeriod !== p.departurePeriod) return false;
    }
    if (broaden === 1) {
      if (t.exactSize != null && p.exactSize != null && Math.round(t.exactSize) !== Math.round(p.exactSize)) return false;
    } else if (broaden === 2 || broaden === 3) {
      if (t.sizeBand != null && p.sizeBand != null && t.sizeBand !== p.sizeBand) return false;
    }
    // broaden >= 4: drop season; broaden >= 5: drop size; broaden 6: open family only
    return true;
  }

  if (requireMarket && t.market && p.market && t.market !== p.market) return false;
  if (requireGroupType && t.groupType && p.groupType && t.groupType !== p.groupType) return false;
  if (requireGroupType && t.groupType && !p.groupType) return false;

  if (requireProduct) {
    if (t.product && p.product && !productsCompatible(t.product, p.product, kinshipPairs)) return false;
    if (t.product && !p.product) return false;
  }

  if (useExactMonth) {
    if (t.departureMonth != null && p.departureMonth != null && t.departureMonth !== p.departureMonth) return false;
  } else if (usePeriodMonth) {
    if (t.departurePeriod != null && p.departurePeriod != null && t.departurePeriod !== p.departurePeriod) return false;
  }

  if (useExactSize) {
    if (t.exactSize != null && p.exactSize != null && Math.round(t.exactSize) !== Math.round(p.exactSize)) return false;
  } else if (useSizeBand) {
    if (t.sizeBand != null && p.sizeBand != null && t.sizeBand !== p.sizeBand) return false;
  }

  return true;
}

/**
 * Volume × recency weighted materialisation rate.
 * Each peer: { id, sailDate, volume, rate, finalNamed, requestedAtHold }
 */
export function weightedPeerRate(peers, params = {}, asOfDate = null) {
  const p = mergeMr02Params(params);
  const weights = p.recencyWeights;
  const asOf = asOfDate ? String(asOfDate).slice(0, 10) : null;
  const asOfMs = asOf ? Date.parse(`${asOf}T00:00:00Z`) : Date.now();

  const scored = [];
  for (const peer of peers || []) {
    let rate = peer.rate;
    if (rate == null && peer.requestedAtHold > 0) {
      rate = Number(peer.finalNamed) / Number(peer.requestedAtHold);
    }
    if (!Number.isFinite(rate) || rate < 0) continue;
    rate = Math.min(1, Math.max(0, rate));
    const volume = Math.max(0, Number(peer.volume ?? peer.requestedAtHold ?? peer.exactSize) || 0);
    if (volume <= 0) continue;

    const sail = String(peer.sailDate || '').slice(0, 10);
    const sailMs = sail ? Date.parse(`${sail}T00:00:00Z`) : NaN;
    let bucket = 0; // oldest
    if (Number.isFinite(sailMs)) {
      const monthsAgo = (asOfMs - sailMs) / (1000 * 60 * 60 * 24 * 30.4375);
      if (monthsAgo <= 12) bucket = 2;
      else if (monthsAgo <= 24) bucket = 1;
      else bucket = 0;
    }
    const recency = weights[bucket] ?? weights[0];
    scored.push({
      id: peer.id ?? peer.groupId,
      rate,
      volume,
      recency,
      rawWeight: volume * recency,
      sailDate: sail,
      bucket,
    });
  }

  const totalVolRec = scored.reduce((s, row) => s + row.rawWeight, 0);
  if (!scored.length || totalVolRec <= 0) {
    return { rate: null, peers: [], weightsExplain: [] };
  }

  // Combine volume weight with recency (spec example: volume share × recency overlay)
  const volTotal = scored.reduce((s, row) => s + row.volume, 0);
  const withCombined = scored.map((row) => {
    const volShare = row.volume / volTotal;
    const combined = volShare * row.recency;
    return { ...row, volShare, combined };
  });
  const combTotal = withCombined.reduce((s, row) => s + row.combined, 0);
  const normalized = withCombined.map((row) => ({
    ...row,
    weight: combTotal > 0 ? row.combined / combTotal : 0,
  }));
  const rate = normalized.reduce((s, row) => s + row.rate * row.weight, 0);

  const clamped = Math.min(1, Math.max(0, rate));
  const positiveCount = normalized.filter((row) => row.rate > 0).length;
  // All-zero / cancel-dominated sets are not a usable initial Prior PR%
  const zeroOutcomeCollapse = clamped < 0.005 && positiveCount === 0 && normalized.length > 0;

  return {
    rate: clamped,
    peers: normalized,
    zeroOutcomeCollapse,
    weightsExplain: normalized.map((row) => ({
      id: row.id,
      rate: row.rate,
      volume: row.volume,
      recencyBucket: row.bucket,
      weight: row.weight,
    })),
  };
}

/** Accept a weighted match only when rate is usable as an initial Prior PR%. */
function acceptWeightedMatch(weighted, matched, level, label, reasons, keys, p, extras = {}) {
  if (weighted.zeroOutcomeCollapse) {
    reasons.push(
      `Level ${level} · ${label}: ${matched.length} IDs but all zero-outcome — continue (not a usable Prior PR%)`
    );
    return null;
  }
  if (weighted.rate == null || !Number.isFinite(weighted.rate)) {
    reasons.push(`Level ${level} · ${label}: ${matched.length} IDs but no weighted rate — continue`);
    return null;
  }
  reasons.push(
    `Level ${level} · ${label}: ${matched.length} unique IDs (≥ ${p.minSample})`
  );
  return {
    rate: weighted.rate,
    matchLevel: level,
    matchLabel: label,
    sampleSize: matched.length,
    peerIds: weighted.peers.map((row) => row.id),
    weightsExplain: weighted.weightsExplain,
    reasons,
    keys,
    grain: p.grain,
    insufficient: false,
    ...extras,
  };
}

/**
 * Run fallback ladder L1→L8 until minSample unique IDs.
 * @param {object} target hold / new group attrs (+ dtd, sailDate, …)
 * @param {object[]} peerPool historic observations (one row per group×DTD snapshot; unique by id)
 * @param {object} [params]
 */
export function resolvePeerPrior(target, peerPool = [], params = {}) {
  const p = mergeMr02Params(params);
  const keys = deriveMatchKeys(target);
  const reasons = [];
  const asOfDate = target.asOfDate || target.as_of || null;

  if (!keys.dtdBand) {
    reasons.push('DTD band unknown — cannot match peers');
  }

  const kinshipPairs = params.kinshipPairs || [];
  const pool = Array.isArray(peerPool) ? peerPool : [];

  const tryLevel = (level, broaden = 0) => {
    const matched = [];
    const seen = new Set();
    for (const peer of pool) {
      const id = String(peer.id ?? peer.groupId ?? '');
      if (!id || seen.has(id)) continue;
      // Exclude self
      if (target.groupId && String(target.groupId) === id) continue;
      if (!peerMatchesLevel(keys, peer, level, { kinshipPairs, broaden })) continue;
      seen.add(id);
      matched.push(peer);
    }
    return matched;
  };

  for (let level = 1; level <= 7; level += 1) {
    const matched = tryLevel(level);
    const def = LEVEL_DEFS[level - 1];
    if (matched.length >= p.minSample) {
      const weighted = weightedPeerRate(matched, p, asOfDate);
      const accepted = acceptWeightedMatch(weighted, matched, level, def.label, reasons, keys, p);
      if (accepted) return accepted;
      continue;
    }
    reasons.push(
      `Level ${level} · ${def.label}: ${matched.length} IDs (< ${p.minSample}) → continue`
    );
  }

  // Level 8 peer restart + progressive broaden
  for (let broaden = 0; broaden <= 6; broaden += 1) {
    const matched = tryLevel(8, broaden);
    const label = broaden === 0
      ? 'Remove account (peer restart)'
      : `Remove account + broaden ${broaden}`;
    if (matched.length >= p.minSample) {
      const weighted = weightedPeerRate(matched, p, asOfDate);
      const accepted = acceptWeightedMatch(
        weighted, matched, 8, label, reasons, keys, p, { broaden }
      );
      if (accepted) return accepted;
      continue;
    }
    reasons.push(`Level 8 broaden ${broaden}: ${matched.length} IDs (< ${p.minSample}) → continue`);
  }

  // Level 9 — functional terminal: same DTD band + booking type (any status/season)
  {
    const matched = tryLevel(9);
    const def = LEVEL_DEFS[8];
    if (matched.length >= p.minSample) {
      const weighted = weightedPeerRate(matched, p, asOfDate);
      const accepted = acceptWeightedMatch(
        weighted, matched, 9, def.label, reasons, keys, p, { functional: true }
      );
      if (accepted) {
        reasons[reasons.length - 1] = `${reasons[reasons.length - 1]} — functional prior`;
        return accepted;
      }
    } else {
      reasons.push(
        `Level 9 · ${def.label}: ${matched.length} IDs (< ${p.minSample}) — no DTD-band peers`
      );
    }
  }

  reasons.push('No usable peer prior (sample or zero-outcome) — provisional fallback prior');
  return {
    rate: null,
    matchLevel: null,
    matchLabel: null,
    sampleSize: 0,
    peerIds: [],
    weightsExplain: [],
    reasons,
    keys,
    grain: p.grain,
    insufficient: true,
  };
}

export { LEVEL_DEFS };
