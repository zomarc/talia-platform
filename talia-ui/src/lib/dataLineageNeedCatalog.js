/**
 * Need catalog — client data-access recommendation for Celestyal data engineers.
 * What Talia needs (grain + preferred feed + frequency + reason + modelling priority).
 * Domains: first-wave sailing / live book / MR path, plus seeded capacity / booking / promo.
 * Not the full Celestyal estate — Have/Diff handle remapping of what we consume today.
 */

/**
 * temporal:
 * - current — live / dimensional value only
 * - point_in_time — as-of / history / snapshot required
 * - both — live book today and historic as-of for the same concept
 * - event — discrete change events over time
 *
 * frequency:
 * - live — near-real-time / same-day book for ops and forward models
 * - daily — batch warehouse refresh acceptable
 * - as_of_series — historic snapshots keyed by as-of / DTD / changed_date
 * - event — change events (event_date + type)
 * - on_demand — pull when rebuilding extracts / backtests
 *
 * modellingPriority: critical | high | standard
 * accuracyNeed: live_book | as_of_history | dimension | derived
 */

/** @typedef {{
 *   conceptId: string,
 *   domain: string,
 *   taliaName: string,
 *   aliases?: string[],
 *   required?: boolean,
 *   preferredSources?: string[],
 *   preferredTables?: string[],
 *   grain?: string,
 *   temporal?: 'current' | 'point_in_time' | 'both' | 'event',
 *   pointInTimeSource?: string | null,
 *   pointInTimeKey?: string | null,
 *   reason?: string,
 *   frequency?: 'live' | 'daily' | 'on_demand' | 'event' | 'as_of_series',
 *   frequencyNotes?: string,
 *   modellingPriority?: 'critical' | 'high' | 'standard',
 *   accuracyNeed?: 'live_book' | 'as_of_history' | 'dimension' | 'derived',
 *   notes?: string,
 *   wave?: 'first' | 'seed',
 * }} NeedConcept */

export const NEED_DOMAINS = Object.freeze([
  { id: 'sailing_identity', label: 'Sailing identity' },
  { id: 'live_book', label: 'Live book / groups' },
  { id: 'mr_path', label: 'MR path outcomes' },
  { id: 'capacity', label: 'Capacity / availability' },
  { id: 'booking_profile', label: 'Booking profile / events' },
  { id: 'promotion', label: 'Promotions' },
]);

export const TEMPORAL_MODES = Object.freeze([
  { id: 'current', label: 'Current' },
  { id: 'point_in_time', label: 'Point in time' },
  { id: 'both', label: 'Current + point in time' },
  { id: 'event', label: 'Event history' },
]);

export const TEMPORAL_MODE_LABEL = Object.freeze(
  Object.fromEntries(TEMPORAL_MODES.map((row) => [row.id, row.label]))
);

export const FREQUENCY_MODES = Object.freeze([
  { id: 'live', label: 'Live / same-day' },
  { id: 'daily', label: 'Daily batch' },
  { id: 'as_of_series', label: 'As-of series' },
  { id: 'event', label: 'Event stream' },
  { id: 'on_demand', label: 'On demand' },
]);

export const FREQUENCY_MODE_LABEL = Object.freeze(
  Object.fromEntries(FREQUENCY_MODES.map((row) => [row.id, row.label]))
);

export const MODELLING_PRIORITIES = Object.freeze([
  { id: 'critical', label: 'Critical' },
  { id: 'high', label: 'High' },
  { id: 'standard', label: 'Standard' },
]);

export const MODELLING_PRIORITY_LABEL = Object.freeze(
  Object.fromEntries(MODELLING_PRIORITIES.map((row) => [row.id, row.label]))
);

export const ACCURACY_NEEDS = Object.freeze([
  { id: 'live_book', label: 'Live book accuracy' },
  { id: 'as_of_history', label: 'As-of history accuracy' },
  { id: 'dimension', label: 'Dimensional / reference' },
  { id: 'derived', label: 'Derived in Talia' },
]);

export const ACCURACY_NEED_LABEL = Object.freeze(
  Object.fromEntries(ACCURACY_NEEDS.map((row) => [row.id, row.label]))
);

/** @type {NeedConcept[]} */
export const DATA_LINEAGE_NEED_CONCEPTS = Object.freeze([
  // —— Sailing identity (first wave) ——
  {
    conceptId: 'sailing.sail_code',
    domain: 'sailing_identity',
    taliaName: 'sail_code',
    aliases: ['Sail_Code', 'sailCode', 'voyage_code'],
    required: true,
    preferredSources: ['dwh.Dim_Master_Sail'],
    preferredTables: ['inventory_item', 'master_sail'],
    grain: 'sail_code (+ ship_code for inventory_item)',
    temporal: 'current',
    pointInTimeSource: null,
    pointInTimeKey: null,
    reason: 'Primary sailing identity key. All physical and selling joins resolve through inventory_item keyed by (sail_code, ship_code); Dim_Master_Sail is the validated Synapse feed into master_sail → inventory_item.',
    frequency: 'daily',
    frequencyNotes: 'Dimensional; refresh when sailing master changes. Not a high-churn fact.',
    modellingPriority: 'critical',
    accuracyNeed: 'dimension',
    notes: 'Canonical sailing identity resolves through inventory_item; master_sail is the Synapse feed.',
    wave: 'first',
  },
  {
    conceptId: 'sailing.reference_sail_code',
    domain: 'sailing_identity',
    taliaName: 'reference_sail_code',
    aliases: ['master_sail_code', 'referenceSailCode'],
    required: true,
    preferredSources: ['dwh.Dim_Master_Sail'],
    preferredTables: ['inventory_item', 'master_sail'],
    grain: 'voyage / master sailing',
    temporal: 'current',
    pointInTimeSource: null,
    pointInTimeKey: null,
    reason: 'Master voyage key linking segment sailings to the commercial voyage. Required for selection linking and for aggregating selling facts without double-counting physical berths across master + segments.',
    frequency: 'daily',
    frequencyNotes: 'Dimensional with sail master.',
    modellingPriority: 'critical',
    accuracyNeed: 'dimension',
    notes: 'Master voyage key; segments link via reference_sail_code.',
    wave: 'first',
  },
  {
    conceptId: 'sailing.ship_code',
    domain: 'sailing_identity',
    taliaName: 'ship_code',
    aliases: ['Ship_Code', 'shipCode', 'ship', 'Ship'],
    required: true,
    preferredSources: ['dwh.Dim_Ship', 'dwh.Dim_Master_Sail'],
    preferredTables: ['ship', 'inventory_item', 'master_sail'],
    grain: 'ship',
    temporal: 'current',
    pointInTimeSource: null,
    pointInTimeKey: null,
    reason: 'Ship scope for physical inventory, pressure, and ship-day models. Prefer Dim_Ship as system of record; sailing rows also carry ship_code for join convenience.',
    frequency: 'daily',
    frequencyNotes: 'Dimensional; ship master changes infrequently.',
    modellingPriority: 'critical',
    accuracyNeed: 'dimension',
    notes: 'Prefer Dim_Ship; sailing rows also carry ship_code.',
    wave: 'first',
  },
  {
    conceptId: 'sailing.sail_date_from',
    domain: 'sailing_identity',
    taliaName: 'sail_date_from',
    aliases: ['Sail_Date_From', 'sailDateFrom', 'sail_from_date', 'departure_date'],
    required: true,
    preferredSources: ['dwh.Dim_Master_Sail'],
    preferredTables: ['master_sail', 'inventory_item'],
    grain: 'sailing departure',
    temporal: 'current',
    pointInTimeSource: null,
    pointInTimeKey: null,
    reason: 'Departure date drives DTD / weeks-until-sailing axes, sailed cutoffs, and windowed extracts (holds, accuracy). Must be consistent with reservation sail_from_date (alias conflict to resolve upstream).',
    frequency: 'daily',
    frequencyNotes: 'Dimensional with sail master; schedule changes should propagate same day when possible.',
    modellingPriority: 'critical',
    accuracyNeed: 'dimension',
    notes: 'Alias conflict with reservation sail_from_date — same meaning, different names.',
    wave: 'first',
  },
  {
    conceptId: 'sailing.sail_date_to',
    domain: 'sailing_identity',
    taliaName: 'sail_date_to',
    aliases: ['Sail_Date_To', 'sailDateTo', 'sail_to_date'],
    required: true,
    preferredSources: ['dwh.Dim_Master_Sail'],
    preferredTables: ['master_sail', 'inventory_item'],
    grain: 'sailing arrival',
    temporal: 'current',
    pointInTimeSource: null,
    pointInTimeKey: null,
    reason: 'Arrival / end date for sailing length, ship-day coverage, and itinerary windows. Needed alongside sail_date_from for duration and berth-day calculations.',
    frequency: 'daily',
    frequencyNotes: 'Dimensional with sail master.',
    modellingPriority: 'high',
    accuracyNeed: 'dimension',
    wave: 'first',
  },
  {
    conceptId: 'sailing.ship_name',
    domain: 'sailing_identity',
    taliaName: 'ship_name',
    aliases: ['Ship_Name', 'shipName'],
    required: false,
    preferredSources: ['dwh.Dim_Ship'],
    preferredTables: ['ship', 'master_sail'],
    grain: 'ship',
    temporal: 'current',
    pointInTimeSource: null,
    pointInTimeKey: null,
    reason: 'Display / reporting label for ship. Not a join key; ship_code is authoritative.',
    frequency: 'daily',
    frequencyNotes: 'Dimensional with Dim_Ship.',
    modellingPriority: 'standard',
    accuracyNeed: 'dimension',
    wave: 'first',
  },

  // —— Live book / groups (first wave) ——
  {
    conceptId: 'book.group_id',
    domain: 'live_book',
    taliaName: 'group_id',
    aliases: ['Group_Id', 'groupId', 'GROUP_ID'],
    required: true,
    preferredSources: ['stg.RES_HEADER', 'stg.SW_ETL_GROUPS'],
    preferredTables: ['reservation', 'sw_etl_group'],
    grain: 'group on a sailing',
    temporal: 'both',
    pointInTimeSource: 'stg.SW_ETL_GROUPS / stg.SW_ETL_GROUP_HEADER',
    pointInTimeKey: 'changed_date',
    reason: 'Business key for group holds on a sailing. Live book uses reservation; MR path uses sw_etl_group — same business key, two feeds today. Access layer should expose one stable group_id joinable to both current book and header history.',
    frequency: 'live',
    frequencyNotes: 'Live book: same-day. History: as-of series on changed_date for MR path / retrospect.',
    modellingPriority: 'critical',
    accuracyNeed: 'live_book',
    notes: 'Live book uses reservation; MR path uses sw_etl_group — same business key, two feeds.',
    wave: 'first',
  },
  {
    conceptId: 'book.res_id',
    domain: 'live_book',
    taliaName: 'res_id',
    aliases: ['Res_Id', 'resId', 'RES_ID'],
    required: true,
    preferredSources: ['stg.RES_HEADER'],
    preferredTables: ['reservation'],
    grain: 'reservation',
    temporal: 'both',
    pointInTimeSource: 'stg.RES_HEADER_SNAPSHOT',
    pointInTimeKey: 'event_date',
    reason: 'Reservation grain for live book, guest counts, agency, and booking-event history. Snapshot feed required for event-level change modelling and as-of reconstruction.',
    frequency: 'live',
    frequencyNotes: 'Current row: live/same-day. Snapshots: event series on event_date for booking profile / changes.',
    modellingPriority: 'critical',
    accuracyNeed: 'live_book',
    wave: 'first',
  },
  {
    conceptId: 'book.agency_id',
    domain: 'live_book',
    taliaName: 'agency_id',
    aliases: ['Agency_Id', 'agencyId'],
    required: true,
    preferredSources: ['stg.RES_HEADER', 'dwh.Dim_Agency'],
    preferredTables: ['reservation', 'agency'],
    grain: 'agency',
    temporal: 'current',
    pointInTimeSource: null,
    pointInTimeKey: null,
    reason: 'Agency attribution on the live book for channel / peer priors and commercial reporting. Dim_Agency for attributes; RES_HEADER for the booking link.',
    frequency: 'live',
    frequencyNotes: 'Agency on open reservations should match live book; Dim_Agency can be daily.',
    modellingPriority: 'high',
    accuracyNeed: 'live_book',
    wave: 'first',
  },
  {
    conceptId: 'book.guest_count',
    domain: 'live_book',
    taliaName: 'guest_count',
    aliases: ['n_of_guests', 'requested_pax', 'requestedGuests', 'N_OF_GUESTS'],
    required: true,
    preferredSources: ['stg.RES_HEADER', 'stg.SW_ETL_GROUPS'],
    preferredTables: ['reservation', 'sw_etl_group'],
    grain: 'requested guests',
    temporal: 'both',
    pointInTimeSource: 'stg.SW_ETL_GROUP_HEADER',
    pointInTimeKey: 'changed_date',
    reason: 'Requested / held guest volume for live inventory pressure and for MR path as-of hold size. Forward models need accurate live values; backtests need header history at changed_date.',
    frequency: 'live',
    frequencyNotes: 'Live: same-day on reservation. Historic hold size: as-of series from SW_ETL_GROUP_HEADER.',
    modellingPriority: 'critical',
    accuracyNeed: 'live_book',
    notes: 'Live: reservation guest_count. Historic hold size: header n_of_guests at changed_date.',
    wave: 'first',
  },
  {
    conceptId: 'book.named_guests',
    domain: 'live_book',
    taliaName: 'named_guests',
    aliases: ['n_of_delegate_guests', 'namedGuests', 'reserved_pax', 'N_OF_DELEGATE_GUESTS'],
    required: true,
    preferredSources: ['stg.RES_HEADER', 'stg.SW_ETL_GROUPS'],
    preferredTables: ['reservation', 'sw_etl_group'],
    grain: 'named / delegated guests',
    temporal: 'both',
    pointInTimeSource: 'stg.SW_ETL_GROUP_HEADER',
    pointInTimeKey: 'changed_date',
    reason: 'Named / delegated guest count for materialisation tracking. As-of named guests for MR path come from header history, not final outcome alone — required for training and accuracy measurement.',
    frequency: 'live',
    frequencyNotes: 'Live book + as-of series on changed_date for MR retrospect / historic path.',
    modellingPriority: 'critical',
    accuracyNeed: 'live_book',
    notes: 'As-of named guests for MR path come from header history, not final outcome alone.',
    wave: 'first',
  },
  {
    conceptId: 'book.source_mr',
    domain: 'live_book',
    taliaName: 'source_mr',
    aliases: ['probability', 'group_probability', 'sourceMr', 'res_probability'],
    required: true,
    preferredSources: ['stg.RES_HEADER', 'stg.SW_ETL_GROUPS'],
    preferredTables: ['reservation', 'sw_etl_group'],
    grain: 'source materialisation rate',
    temporal: 'both',
    pointInTimeSource: 'stg.SW_ETL_GROUP_HEADER',
    pointInTimeKey: 'changed_date',
    reason: 'Source-system materialisation probability on the live book and at historic holds. Used as baseline / comparator for Talia MR; as-of values required for path and accuracy work.',
    frequency: 'live',
    frequencyNotes: 'Live probability on open book; as-of series for holds through departure.',
    modellingPriority: 'critical',
    accuracyNeed: 'live_book',
    wave: 'first',
  },
  {
    conceptId: 'book.talia_mr',
    domain: 'live_book',
    taliaName: 'talia_mr',
    aliases: ['taliaMr'],
    required: true,
    preferredSources: ['(computed in Talia — not a Synapse column)'],
    preferredTables: [],
    grain: 'Talia MR rate',
    temporal: 'both',
    pointInTimeSource: '(computed in Talia from as-of named/requested/status)',
    pointInTimeKey: 'hold_date / observation DTD',
    reason: 'Talia-computed MR — not a warehouse column. Access layer must supply accurate as-of inputs (named, requested, status, hold date) so Talia can compute live and historic rates. Do not invent a Synapse talia_mr.',
    frequency: 'on_demand',
    frequencyNotes: 'Recomputed in Talia from live or as-of inputs; no upstream column to sync.',
    modellingPriority: 'critical',
    accuracyNeed: 'derived',
    notes: 'Computed in Talia — live Groups Explorer and historic MR path both need as-of inputs.',
    wave: 'first',
  },
  {
    conceptId: 'book.sail_from_date',
    domain: 'live_book',
    taliaName: 'sail_from_date',
    aliases: ['sail_date_from', 'Sail_Date_From', 'sailDateFrom'],
    required: true,
    preferredSources: ['stg.RES_HEADER'],
    preferredTables: ['reservation'],
    grain: 'reservation sailing departure',
    temporal: 'current',
    pointInTimeSource: null,
    pointInTimeKey: null,
    reason: 'Departure on the reservation row for book filters and DTD. Same business concept as sailing.sail_date_from; naming should converge in the access layer (prefer one canonical name).',
    frequency: 'live',
    frequencyNotes: 'Must stay consistent with Dim_Master_Sail departure for the same sail_code.',
    modellingPriority: 'high',
    accuracyNeed: 'live_book',
    notes: 'Same concept as sailing.sail_date_from; reservation uses sail_from_date.',
    wave: 'first',
  },

  // —— MR path (first wave) ——
  {
    conceptId: 'mr.hold_date',
    domain: 'mr_path',
    taliaName: 'hold_date',
    aliases: ['holdDate', 'changed_on', 'changedDate', 'CHANGED_DATE'],
    required: true,
    preferredSources: ['stg.SW_ETL_GROUP_HEADER'],
    preferredTables: ['sw_etl_group_header', 'sw_etl_mr_path_holds'],
    grain: 'last header change on/before departure',
    temporal: 'point_in_time',
    pointInTimeSource: 'stg.SW_ETL_GROUP_HEADER',
    pointInTimeKey: 'changed_date',
    reason: 'Observation timestamp for historic holds (last header change on/before departure). Anchors MR path, Retrospect, and accuracy samples. Access layer should expose a reliable changed_date series per group.',
    frequency: 'as_of_series',
    frequencyNotes: 'Full header change history through departure; not a single current value.',
    modellingPriority: 'critical',
    accuracyNeed: 'as_of_history',
    notes: 'UI often labels this holdDate; RPC exposes hold_date from header history.',
    wave: 'first',
  },
  {
    conceptId: 'mr.hold_status',
    domain: 'mr_path',
    taliaName: 'hold_status',
    aliases: ['status', 'group_status', 'GROUP_STATUS', 'currentStatus'],
    required: true,
    preferredSources: ['stg.SW_ETL_GROUP_HEADER', 'stg.SW_ETL_GROUPS'],
    preferredTables: ['sw_etl_group_header', 'sw_etl_group'],
    grain: 'group status at hold / current',
    temporal: 'both',
    pointInTimeSource: 'stg.SW_ETL_GROUP_HEADER',
    pointInTimeKey: 'changed_date',
    reason: 'Group status at observation time (and current extract state). Filters outcomes, cancels, and materialised paths. As-of status from header; current_status on groups extract for live state.',
    frequency: 'as_of_series',
    frequencyNotes: 'As-of from header history; current status can be live/daily on groups extract.',
    modellingPriority: 'critical',
    accuracyNeed: 'as_of_history',
    notes: 'Hold status is as-of header; current_status on sw_etl_group is live extract state.',
    wave: 'first',
  },
  {
    conceptId: 'mr.hold_requested',
    domain: 'mr_path',
    taliaName: 'hold_requested',
    aliases: ['requestedGuests', 'n_of_guests', 'holdRequested'],
    required: true,
    preferredSources: ['stg.SW_ETL_GROUP_HEADER'],
    preferredTables: ['sw_etl_mr_path_holds', 'sw_etl_group_header'],
    grain: 'requested guests at hold',
    temporal: 'point_in_time',
    pointInTimeSource: 'stg.SW_ETL_GROUP_HEADER',
    pointInTimeKey: 'changed_date',
    reason: 'Requested guests at the hold observation — denominator for MR and peer priors. Must be the as-of header value, not only final sailed outcome.',
    frequency: 'as_of_series',
    frequencyNotes: 'DTD / changed_date checkpoints through departure.',
    modellingPriority: 'critical',
    accuracyNeed: 'as_of_history',
    wave: 'first',
  },
  {
    conceptId: 'mr.hold_named',
    domain: 'mr_path',
    taliaName: 'hold_named',
    aliases: ['namedGuests', 'n_of_delegate_guests', 'holdNamed'],
    required: true,
    preferredSources: ['stg.SW_ETL_GROUP_HEADER'],
    preferredTables: ['sw_etl_mr_path_holds', 'sw_etl_group_header'],
    grain: 'named guests at hold (as-of)',
    temporal: 'point_in_time',
    pointInTimeSource: 'stg.SW_ETL_GROUP_HEADER',
    pointInTimeKey: 'changed_date',
    reason: 'Named guests at hold observation — numerator path for materialisation. Required for historic MR path and model accuracy; live named guests alone are insufficient for training.',
    frequency: 'as_of_series',
    frequencyNotes: 'DTD / changed_date checkpoints through departure.',
    modellingPriority: 'critical',
    accuracyNeed: 'as_of_history',
    wave: 'first',
  },
  {
    conceptId: 'mr.hold_probability',
    domain: 'mr_path',
    taliaName: 'hold_probability',
    aliases: ['sourceMr', 'probability', 'holdProbability'],
    required: true,
    preferredSources: ['stg.SW_ETL_GROUP_HEADER'],
    preferredTables: ['sw_etl_mr_path_holds', 'sw_etl_group_header'],
    grain: 'source MR at hold',
    temporal: 'point_in_time',
    pointInTimeSource: 'stg.SW_ETL_GROUP_HEADER',
    pointInTimeKey: 'changed_date',
    reason: 'Source MR at the hold observation for comparator baselines and path charts. Must align temporally with hold_requested / hold_named on the same changed_date.',
    frequency: 'as_of_series',
    frequencyNotes: 'Same as-of cadence as other hold measures.',
    modellingPriority: 'high',
    accuracyNeed: 'as_of_history',
    wave: 'first',
  },
  {
    conceptId: 'mr.feed_through',
    domain: 'mr_path',
    taliaName: 'feed_through',
    aliases: ['feedThrough'],
    required: true,
    preferredSources: ['stg.SW_ETL_GROUPS'],
    preferredTables: ['sw_etl_group'],
    grain: 'max(changed_date) on extract',
    temporal: 'point_in_time',
    pointInTimeSource: 'stg.SW_ETL_GROUPS',
    pointInTimeKey: 'changed_date',
    reason: 'Extract watermark (max changed_date) used as sailed / sync cutoff for Historic MR path, Retrospect, and Accuracy. Not a per-row UI column — access layer should expose extract freshness explicitly.',
    frequency: 'daily',
    frequencyNotes: 'Recompute watermark whenever SW_ETL_GROUPS extract lands.',
    modellingPriority: 'high',
    accuracyNeed: 'as_of_history',
    notes: 'Sailed cutoff for Historic / Retrospect / Accuracy — extract watermark, not a per-row UI column.',
    wave: 'first',
  },

  // —— Seeded capacity / booking / promo (client Need pack includes these) ——
  {
    conceptId: 'capacity.sail_code',
    domain: 'capacity',
    taliaName: 'sail_code',
    aliases: ['Sail_Code'],
    required: true,
    preferredSources: ['stg capacity candidate (when validated)', 'dwh.Dim_Sail_By_Cabin_Occupancy'],
    preferredTables: ['sail_by_cabin_occupancy'],
    grain: 'sail_code + cabin_category + as_of_date',
    temporal: 'point_in_time',
    pointInTimeSource: 'dwh.Dim_Sail_By_Cabin_Occupancy',
    pointInTimeKey: 'as_of_date',
    reason: 'Sailing key for cabin-category occupancy / capacity snapshots. Future physical and yield models need as-of capacity by sail — validate preferred Synapse object with Celestyal.',
    frequency: 'as_of_series',
    frequencyNotes: 'Regular as_of_date snapshots (daily or DTD grid) through departure.',
    modellingPriority: 'critical',
    accuracyNeed: 'as_of_history',
    wave: 'seed',
  },
  {
    conceptId: 'capacity.cabin_category',
    domain: 'capacity',
    taliaName: 'cabin_category',
    aliases: ['Cabin_Category', 'cabinCategory'],
    required: true,
    preferredSources: ['dwh.Dim_Sail_By_Cabin_Occupancy'],
    preferredTables: ['sail_by_cabin_occupancy'],
    grain: 'sail_code + cabin_category + as_of_date',
    temporal: 'point_in_time',
    pointInTimeSource: 'dwh.Dim_Sail_By_Cabin_Occupancy',
    pointInTimeKey: 'as_of_date',
    reason: 'Cabin category grain for capacity and availability. Must align with pricing / occupancy category codes used elsewhere.',
    frequency: 'as_of_series',
    frequencyNotes: 'Same snapshot cadence as occupancy facts.',
    modellingPriority: 'critical',
    accuracyNeed: 'as_of_history',
    wave: 'seed',
  },
  {
    conceptId: 'capacity.total_cabins',
    domain: 'capacity',
    taliaName: 'total_cabins',
    aliases: ['Total_Cabins', 'totalCabins'],
    required: true,
    preferredSources: ['dwh.Dim_Sail_By_Cabin_Occupancy'],
    preferredTables: ['sail_by_cabin_occupancy'],
    grain: 'sail_code + cabin_category + as_of_date',
    temporal: 'point_in_time',
    pointInTimeSource: 'dwh.Dim_Sail_By_Cabin_Occupancy',
    pointInTimeKey: 'as_of_date',
    reason: 'Physical / allocated cabin inventory by category at as-of. Required for utilisation, pressure, and remaining-capacity modelling — prefer point-in-time series over a single current total.',
    frequency: 'as_of_series',
    frequencyNotes: 'As-of snapshots; structural capacity changes should appear on next as_of_date.',
    modellingPriority: 'critical',
    accuracyNeed: 'as_of_history',
    wave: 'seed',
  },
  {
    conceptId: 'availability.available_cabins',
    domain: 'capacity',
    taliaName: 'available_cabins',
    aliases: ['Available_Cabins'],
    required: true,
    preferredSources: ['stg availability candidate (when validated)', 'dwh.Dim_Cabin_Availability'],
    preferredTables: ['cabin_availability'],
    grain: 'sail_code + cabin_category + snapshot_date',
    temporal: 'point_in_time',
    pointInTimeSource: 'dwh.Dim_Cabin_Availability',
    pointInTimeKey: 'snapshot_date',
    reason: 'Sellable / remaining cabins at snapshot for forward availability and closure modelling. Validate preferred Synapse feed; high priority for live and future yield models.',
    frequency: 'as_of_series',
    frequencyNotes: 'Prefer daily or denser snapshots for open sailings; live/same-day desirable for current book pressure.',
    modellingPriority: 'critical',
    accuracyNeed: 'as_of_history',
    wave: 'seed',
  },
  {
    conceptId: 'promo.promo_code',
    domain: 'promotion',
    taliaName: 'promo_code',
    aliases: ['Promo_Code', 'promoCode'],
    required: true,
    preferredSources: ['stg.RES_PROMOTION'],
    preferredTables: ['reservation_promotion'],
    grain: 'promo_code + applicability_scope + as_of_date',
    temporal: 'point_in_time',
    pointInTimeSource: 'stg.RES_PROMOTION',
    pointInTimeKey: 'as_of_date',
    reason: 'Promotion identity and applicability for promo exploration and demand attribution. Need as-of applicability, not only current active list.',
    frequency: 'daily',
    frequencyNotes: 'Daily batch acceptable; as_of_date for historic applicability windows.',
    modellingPriority: 'high',
    accuracyNeed: 'as_of_history',
    wave: 'seed',
  },
  {
    conceptId: 'booking_event.res_id',
    domain: 'booking_profile',
    taliaName: 'res_id',
    aliases: ['Res_Id'],
    required: true,
    preferredSources: ['stg.RES_HEADER_SNAPSHOT', 'stg.RES_HEADER'],
    preferredTables: ['reservation_changes', 'reservation'],
    grain: 'res_id + event_date + event_type',
    temporal: 'event',
    pointInTimeSource: 'stg.RES_HEADER_SNAPSHOT',
    pointInTimeKey: 'event_date',
    reason: 'Reservation change events for booking-profile curves and pace. Event grain (res_id + event_date + event_type) is the access contract — not a single current reservation row.',
    frequency: 'event',
    frequencyNotes: 'Retain event history through sailing; on-demand rebuilds for backtests.',
    modellingPriority: 'high',
    accuracyNeed: 'as_of_history',
    wave: 'seed',
  },
  {
    conceptId: 'booking_profile.week_label',
    domain: 'booking_profile',
    taliaName: 'week_label',
    aliases: ['weekLabel', 'weeks_until_sailing'],
    required: true,
    preferredSources: ['derived server-side from reservation + target tables'],
    preferredTables: [],
    grain: 'sail_code + week_label + series_kind',
    temporal: 'point_in_time',
    pointInTimeSource: 'derived from reservation history + targets',
    pointInTimeKey: 'weeks_until_sailing',
    reason: 'Booking-profile week axis (weeks until sailing). Derived in Talia from reservation history + targets — access layer must supply the underlying history/targets with enough fidelity to rebuild the series.',
    frequency: 'on_demand',
    frequencyNotes: 'Derived when profiles are rebuilt; depends on event/as-of reservation history.',
    modellingPriority: 'high',
    accuracyNeed: 'derived',
    notes: 'Derived profile series — not a direct Synapse column.',
    wave: 'seed',
  },
]);

export const listNeedDomains = () => [...NEED_DOMAINS];

/**
 * @param {{ wave?: 'first' | 'seed' | 'client' | null, domain?: string | null }} [opts]
 * wave `client` = first + seed (client Need pack).
 */
export const listNeedConcepts = ({ wave = null, domain = null } = {}) => (
  DATA_LINEAGE_NEED_CONCEPTS.filter((row) => {
    if (wave === 'client') {
      if (row.wave !== 'first' && row.wave !== 'seed') return false;
    } else if (wave && row.wave !== wave) {
      return false;
    }
    if (domain && row.domain !== domain) return false;
    return true;
  })
);

export const needsPointInTime = (concept) => {
  const mode = String(concept?.temporal || 'current');
  return mode === 'point_in_time' || mode === 'both' || mode === 'event';
};

export const formatTemporalLabel = (concept) => (
  TEMPORAL_MODE_LABEL[concept?.temporal] || TEMPORAL_MODE_LABEL.current
);

export const formatFrequencyLabel = (concept) => (
  FREQUENCY_MODE_LABEL[concept?.frequency] || String(concept?.frequency || '—')
);

export const formatModellingPriorityLabel = (concept) => (
  MODELLING_PRIORITY_LABEL[concept?.modellingPriority] || String(concept?.modellingPriority || '—')
);

export const formatAccuracyNeedLabel = (concept) => (
  ACCURACY_NEED_LABEL[concept?.accuracyNeed] || String(concept?.accuracyNeed || '—')
);

export const formatPointInTimeSourceLabel = (concept) => {
  if (!needsPointInTime(concept)) return '— (current only)';
  return String(concept?.pointInTimeSource || '—').trim() || '—';
};

export const formatPointInTimeKeyLabel = (concept) => {
  if (!needsPointInTime(concept)) return '—';
  return String(concept?.pointInTimeKey || '—').trim() || '—';
};

/** All normalized names that should match a concept (taliaName + aliases). */
export function needConceptMatchKeys(concept) {
  const keys = new Set();
  const push = (value) => {
    const raw = String(value || '').trim();
    if (!raw) return;
    keys.add(raw.toLowerCase());
    keys.add(
      raw
        .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
        .replace(/[^a-zA-Z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .toLowerCase()
    );
  };
  push(concept?.taliaName);
  (concept?.aliases || []).forEach(push);
  return [...keys].filter(Boolean);
}

export default DATA_LINEAGE_NEED_CONCEPTS;
