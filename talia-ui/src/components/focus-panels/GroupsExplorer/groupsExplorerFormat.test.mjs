import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  formatCompactAgencyName,
  truncateCompactAgencyName,
} from './groupsExplorerTransform.js';

describe('formatCompactAgencyName', () => {
  it('strips AGENCY ID / AGENCY / trailing ID', () => {
    assert.equal(
      formatCompactAgencyName('NORTH AMERICA SALES AGENCY ID'),
      'NORTH AMERICA SALES'
    );
    assert.equal(formatCompactAgencyName('ACME AGENCY'), 'ACME');
    assert.equal(formatCompactAgencyName('FOO ID'), 'FOO');
  });

  it('strips trailing numeric agency codes', () => {
    assert.equal(formatCompactAgencyName('EXPEDIA CRUISES 900240'), 'EXPEDIA CRUISES');
  });

  it('strips trailing dashed market codes', () => {
    assert.equal(
      formatCompactAgencyName('SIVA TRAVEL SERVICES - GRC'),
      'SIVA TRAVEL SERVICES'
    );
  });

  it('keeps short brand names intact', () => {
    assert.equal(formatCompactAgencyName('GATE 1 USA'), 'GATE 1 USA');
    assert.equal(formatCompactAgencyName('TITAN TRAVEL'), 'TITAN TRAVEL');
  });

  it('returns empty for blank input', () => {
    assert.equal(formatCompactAgencyName(''), '');
    assert.equal(formatCompactAgencyName(null), '');
  });
});

describe('truncateCompactAgencyName', () => {
  it('truncates cleaned names to 20 characters with ellipsis', () => {
    assert.equal(
      truncateCompactAgencyName('SHANGHAI UTOUR INTERNATIONAL TRAVEL SERVICE CO LTD'),
      'SHANGHAI UTOUR INTER…'
    );
    assert.equal(truncateCompactAgencyName('SHANGHAI UTOUR INTER').length, 20);
  });

  it('leaves short cleaned names unchanged', () => {
    assert.equal(truncateCompactAgencyName('TITAN TRAVEL'), 'TITAN TRAVEL');
  });
});
