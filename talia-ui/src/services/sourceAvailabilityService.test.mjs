import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DIRECT_B2B_FAIL_FAST_MS,
} from '../lib/directB2bFailFast.js';
import {
  OPTIMISTIC_PROBE_FAILURES_BEFORE_DOWN,
  OPTIMISTIC_STICKY_TTL_MS,
  SOURCE_IDS,
  TALIA_INTERNAL_PROBE_TIMEOUT_MS,
  humanizeSourceFailure,
  probeTimeoutMsForSource,
  resolveProbeAvailability,
} from './sourceAvailabilityService.js';

describe('source availability refresh contract', () => {
  const canRefresh = (status) => {
    if (status.policy === 'optimistic') {
      return !(status.checked === true && status.available === false);
    }
    return status.checked === true && status.available === true;
  };

  it('optimistic sources allow refresh until proven down', () => {
    assert.equal(canRefresh({ policy: 'optimistic', checked: false, available: false }), true);
    assert.equal(canRefresh({ policy: 'optimistic', checked: true, available: true }), true);
    assert.equal(canRefresh({ policy: 'optimistic', checked: true, available: false }), false);
  });

  it('strict sources require a successful probe before refresh', () => {
    assert.equal(canRefresh({ policy: 'strict', checked: false, available: false }), false);
    assert.equal(canRefresh({ policy: 'strict', checked: false, available: true }), false);
    assert.equal(canRefresh({ policy: 'strict', checked: true, available: false }), false);
    assert.equal(canRefresh({ policy: 'strict', checked: true, available: true }), true);
  });
});

describe('probe timeout split', () => {
  it('uses a longer timeout for internal Talia GraphQL and Synapse', () => {
    assert.equal(probeTimeoutMsForSource(SOURCE_IDS.TALIA_GRAPHQL), TALIA_INTERNAL_PROBE_TIMEOUT_MS);
    assert.equal(probeTimeoutMsForSource(SOURCE_IDS.AZURE_SYNAPSE), TALIA_INTERNAL_PROBE_TIMEOUT_MS);
    assert.equal(TALIA_INTERNAL_PROBE_TIMEOUT_MS > DIRECT_B2B_FAIL_FAST_MS, true);
  });

  it('keeps B2B on the short fail-fast timeout', () => {
    assert.equal(probeTimeoutMsForSource(SOURCE_IDS.B2B_READ), DIRECT_B2B_FAIL_FAST_MS);
    assert.equal(probeTimeoutMsForSource(SOURCE_IDS.B2B_WRITE), DIRECT_B2B_FAIL_FAST_MS);
  });
});

describe('optimistic probe hysteresis', () => {
  it('soft-fails stay available until the consecutive failure threshold', () => {
    let failures = 0;
    let available = false;
    for (let i = 1; i < OPTIMISTIC_PROBE_FAILURES_BEFORE_DOWN; i += 1) {
      const outcome = resolveProbeAvailability({
        policy: 'optimistic',
        consecutiveFailures: failures,
        ok: false,
      });
      failures = outcome.consecutiveFailures;
      available = outcome.available;
      assert.equal(outcome.softFail, true);
      assert.equal(outcome.available, true);
      assert.equal(outcome.checked, true);
      assert.equal(failures, i);
    }
  });

  it('marks optimistic sources down after consecutive failures', () => {
    const outcome = resolveProbeAvailability({
      policy: 'optimistic',
      consecutiveFailures: OPTIMISTIC_PROBE_FAILURES_BEFORE_DOWN - 1,
      ok: false,
    });
    assert.equal(outcome.softFail, false);
    assert.equal(outcome.available, false);
    assert.equal(outcome.checked, true);
    assert.equal(outcome.consecutiveFailures, OPTIMISTIC_PROBE_FAILURES_BEFORE_DOWN);
  });

  it('resets the failure streak on success', () => {
    const outcome = resolveProbeAvailability({
      policy: 'optimistic',
      consecutiveFailures: 2,
      ok: true,
    });
    assert.equal(outcome.available, true);
    assert.equal(outcome.consecutiveFailures, 0);
    assert.equal(outcome.softFail, false);
  });

  it('marks strict sources down on the first failure', () => {
    const outcome = resolveProbeAvailability({
      policy: 'strict',
      consecutiveFailures: 0,
      ok: false,
    });
    assert.equal(outcome.available, false);
    assert.equal(outcome.checked, true);
    assert.equal(outcome.softFail, false);
    assert.equal(outcome.consecutiveFailures, 1);
  });
});

describe('humanizeSourceFailure', () => {
  it('rewrites Failed to fetch into actionable copy', () => {
    const msg = humanizeSourceFailure('Failed to fetch');
    assert.match(msg, /Network unreachable/i);
    assert.match(msg, /4000/);
  });

  it('keeps unrelated messages', () => {
    assert.equal(humanizeSourceFailure('column missing'), 'column missing');
  });
});

describe('sticky TTL constant', () => {
  it('expires optimistic sticky-down within a short window', () => {
    assert.equal(OPTIMISTIC_STICKY_TTL_MS, 30_000);
    assert.ok(OPTIMISTIC_STICKY_TTL_MS < TALIA_INTERNAL_PROBE_TIMEOUT_MS * 5);
  });
});
