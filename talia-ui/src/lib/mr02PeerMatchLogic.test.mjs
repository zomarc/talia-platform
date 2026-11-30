import assert from 'node:assert/strict';
import test from 'node:test';

import {
  trailingHistoryWindow,
  targetFromGroupRow,
  rankPeerCandidates,
  resolvePeerMatchViewModel,
  resolveObservationContext,
  buildBandHighlight,
  buildPeerObservationsAtDtd,
} from './mr02PeerMatchLogic.js';

test('trailingHistoryWindow returns ~36 months', () => {
  const w = trailingHistoryWindow(36, '2026-10-30');
  assert.equal(w.dateTo, '2026-10-30');
  assert.ok(w.dateFrom < '2024-01-01');
});

test('resolveObservationContext handles forward vs historic', () => {
  const forward = resolveObservationContext('2027-11-01', { today: '2026-10-30' });
  assert.equal(forward.mode, 'forward');
  assert.equal(forward.sailed, false);
  assert.ok(forward.dtd > 300);

  const historic = resolveObservationContext('2025-10-09', {
    today: '2026-11-25',
    dtdOverride: 90,
  });
  assert.equal(historic.mode, 'historic');
  assert.equal(historic.sailed, true);
  assert.equal(historic.dtd, 90);
  assert.equal(historic.asOfDate, '2025-07-11');
});

test('targetFromGroupRow derives DTD for open sailing', () => {
  const target = targetFromGroupRow({
    group_id: '59788',
    agency_id: 'A1',
    market: 'USA',
    sail_date_from: '2026-10-09',
    status_mix: 'BK:115',
    requested_pax: 115,
    reserved_pax: 115,
    requested_cabins: 58,
    source_mr: 1,
  }, { today: '2026-10-01' });
  assert.equal(target.groupId, '59788');
  assert.equal(target.status, 'BK');
  assert.equal(target.dtd, 8);
  assert.equal(target.size, 115); // guest-grain size bands
  assert.equal(target.requestedCabins, 58);
  assert.equal(target.mode, 'forward');
});

test('historic sailed group gets observation DTD not null', () => {
  const target = targetFromGroupRow({
    group_id: '59788',
    agency_id: 'A1',
    market: 'USA',
    sail_date_from: '2025-10-09',
    status_mix: 'BK:115',
    requested_pax: 115,
    reserved_pax: 115,
    requested_cabins: 58,
    source_mr: 1,
  }, { today: '2026-11-25', dtd: 90 });
  assert.equal(target.mode, 'historic');
  assert.equal(target.dtd, 90);
  assert.ok(target.asOfDate < target.sailDate);
});

test('rankPeerCandidates diversifies status buckets and respects cap', () => {
  const target = { groupId: 'T', status: 'OF', size: 30 };
  const pathGroups = Array.from({ length: 50 }, (_, i) => ({
    groupId: `G${i}`,
    status: i < 5 ? 'OF' : 'BK',
    agencyId: `A${i % 8}`,
    market: i % 2 === 0 ? 'USA' : 'UK',
    requestedGuests: 28 + (i % 5),
    finalNamedGuests: 20 + (i % 5),
    cancelled: false,
  }));
  const { candidates, totalCandidates, cappedTo } = rankPeerCandidates(pathGroups, target, 10);
  assert.equal(totalCandidates, 50);
  assert.equal(cappedTo, 10);
  assert.equal(candidates.length, 10);
  assert.ok(candidates.some((g) => g.status === 'OF'));
  assert.ok(candidates.some((g) => g.status === 'BK'));
  const accounts = new Set(candidates.map((g) => g.agencyId));
  assert.ok(accounts.size >= 5, 'diversify across accounts');
});

test('rankPeerCandidates prefers materialised outcomes and ignores QT', () => {
  const target = { groupId: 'T', status: 'BK', size: 30 };
  const pathGroups = [
    ...Array.from({ length: 30 }, (_, i) => ({
      groupId: `QT${i}`,
      status: 'QT',
      requestedGuests: 200,
      finalNamedGuests: 0,
      cancelled: false,
    })),
    ...Array.from({ length: 8 }, (_, i) => ({
      groupId: `BK${i}`,
      status: 'BK',
      requestedGuests: 28 + i,
      finalNamedGuests: 20 + i,
      cancelled: false,
    })),
  ];
  const { candidates, totalCandidates } = rankPeerCandidates(pathGroups, target, 10);
  assert.equal(totalCandidates, 8, 'QT excluded from prior candidate universe');
  assert.ok(candidates.every((g) => Number(g.finalNamedGuests) > 0));
  assert.ok(candidates.every((g) => !String(g.status).startsWith('QT')));
  assert.ok(candidates.some((g) => String(g.groupId).startsWith('BK')));
});

test('buildBandHighlight marks active bands', () => {
  const bands = buildBandHighlight({ dtdBand: 9, departurePeriod: 5, sizeBand: 3 });
  assert.ok(bands.dtdBands.find((b) => b.band === 9).active);
  assert.ok(bands.departurePeriods.find((b) => b.band === 5).active);
  assert.ok(bands.sizeBands.find((b) => b.band === 3).active);
});

test('resolvePeerMatchViewModel scores MR02 with peers', () => {
  const target = {
    groupId: 'NEW',
    accountId: 'A1',
    market: 'USA',
    status: 'OF',
    sailDate: '2027-11-01',
    dtd: 360,
    size: 30,
    requested: 30,
    named: 0,
    sourceMr: 0.8,
    asOfDate: '2026-10-30',
    bookingType: 'GROUP',
  };
  const peerHolds = [
    { id: 'H1', accountId: 'A1', market: 'USA', bookingType: 'GROUP', sailDate: '2025-11-01', status: 'OF', dtd: 360, dtdBand: 9, exactSize: 30, sizeBand: 3, departureMonth: 11, departurePeriod: 5, requestedAtHold: 30, finalNamed: 24, volume: 30, rate: 0.8 },
    { id: 'H2', accountId: 'A1', market: 'USA', bookingType: 'GROUP', sailDate: '2025-10-01', status: 'OF', dtd: 360, dtdBand: 9, exactSize: 28, sizeBand: 3, departureMonth: 10, departurePeriod: 5, requestedAtHold: 28, finalNamed: 20, volume: 28, rate: 20 / 28 },
    { id: 'H3', accountId: 'A1', market: 'USA', bookingType: 'GROUP', sailDate: '2024-11-01', status: 'OF', dtd: 360, dtdBand: 9, exactSize: 32, sizeBand: 3, departureMonth: 11, departurePeriod: 5, requestedAtHold: 32, finalNamed: 22, volume: 32, rate: 22 / 32 },
    { id: 'H4', accountId: 'A1', market: 'USA', bookingType: 'GROUP', sailDate: '2024-09-15', status: 'OF', dtd: 360, dtdBand: 9, exactSize: 35, sizeBand: 3, departureMonth: 9, departurePeriod: 5, requestedAtHold: 35, finalNamed: 25, volume: 35, rate: 25 / 35 },
  ];
  const vm = resolvePeerMatchViewModel({ target, peerHolds });
  assert.equal(vm.ready, true);
  assert.ok(vm.ladder.matchLevel >= 1);
  assert.ok(vm.scored.rate > 0.5);
  assert.ok(vm.peerRows.length >= 4);
  assert.ok(vm.bands.dtdBands.some((b) => b.active));
});

test('buildPeerObservationsAtDtd uses as-of hold', () => {
  const seriesList = [{
    groupId: 'H1',
    sailDateFrom: '2025-11-01',
    namedGuests: 24,
    days: [
      { changedDate: '2024-11-06', status: 'OF', requestedGuests: 30, namedGuests: 0 },
    ],
  }];
  const holds = buildPeerObservationsAtDtd(seriesList, 360);
  assert.equal(holds.length, 1);
  assert.equal(holds[0].rate, 0.8);
  assert.equal(holds[0].dtdBand, 9);
});
