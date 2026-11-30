/**
 * MR02 Peer Match panel — target derivation, candidate ranking, band display helpers.
 */

import {
  DTD_BANDS,
  SIZE_BANDS,
  deriveMatchKeys,
  dtdBand,
  departurePeriodBand,
  sizeBand,
  resolvePeerPrior,
  observationFromHistoricHold,
  filterPeerPoolByHistory,
  scoreWithModel,
  MR02_ID,
  mergeMr02Params,
  assessReviewPriority,
} from './mrModels/index.js';
import { asOfAtDtd, daysBetween } from './mrRetrospect.js';
import { DEFAULT_DTD_STEPS } from './dtdHorizon.js';

export const PEER_CANDIDATE_CAP = 40;

/** Quotes are a demand signal — not usable peers for a materialisation Prior PR%. */
export const PRIOR_EXCLUDED_STATUSES = Object.freeze([
  'QT', 'QUOTE', 'QUOT',
]);

export function isPriorExcludedStatus(status) {
  const code = String(status || '').split(/[:\s]/)[0].trim().toUpperCase();
  return PRIOR_EXCLUDED_STATUSES.includes(code);
}

/** Observation DTD presets for historic backtest / what-if — shared ~3y ladder. */
export const DTD_PRESETS = DEFAULT_DTD_STEPS;

export const DEPARTURE_PERIOD_LABELS = Object.freeze([
  { band: 1, label: '16 Nov – end Feb' },
  { band: 2, label: 'March – April' },
  { band: 3, label: 'May – June' },
  { band: 4, label: 'July – August' },
  { band: 5, label: 'September – 15 November' },
]);

const todayKey = () => new Date().toISOString().slice(0, 10);

/**
 * Trailing history window for peer universe (YYYY-MM-DD).
 * `asOf` should be the observation date (today for open groups, sail−DTD for historic).
 */
export function trailingHistoryWindow(months = 36, asOf = null) {
  const asOfKey = String(asOf || todayKey()).slice(0, 10);
  const ms = Date.parse(`${asOfKey}T00:00:00Z`);
  if (!Number.isFinite(ms)) return { dateFrom: null, dateTo: asOfKey };
  const from = new Date(ms - months * 30.4375 * 24 * 60 * 60 * 1000);
  const y = from.getUTCFullYear();
  const m = String(from.getUTCMonth() + 1).padStart(2, '0');
  const d = String(from.getUTCDate()).padStart(2, '0');
  return { dateFrom: `${y}-${m}-${d}`, dateTo: asOfKey };
}

/**
 * Resolve observation DTD / as-of for open vs sailed sailings.
 * - Future: DTD = days from today to sail (or override if still before sail).
 * - Historic: must pick a checkpoint DTD; as-of = sail − DTD.
 */
export function resolveObservationContext(sailDate, {
  dtdOverride = null,
  today = null,
  defaultHistoricDtd = 90,
} = {}) {
  const sail = String(sailDate || '').slice(0, 10);
  const todayKeyResolved = String(today || todayKey()).slice(0, 10);
  if (!sail) {
    return {
      sailed: false,
      dtd: null,
      asOfDate: todayKeyResolved,
      mode: 'unknown',
    };
  }
  const daysToSail = daysBetween(todayKeyResolved, sail);
  const sailed = !(Number.isFinite(daysToSail) && daysToSail > 0);

  const overrideProvided = dtdOverride != null && dtdOverride !== ''
    && Number.isFinite(Number(dtdOverride));

  if (!sailed) {
    const dtd = overrideProvided
      ? Math.min(Math.max(0, Number(dtdOverride)), daysToSail)
      : daysToSail;
    return {
      sailed: false,
      dtd,
      asOfDate: todayKeyResolved,
      mode: 'forward',
      daysToSail,
    };
  }

  const raw = overrideProvided ? Number(dtdOverride) : defaultHistoricDtd;
  const dtd = Math.max(0, Math.round(raw));
  const asOfDate = addDaysLocal(sail, -dtd) || sail;
  return {
    sailed: true,
    dtd,
    asOfDate,
    mode: 'historic',
    daysToSail: daysToSail == null ? null : daysToSail,
  };
}

function addDaysLocal(dateValue, deltaDays) {
  const key = String(dateValue || '').slice(0, 10);
  const ms = Date.parse(`${key}T00:00:00Z`);
  if (!Number.isFinite(ms) || !Number.isFinite(deltaDays)) return '';
  const next = new Date(ms + deltaDays * 86_400_000);
  const y = next.getUTCFullYear();
  const m = String(next.getUTCMonth() + 1).padStart(2, '0');
  const d = String(next.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Build MR02 target attrs from a Groups Explorer row (+ optional overrides).
 */
export function targetFromGroupRow(row = {}, opts = {}) {
  const sailDate = String(opts.sailDate || row.sail_date_from || '').slice(0, 10);
  const observation = resolveObservationContext(sailDate, {
    dtdOverride: opts.dtd,
    today: opts.today,
    defaultHistoricDtd: opts.defaultHistoricDtd ?? 90,
  });
  const asOfDate = String(opts.asOfDate || observation.asOfDate || todayKey()).slice(0, 10);
  const dtd = observation.dtd;
  const requested = Math.round(Number(row.requested_pax ?? row.requestedGuests) || 0);
  const named = Math.round(Number(row.reserved_pax ?? row.namedGuests) || 0);
  const cabins = Math.round(Number(row.requested_cabins) || 0);
  // Guest-grain proxy: size bands use requested guests until cabin blocked@DTD lands
  const size = requested > 0 ? requested : (cabins || requested);
  const statusMix = String(row.status_mix || row.status || 'OF');
  const status = String(opts.status || statusMix.split(/[:\s]/)[0] || 'OF').trim().toUpperCase();

  return {
    groupId: String(row.group_id || row.groupId || '').trim(),
    accountId: row.agency_id || row.agencyId || null,
    agencyName: row.agency_name || null,
    market: row.market || opts.market || null,
    bookingType: row.bookingType || 'GROUP',
    groupType: row.groupType || null,
    product: row.product || opts.product || null,
    sailDate,
    sailCode: row.sail_code || opts.sailCode || null,
    shipCode: row.ship_code || opts.shipCode || null,
    status,
    dtd: Number.isFinite(dtd) && dtd >= 0 ? dtd : null,
    size,
    requestedCabins: cabins || null,
    requested,
    named,
    sourceMr: row.source_mr ?? row.sourceMr ?? null,
    asOfDate,
    sailed: observation.sailed,
    mode: observation.mode,
  };
}

/**
 * Build target from a historic path group row when live book is unavailable.
 */
export function targetFromPathGroup(group = {}, opts = {}) {
  return targetFromGroupRow({
    group_id: group.groupId,
    agency_id: group.agencyId || group.agency_id,
    market: group.market,
    sail_date_from: group.sailDateFrom,
    sail_code: group.sailCode,
    ship_code: group.shipCode,
    status_mix: group.status || group.currentStatus,
    requested_pax: group.requestedGuests,
    reserved_pax: group.namedGuests,
    source_mr: group.sourceMr,
  }, opts);
}

/**
 * Rank historic path groups as peer candidates for a target.
 * Prefer groups with a real final named outcome — QT/zero-named overquotes cannot
 * seed a usable Prior PR%. Diversify account/market/status after that.
 */
export function rankPeerCandidates(pathGroups = [], target = {}, cap = PEER_CANDIDATE_CAP) {
  const exclude = String(target.groupId || '');
  const account = String(target.accountId || '').toUpperCase();
  const market = String(target.market || '').toUpperCase();
  const status = String(target.status || '').toUpperCase();
  const limit = Math.max(1, cap);

  const targetSize = Number(target.size ?? target.requested) || 0;
  const scored = (pathGroups || [])
    .filter((g) => {
      if (!g || String(g.groupId) === exclude || g.cancelled) return false;
      // QT/quotes: demand indicator only — never seed Prior PR%
      const st = g.status || g.currentStatus || '';
      if (isPriorExcludedStatus(st)) return false;
      return true;
    })
    .map((g) => {
      let score = 0;
      const gAccount = String(g.agencyId || g.agency_id || '').toUpperCase();
      const gMarket = String(g.market || '').toUpperCase();
      const gStatus = String(g.status || g.currentStatus || '').split(/[:\s]/)[0].toUpperCase();
      const gSize = Number(g.requestedGuests) || 0;
      const finalNamed = Math.round(Number(
        g.finalNamedGuests ?? g.finalNamed ?? g.namedGuests
      ) || 0);
      // Materialised outcome is required for a usable peer prior rate
      if (finalNamed > 0) score += 200;
      else score -= 100;
      if (account && gAccount === account) score += 100;
      if (market && gMarket === market) score += 40;
      // Soft preference only — path status ≠ status-at-DTD; do not starve OF peers for BK targets
      if (status && gStatus === status) score += 12;
      if (targetSize > 0 && gSize > 0) {
        const sizeBandMatch = sizeBand(targetSize) != null && sizeBand(targetSize) === sizeBand(gSize);
        if (sizeBandMatch) score += 15;
        const sizeGap = Math.abs(gSize - targetSize);
        score += Math.max(0, 10 - Math.min(10, Math.round(sizeGap / 5)));
      }
      if (gSize > 0) score += 1;
      return { group: g, score, gAccount, gMarket, gStatus, finalNamed };
    })
    .sort((a, b) => (
      b.score - a.score
      || b.finalNamed - a.finalNamed
      || String(a.group.groupId).localeCompare(String(b.group.groupId))
    ));

  const total = scored.length;
  // Diversify only among materialised peers first; zero-outcome QT never fills the cap
  const materialised = scored.filter((row) => row.finalNamed > 0);
  const pool = materialised.length >= Math.min(4, limit) ? materialised : scored;
  const selected = [];
  const seenBucket = new Set();
  const leftovers = [];
  for (const row of pool) {
    const bucket = `${row.gAccount}|${row.gMarket}|${row.gStatus}`;
    if (!seenBucket.has(bucket)) {
      seenBucket.add(bucket);
      selected.push(row.group);
      if (selected.length >= limit) break;
    } else {
      leftovers.push(row.group);
    }
  }
  for (const g of leftovers) {
    if (selected.length >= limit) break;
    selected.push(g);
  }
  return { candidates: selected, totalCandidates: total, cappedTo: selected.length };
}

/**
 * Turn loaded path-day series into peer observations at the target DTD.
 */
export function buildPeerObservationsAtDtd(seriesList = [], dtd, agencyById = new Map()) {
  const holds = [];
  for (const series of seriesList || []) {
    if (!series) continue;
    const groupId = String(series.groupId || '');
    if (!groupId) continue;
    const sailDate = series.sailDateFrom || series.sail_date_from;
    const hold = asOfAtDtd(series.days, sailDate, dtd);
    if (!hold) continue;
    // Do not use QT-at-DTD holds as prior peers (demand only)
    if (isPriorExcludedStatus(hold.status)) continue;
    const lastNamed = [...(series.days || [])]
      .map((d) => Math.round(Number(d.namedGuests) || 0))
      .reduce((max, n) => Math.max(max, n), 0);
    const finalNamed = series.namedGuests ?? series.finalNamedGuests ?? lastNamed;
    const agencyId = series.agencyId || series.agency_id || null;
    const agency = agencyId ? agencyById.get(String(agencyId)) : null;
    const obs = observationFromHistoricHold({
      groupId,
      agency_id: agencyId,
      market: series.market || agency?.market || null,
      bookingType: series.bookingType || 'GROUP',
      groupType: series.groupType || null,
      product: series.product || null,
      sail_date_from: sailDate,
      status: hold.status,
      requestedGuests: hold.requestedGuests,
      finalNamedGuests: finalNamed,
      dtd: hold.dtd,
    }, { dtd: hold.dtd });
    if (obs) holds.push(obs);
  }
  return holds;
}

/**
 * Full resolve: ladder + MR02 score + review priority for the panel.
 */
export function resolvePeerMatchViewModel({
  target,
  peerHolds = [],
  params = {},
  candidateMeta = {},
} = {}) {
  const p = mergeMr02Params(params);
  const diagnosticReasons = [];
  if (!target) {
    diagnosticReasons.push('No target group selected.');
  } else if (target.dtd == null) {
    diagnosticReasons.push(
      'DTD is unknown — pick an observation DTD (historic sailings need a checkpoint such as 90).'
    );
  }
  if (candidateMeta?.totalCandidates === 0) {
    diagnosticReasons.push(
      'Peer universe has 0 sailed candidates in the date/ship window — check extract coverage and filters.'
    );
  } else if (candidateMeta?.cappedTo === 0 && candidateMeta?.totalCandidates > 0) {
    diagnosticReasons.push('Candidates were ranked but none were loaded for path days.');
  }

  if (!target || target.dtd == null) {
    return {
      keys: target ? deriveMatchKeys(target) : null,
      ladder: null,
      scored: null,
      priority: null,
      peerRows: [],
      bands: buildBandHighlight(target ? deriveMatchKeys(target) : null),
      candidateMeta,
      poolSize: 0,
      priorPr: null,
      forwardMr: null,
      ladderReasons: diagnosticReasons,
      dataGaps: [],
      ready: false,
      message: diagnosticReasons[0] || 'Select a group and observation DTD to run peer match.',
    };
  }

  const keys = deriveMatchKeys(target);
  const pool = filterPeerPoolByHistory(peerHolds, {
    asOfDate: target.asOfDate || target.sailDate,
    historyMonths: p.historyMonths,
    excludeGroupId: target.groupId,
  });
  if (!pool.length) {
    diagnosticReasons.push(
      `No peer observations at DTD ${target.dtd} from ${candidateMeta?.cappedTo || 0} loaded path series — cannot run ladder.`
    );
  } else {
    diagnosticReasons.push(
      `Peer pool: ${pool.length} observations at DTD ${target.dtd} (from ${candidateMeta?.cappedTo || pool.length} loaded series). Ladder may still fall through L1–L5 when path status ≠ status-at-DTD.`
    );
  }
  const ladder = resolvePeerPrior(target, pool, p);
  const scored = scoreWithModel(MR02_ID, {
    status: target.status,
    requested: target.requested,
    named: target.named,
    probability: target.sourceMr,
    groupId: target.groupId,
    agency_id: target.accountId,
    market: target.market,
    product: target.product,
    sailDate: target.sailDate,
    dtd: target.dtd,
    size: target.size,
    peerPrior: ladder.rate,
    peerMatchLevel: ladder.matchLevel,
    peerSampleSize: ladder.sampleSize,
    peerMatchLabel: ladder.matchLabel,
    peerReasons: ladder.reasons,
    peerIds: ladder.peerIds,
    weightsExplain: ladder.weightsExplain,
  }, p);

  const weightById = new Map(
    (ladder.weightsExplain || []).map((row) => [String(row.id), row])
  );
  const peerRows = (ladder.peerIds || []).map((id) => {
    const hold = pool.find((pRow) => String(pRow.id) === String(id)) || {};
    const w = weightById.get(String(id)) || {};
    return {
      groupId: id,
      sailDate: hold.sailDate || null,
      status: hold.status || null,
      size: hold.exactSize ?? hold.requestedAtHold ?? null,
      rate: w.rate ?? hold.rate ?? null,
      volume: w.volume ?? hold.volume ?? hold.requestedAtHold ?? null,
      recencyBucket: w.recencyBucket ?? null,
      weight: w.weight ?? null,
      accountId: hold.accountId || null,
      market: hold.market || null,
    };
  });

  const priorPr = ladder.rate != null && Number.isFinite(ladder.rate)
    ? ladder.rate
    : (scored.priorRate != null && Number.isFinite(scored.priorRate)
      ? scored.priorRate
      : scored.rate);
  const forwardMr = scored.rate;

  const priority = assessReviewPriority({
    recommendedRate: priorPr,
    sourceRate: target.sourceMr,
    unnamedAllocation: Math.max(0, (target.requested || 0) - (target.named || 0)),
    dtd: target.dtd,
    sampleSize: ladder.sampleSize,
    matchLevel: ladder.matchLevel,
  });

  const dataGaps = [];
  if (!target.groupType) dataGaps.push('group_type');
  if (!target.product) dataGaps.push('product');
  if (!target.market) dataGaps.push('market');

  const ladderReasons = [
    ...diagnosticReasons,
    ...(ladder.reasons || []),
  ];

  return {
    keys,
    ladder,
    scored,
    priority,
    peerRows,
    bands: buildBandHighlight(keys),
    candidateMeta,
    poolSize: pool.length,
    priorPr,
    forwardMr,
    ladderReasons,
    dataGaps,
    ready: true,
    message: ladder.insufficient
      ? 'No usable Prior PR% from the loaded candidate set (sample or zero-outcome). See ladder reasons — provisional prior may apply.'
      : (ladder.functional
        ? 'Functional Prior PR% (L9): DTD-band peers only — strict filters were too narrow for guest-grain path data.'
        : (ladder.matchLevel >= 6
          ? `Relaxed status match at L${ladder.matchLevel} (open-book family) — path summary status often differs from status-at-DTD.`
          : null)),
  };
}

export function buildBandHighlight(keys) {
  const dtd = keys?.dtdBand ?? null;
  const period = keys?.departurePeriod ?? null;
  const size = keys?.sizeBand ?? null;
  return {
    dtdBands: DTD_BANDS.map((b) => ({
      ...b,
      label: b.max === Infinity ? `${b.min}+` : `${b.min}–${b.max}`,
      active: dtd === b.band,
    })),
    departurePeriods: DEPARTURE_PERIOD_LABELS.map((b) => ({
      ...b,
      active: period === b.band,
    })),
    sizeBands: SIZE_BANDS.map((b) => ({
      ...b,
      label: b.max === Infinity ? `${b.min}+` : `${b.min}–${b.max}`,
      active: size === b.band,
    })),
    active: { dtdBand: dtd, departurePeriod: period, sizeBand: size },
  };
}

export {
  DTD_BANDS,
  SIZE_BANDS,
  dtdBand,
  departurePeriodBand,
  sizeBand,
  deriveMatchKeys,
};
