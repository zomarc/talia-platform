/**
 * Fetch a master_sail row for an external Link.
 *
 * Prefer ship + departure (Accuracy / group path). Inbound sail_code may be a
 * Synapse/G-code or a segment — when the hit is a segment, follow master_voyage1
 * so MSE can pin/focus the master sailing (MSE lists masters by default).
 */

import { referenceSailCodeFromMasterRow } from '../../../lib/resolveMasterSailCode.js';

const TABLE_DATA_QUERY = `
  query FetchLinkedMasterSail(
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
  'sail_days',
  'package_name',
  'package_type',
  'route',
  'is_main',
  'is_primary',
  'master_voyage1',
  'master_voyage2',
  'reference_sail_code',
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

const cleanCode = (value) => {
  if (value == null || value === '') return null;
  const text = String(value).trim();
  return text || null;
};

const isMainRow = (row) => Number(row?.is_main) === 1 || row?.is_main === true;

const normalizePinnedRow = (row) => {
  if (!row || typeof row !== 'object') return null;
  const sailCode = cleanCode(row.sail_code);
  if (!sailCode) return null;
  const reference = referenceSailCodeFromMasterRow(row) || sailCode;
  return {
    ...row,
    sail_code: sailCode,
    ship_code: String(row.ship_code || '').trim().toUpperCase() || row.ship_code,
    // Pin target is always treated as a master for MSE force-include.
    is_main: 1,
    reference_sail_code: reference,
  };
};

const fetchRows = async ({ fetchGraphql, filters, purpose, component }) => {
  const data = await fetchGraphql({
    query: TABLE_DATA_QUERY,
    variables: {
      tableName: 'master_sail',
      limit: 40,
      // Pin must see historic / edge rows even when Active-only is on.
      filters: { ...filters, include_non_real_sailings: true },
      columns: MASTER_COLUMNS,
    },
    tableName: 'master_sail',
    purpose,
    component,
  });
  return asRows(data?.tableData);
};

const pickVoyageRow = (rows, { ship, from }) => {
  const matched = (rows || []).filter((row) => {
    const code = cleanCode(row?.sail_code);
    const rowShip = String(row?.ship_code || '').trim().toUpperCase();
    const rowFrom = dateKey(row?.sail_date_from);
    return code && rowShip === ship && rowFrom === from;
  });
  if (!matched.length) return null;
  // Prefer main if present on that departure; otherwise any voyage (segment ok).
  return matched.find((row) => isMainRow(row)) || matched[0];
};

/**
 * If voyage is a segment, load the master_voyage1 / reference master row.
 * Returns the master when available; otherwise the voyage itself.
 */
const resolveToMasterRow = async ({
  fetchGraphql,
  voyageRow,
  component,
}) => {
  if (!voyageRow) return null;
  if (isMainRow(voyageRow)) return normalizePinnedRow(voyageRow);

  const masterCode = referenceSailCodeFromMasterRow(voyageRow);
  const voyageCode = cleanCode(voyageRow.sail_code);
  if (!masterCode || masterCode === voyageCode) {
    return normalizePinnedRow(voyageRow);
  }

  const masterRows = await fetchRows({
    fetchGraphql,
    filters: { sail_code: masterCode },
    purpose: `Pin linked master via master_voyage1 ${masterCode}`,
    component,
  });
  const master = (masterRows || []).find((row) => cleanCode(row?.sail_code) === masterCode);
  if (master) return normalizePinnedRow(master);

  // Master missing from extract — still pin the voyage so Link is not silent.
  return normalizePinnedRow(voyageRow);
};

/**
 * @returns {Promise<object|null>} raw master_sail row (normalized master for MSE pin)
 */
export const fetchLinkedMasterSail = async ({
  fetchGraphql,
  sailCode = null,
  referenceSailCode = null,
  shipCode = null,
  sailDateFrom = null,
  component = 'MasterSailingExplorer',
} = {}) => {
  if (typeof fetchGraphql !== 'function') return null;
  const preferredRef = cleanCode(referenceSailCode);
  const code = cleanCode(sailCode);
  const ship = shipCode == null ? '' : String(shipCode).trim().toUpperCase();
  const from = dateKey(sailDateFrom);

  // 1) Explicit master reference from the bus (Accuracy Link after segment resolve).
  if (preferredRef) {
    const byRef = await fetchRows({
      fetchGraphql,
      filters: { sail_code: preferredRef },
      purpose: `Pin linked master reference ${preferredRef}`,
      component,
    });
    const hit = (byRef || []).find((row) => cleanCode(row?.sail_code) === preferredRef);
    if (hit) {
      // Still resolve in case the "reference" was itself a segment alias.
      return resolveToMasterRow({ fetchGraphql, voyageRow: hit, component });
    }
  }

  // 2) Ship + departure — canonical for Accuracy / group path links.
  if (ship && from) {
    const byShipDate = await fetchRows({
      fetchGraphql,
      filters: {
        ship_code: ship,
        sail_date_from: from,
      },
      purpose: `Pin linked voyage ${ship} ${from}`,
      component,
    });
    const voyage = pickVoyageRow(byShipDate, { ship, from });
    if (voyage) {
      return resolveToMasterRow({ fetchGraphql, voyageRow: voyage, component });
    }
  }

  // 3) Exact sail_code (may be segment or Synapse — resolve to master when possible).
  if (code && code !== preferredRef) {
    const byCode = await fetchRows({
      fetchGraphql,
      filters: { sail_code: code },
      purpose: `Pin linked sail ${code}`,
      component,
    });
    const voyage = (byCode || []).find((row) => cleanCode(row?.sail_code) === code);
    if (voyage) {
      return resolveToMasterRow({ fetchGraphql, voyageRow: voyage, component });
    }
  }

  return null;
};

export default fetchLinkedMasterSail;
