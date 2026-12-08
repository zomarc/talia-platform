/**
 * Resolve voyage + master sailing identity from ship + departure.
 * Used by Accuracy Link so sail.select / group.select carry both:
 *   - sail_code: booking/voyage row (may be a segment)
 *   - reference_sail_code: master MSE should open (master_voyage1 or self)
 *
 * Hierarchy matches inventory RPC talia_reporting_sail_code:
 *   is_main → reference = sail_code
 *   else    → reference = COALESCE(master_voyage1, sail_code)
 */

const TABLE_DATA_QUERY = `
  query ResolveMasterSailCode(
    $tableName: String!
    $limit: Int
    $filters: TableDataFilters
    $columns: [String!]
  ) {
    tableData(tableName: $tableName, limit: $limit, filters: $filters, columns: $columns)
  }
`;

const MASTER_COLUMNS = [
  'sail_code',
  'ship_code',
  'ship_name',
  'sail_date_from',
  'sail_date_to',
  'is_main',
  'is_primary',
  'master_voyage1',
  'master_voyage2',
  'sail_id',
];

const asRows = (payload) => {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.rows)) return payload.rows;
  if (Array.isArray(payload?.data)) return payload.data;
  return [];
};

const dateKey = (value) => {
  if (value == null) return null;
  const text = String(value).trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : null;
};

const isMainRow = (row) => Number(row?.is_main) === 1 || row?.is_main === true;

const cleanCode = (value) => {
  if (value == null || value === '') return null;
  const text = String(value).trim();
  return text || null;
};

/** Canonical master code for an MSE row (segment → master_voyage1). */
export const referenceSailCodeFromMasterRow = (row) => {
  const sailCode = cleanCode(row?.sail_code);
  if (!sailCode) return null;
  if (isMainRow(row)) return sailCode;
  return cleanCode(row?.master_voyage1) || sailCode;
};

const fetchMasterSailRows = async ({
  fetchGraphql,
  filters,
  component,
  purpose,
}) => {
  const data = await fetchGraphql({
    query: TABLE_DATA_QUERY,
    variables: {
      tableName: 'master_sail',
      limit: 40,
      // Accuracy Link must resolve historic sailed groups (SW_ETL window).
      filters: { ...filters, include_non_real_sailings: true },
      columns: MASTER_COLUMNS,
    },
    tableName: 'master_sail',
    purpose,
    component,
  });
  return asRows(data?.tableData);
};

const pickVoyageRow = (rows, { ship, from, to }) => {
  const matched = (rows || []).filter((row) => {
    const code = cleanCode(row?.sail_code);
    const rowShip = String(row?.ship_code || '').trim().toUpperCase();
    const rowFrom = dateKey(row?.sail_date_from);
    return code && rowShip === ship && rowFrom === from;
  });
  if (!matched.length) return null;
  if (to) {
    const exactMain = matched.find((row) => isMainRow(row) && dateKey(row?.sail_date_to) === to);
    if (exactMain) return exactMain;
    const exact = matched.find((row) => dateKey(row?.sail_date_to) === to);
    if (exact) return exact;
  }
  return matched.find((row) => isMainRow(row)) || matched[0];
};

/**
 * Full selection resolve for Link emitters.
 * @returns {Promise<{
 *   sail_code: string,
 *   reference_sail_code: string,
 *   ship_code: string,
 *   ship_name: string|null,
 *   sail_date_from: string|null,
 *   sail_date_to: string|null,
 *   is_main: boolean,
 *   master_voyage1: string|null,
 *   voyage_row: object,
 *   master_row: object|null,
 * }|null>}
 */
export const resolveMasterSailSelection = async ({
  fetchGraphql,
  shipCode,
  dateFrom,
  dateTo = null,
  component = 'resolveMasterSailCode',
} = {}) => {
  const ship = String(shipCode || '').trim().toUpperCase();
  const from = dateKey(dateFrom);
  const to = dateKey(dateTo);
  if (!fetchGraphql || !ship || !from) return null;

  const voyageRows = await fetchMasterSailRows({
    fetchGraphql,
    filters: { ship_code: ship, sail_date_from: from },
    component,
    purpose: `Resolve voyage sail for ${ship} ${from}`,
  });
  const voyageRow = pickVoyageRow(voyageRows, { ship, from, to });
  if (!voyageRow) return null;

  const sailCode = cleanCode(voyageRow.sail_code);
  const reference = referenceSailCodeFromMasterRow(voyageRow);
  let masterRow = null;

  if (reference && reference !== sailCode) {
    const masterRows = await fetchMasterSailRows({
      fetchGraphql,
      filters: { sail_code: reference },
      component,
      purpose: `Resolve master sail ${reference}`,
    });
    masterRow = (masterRows || []).find((row) => cleanCode(row?.sail_code) === reference) || null;
  } else {
    masterRow = voyageRow;
  }

  return {
    sail_code: sailCode,
    reference_sail_code: reference || sailCode,
    ship_code: String(voyageRow.ship_code || ship).trim().toUpperCase(),
    ship_name: cleanCode(voyageRow.ship_name) || cleanCode(masterRow?.ship_name) || null,
    sail_date_from: dateKey(voyageRow.sail_date_from) || from,
    sail_date_to: dateKey(voyageRow.sail_date_to) || to,
    is_main: isMainRow(voyageRow),
    master_voyage1: cleanCode(voyageRow.master_voyage1),
    voyage_row: voyageRow,
    master_row: masterRow,
  };
};

/**
 * @returns {Promise<string|null>} voyage sail_code (may be a segment)
 */
export const resolveMasterSailCode = async (args = {}) => {
  const selection = await resolveMasterSailSelection(args);
  return selection?.sail_code || null;
};

export default resolveMasterSailCode;
