import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchLinkedMasterSail } from './fetchLinkedMasterSail.js';

const segment = {
  sail_code: 'SEG-421',
  ship_code: 'CD',
  ship_name: 'Test Ship',
  sail_date_from: '2025-04-21',
  sail_date_to: '2025-04-28',
  is_main: 0,
  master_voyage1: 'MASTER-414',
};

const master = {
  sail_code: 'MASTER-414',
  ship_code: 'CD',
  ship_name: 'Test Ship',
  sail_date_from: '2025-04-14',
  sail_date_to: '2025-04-28',
  is_main: 1,
  master_voyage1: null,
};

const mockFetch = (rowsByFilter) => async ({ variables }) => {
  const filters = variables?.filters || {};
  const key = JSON.stringify(filters);
  for (const [filterKey, rows] of rowsByFilter) {
    if (JSON.stringify(filterKey) === key) {
      return { tableData: rows };
    }
  }
  // Partial match helpers
  if (filters.sail_code) {
    const all = [...rowsByFilter.values()].flat();
    return {
      tableData: all.filter((row) => row.sail_code === filters.sail_code),
    };
  }
  if (filters.ship_code && filters.sail_date_from) {
    const all = [...rowsByFilter.values()].flat();
    return {
      tableData: all.filter((row) => (
        row.ship_code === filters.ship_code
        && String(row.sail_date_from).slice(0, 10) === filters.sail_date_from
      )),
    };
  }
  return { tableData: [] };
};

test('fetchLinkedMasterSail follows master_voyage1 when ship+date hits a segment', async () => {
  const fetchGraphql = mockFetch(new Map([
    [{ ship_code: 'CD', sail_date_from: '2025-04-21' }, [segment]],
    [{ sail_code: 'MASTER-414' }, [master]],
  ]));

  const row = await fetchLinkedMasterSail({
    fetchGraphql,
    shipCode: 'CD',
    sailDateFrom: '2025-04-21',
  });

  assert.equal(row?.sail_code, 'MASTER-414');
  assert.equal(row?.is_main, 1);
  assert.equal(row?.sail_date_from, '2025-04-14');
});

test('fetchLinkedMasterSail prefers explicit referenceSailCode', async () => {
  const fetchGraphql = mockFetch(new Map([
    [{ sail_code: 'MASTER-414' }, [master]],
  ]));

  const row = await fetchLinkedMasterSail({
    fetchGraphql,
    sailCode: 'SEG-421',
    referenceSailCode: 'MASTER-414',
    shipCode: 'CD',
    sailDateFrom: '2025-04-21',
  });

  assert.equal(row?.sail_code, 'MASTER-414');
});

test('fetchLinkedMasterSail returns voyage when master_voyage1 master is missing', async () => {
  const fetchGraphql = mockFetch(new Map([
    [{ ship_code: 'CD', sail_date_from: '2025-04-21' }, [segment]],
    [{ sail_code: 'MASTER-414' }, []],
  ]));

  const row = await fetchLinkedMasterSail({
    fetchGraphql,
    shipCode: 'CD',
    sailDateFrom: '2025-04-21',
  });

  assert.equal(row?.sail_code, 'SEG-421');
  assert.equal(row?.reference_sail_code, 'MASTER-414');
});
