import assert from 'node:assert/strict';
import test from 'node:test';
import {
  referenceSailCodeFromMasterRow,
  resolveMasterSailSelection,
} from './resolveMasterSailCode.js';

test('referenceSailCodeFromMasterRow uses master_voyage1 for segments', () => {
  assert.equal(
    referenceSailCodeFromMasterRow({
      sail_code: 'SEG-1',
      is_main: 0,
      master_voyage1: 'MASTER-1',
    }),
    'MASTER-1'
  );
  assert.equal(
    referenceSailCodeFromMasterRow({
      sail_code: 'MASTER-1',
      is_main: 1,
      master_voyage1: null,
    }),
    'MASTER-1'
  );
});

test('resolveMasterSailSelection returns voyage sail_code and master reference', async () => {
  const segment = {
    sail_code: 'SEG-421',
    ship_code: 'CD',
    ship_name: 'Ship',
    sail_date_from: '2025-04-21',
    sail_date_to: '2025-04-28',
    is_main: 0,
    master_voyage1: 'MASTER-414',
  };
  const master = {
    sail_code: 'MASTER-414',
    ship_code: 'CD',
    ship_name: 'Ship',
    sail_date_from: '2025-04-14',
    sail_date_to: '2025-04-28',
    is_main: 1,
    master_voyage1: null,
  };

  const fetchGraphql = async ({ variables }) => {
    const filters = variables?.filters || {};
    if (filters.ship_code && filters.sail_date_from) {
      return { tableData: [segment] };
    }
    if (filters.sail_code === 'MASTER-414') {
      return { tableData: [master] };
    }
    return { tableData: [] };
  };

  const selection = await resolveMasterSailSelection({
    fetchGraphql,
    shipCode: 'CD',
    dateFrom: '2025-04-21',
    dateTo: '2025-04-28',
  });

  assert.equal(selection?.sail_code, 'SEG-421');
  assert.equal(selection?.reference_sail_code, 'MASTER-414');
  assert.equal(selection?.master_row?.sail_code, 'MASTER-414');
  assert.equal(selection?.is_main, false);
});
