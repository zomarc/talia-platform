/**
 * Framework-level source availability (YES/NO).
 *
 * Owns the full source catalog and periodic fail-fast probes.
 * Refresh paths (useTableDataWithContext, trackedFetchGraphql) must ask
 * canRefresh() before fetching. Panels stay simple: declare requiredSources
 * (or accept the default talia_graphql) and render the framework error.
 *
 * Policy:
 * - internal (talia_graphql): optimistic — allow until proven down
 * - external (B2B, etc.): strict — allow only after a successful probe
 *
 * Probe hardening:
 * - Internal GraphQL/Synapse use a longer timeout than B2B fail-fast.
 * - Optimistic sources require consecutive probe failures before sticky-down.
 * - Sticky-down expires (OPTIMISTIC_STICKY_TTL_MS) so panels re-attempt.
 * - Failed probes schedule a short recovery re-probe (not only the 60s tick).
 * - Retry / ensureCanRefresh probes **only the required sources** — never waits
 *   on Synapse/B2B when the panel only needs Talia GraphQL.
 * - Successful fetches call reportSuccess so live traffic clears sticky-down.
 */

import {
  DIRECT_B2B_DEFAULT_ENDPOINT,
  DIRECT_B2B_FAIL_FAST_MS,
} from '../lib/directB2bFailFast.js';

export const SOURCE_IDS = Object.freeze({
  TALIA_GRAPHQL: 'talia_graphql',
  AZURE_SYNAPSE: 'azure_synapse',
  B2B_READ: 'celestyal_b2b_api_read',
  B2B_WRITE: 'celestyal_b2b_api_write',
});

/** Default for normal Talia panels (Supabase via GraphQL). */
export const DEFAULT_REQUIRED_SOURCES = Object.freeze([SOURCE_IDS.TALIA_GRAPHQL]);

export const B2B_READ_ALIASES = Object.freeze([
  SOURCE_IDS.B2B_READ,
  'celestyal_b2b_api',
]);

export const B2B_WRITE_ALIASES = Object.freeze([
  SOURCE_IDS.B2B_WRITE,
  'celestyal_b2b_api',
]);

/** Internal app API / Synapse-via-Talia probe abort (B2B stays at DIRECT_B2B_FAIL_FAST_MS). */
export const TALIA_INTERNAL_PROBE_TIMEOUT_MS = 10_000;
/** Optimistic sources: soft-fail until this many consecutive probe failures. */
export const OPTIMISTIC_PROBE_FAILURES_BEFORE_DOWN = 3;
/** After sticky-down, re-open optimistic sources so Retry / next fetch can try again. */
export const OPTIMISTIC_STICKY_TTL_MS = 30_000;
/** After a failed probe, re-check sooner than PROBE_INTERVAL_MS. */
export const PROBE_RECOVERY_MS = 5_000;

/** Fast tick: GraphQL + B2B only (Synapse is heavy — catalog interval only). */
const FAST_PROBE_SOURCE_IDS = Object.freeze([
  SOURCE_IDS.TALIA_GRAPHQL,
  SOURCE_IDS.B2B_READ,
  SOURCE_IDS.B2B_WRITE,
]);

const PROBE_INTERVAL_MS = 60_000;
const CATALOG_REFRESH_MS = 5 * 60_000;
const LIGHT_PROBE_QUERY = 'query { __typename }';

/** Turn browser / abort noise into actionable copy for panel errors. */
export const humanizeSourceFailure = (raw) => {
  const text = String(raw?.message || raw || '').trim();
  if (!text) return 'Unreachable.';
  const lower = text.toLowerCase();
  if (lower === 'failed to fetch' || lower.includes('networkerror') || lower.includes('load failed')) {
    return 'Network unreachable — check the local API (GraphQL :4000) is running, then Retry.';
  }
  if (lower.includes('timeout') || lower.includes('timed out') || lower.includes('abort')) {
    return `Timed out — ${text}. The API may be overloaded; Retry in a moment.`;
  }
  return text;
};

const SYNAPSE_STATUS_QUERY = `
  query SourceAvailabilitySynapse {
    synapseConnectionStatus {
      online
      server
      database
      lastChecked
      error
    }
  }
`;

const DATA_SOURCES_QUERY = `
  query SourceAvailabilityCatalog {
    dataSources {
      sourceName
      displayName
      connectionConfig
    }
  }
`;

const SOURCE_DEFS = [
  {
    id: SOURCE_IDS.TALIA_GRAPHQL,
    label: 'Talia GraphQL',
    role: 'Primary app API (Supabase via Kong)',
    policy: 'optimistic',
    kind: 'graphql_http',
    endpoint: '/api/graphql',
  },
  {
    id: SOURCE_IDS.AZURE_SYNAPSE,
    label: 'Azure Synapse SQL',
    role: 'Warehouse source for configured dataset sync',
    policy: 'optimistic',
    kind: 'synapse_status',
  },
  {
    id: SOURCE_IDS.B2B_READ,
    label: 'Celestyal B2B GraphQL (READ)',
    role: 'Direct source for availability panels',
    policy: 'strict',
    kind: 'graphql_http',
    endpoint: DIRECT_B2B_DEFAULT_ENDPOINT,
    aliases: B2B_READ_ALIASES,
  },
  {
    id: SOURCE_IDS.B2B_WRITE,
    label: 'Celestyal B2B GraphQL (WRITE)',
    role: 'Direct source for write operations',
    policy: 'strict',
    kind: 'graphql_http',
    endpoint: DIRECT_B2B_DEFAULT_ENDPOINT,
    aliases: B2B_WRITE_ALIASES,
  },
];

const createStatus = (def, overrides = {}) => ({
  id: def.id,
  sourceName: def.id,
  label: def.label,
  role: def.role,
  policy: def.policy,
  kind: def.kind,
  endpoint: def.endpoint || null,
  checked: false,
  available: false,
  consecutiveFailures: 0,
  detail: 'Status pending.',
  lastChecked: null,
  /** When sticky-down began (ms); used for optimistic TTL reopen. */
  downSince: null,
  ...overrides,
});

const normalizeSourceIds = (sourceIds) => {
  if (!sourceIds) return [...DEFAULT_REQUIRED_SOURCES];
  const list = Array.isArray(sourceIds) ? sourceIds : [sourceIds];
  return list.map((id) => String(id || '').trim()).filter(Boolean);
};

export const probeTimeoutMsForSource = (sourceId) => {
  if (sourceId === SOURCE_IDS.B2B_READ || sourceId === SOURCE_IDS.B2B_WRITE) {
    return DIRECT_B2B_FAIL_FAST_MS;
  }
  return TALIA_INTERNAL_PROBE_TIMEOUT_MS;
};

/**
 * Pure probe outcome → availability for unit tests and #applyProbeOutcome.
 */
export const resolveProbeAvailability = ({
  policy,
  consecutiveFailures = 0,
  ok,
  failureThreshold = OPTIMISTIC_PROBE_FAILURES_BEFORE_DOWN,
}) => {
  if (ok) {
    return {
      available: true,
      checked: true,
      consecutiveFailures: 0,
      softFail: false,
    };
  }
  const nextFailures = Math.max(0, Number(consecutiveFailures) || 0) + 1;
  if (policy === 'optimistic' && nextFailures < failureThreshold) {
    return {
      // Keep panels usable during transient blips; sticky-down only after threshold.
      available: true,
      checked: true,
      consecutiveFailures: nextFailures,
      softFail: true,
    };
  }
  return {
    available: false,
    checked: true,
    consecutiveFailures: nextFailures,
    softFail: false,
  };
};

class SourceAvailabilityService {
  constructor() {
    this.statuses = new Map();
    this.listeners = new Set();
    this.started = false;
    this.probeTimer = null;
    this.catalogTimer = null;
    this.recoveryTimers = new Map();
    /** @type {Map<string, Promise<void>>} */
    this.inFlightBySource = new Map();
    SOURCE_DEFS.forEach((def) => {
      this.statuses.set(def.id, createStatus(def));
    });
  }

  start() {
    if (this.started || typeof window === 'undefined') return;
    this.started = true;
    this.notify();
    this.refreshCatalogAndProbe();
    this.probeTimer = window.setInterval(() => {
      this.probeSources(FAST_PROBE_SOURCE_IDS).catch(() => {});
    }, PROBE_INTERVAL_MS);
    this.catalogTimer = window.setInterval(() => {
      this.refreshCatalogAndProbe().catch(() => {});
    }, CATALOG_REFRESH_MS);
  }

  stop() {
    if (this.probeTimer) window.clearInterval(this.probeTimer);
    if (this.catalogTimer) window.clearInterval(this.catalogTimer);
    this.probeTimer = null;
    this.catalogTimer = null;
    this.recoveryTimers.forEach((handle) => window.clearTimeout(handle));
    this.recoveryTimers.clear();
    this.started = false;
  }

  subscribe(listener) {
    this.listeners.add(listener);
    try {
      listener(this.getAllStatuses());
    } catch {
      // ignore
    }
    return () => this.listeners.delete(listener);
  }

  getAllStatuses() {
    return SOURCE_DEFS.map((def) => ({ ...this.statuses.get(def.id) }));
  }

  getSnapshot() {
    return Object.fromEntries(
      Array.from(this.statuses.entries()).map(([key, value]) => [key, { ...value }])
    );
  }

  resolveSourceId(sourceNameOrAliases) {
    const aliases = normalizeSourceIds(sourceNameOrAliases);
    for (const alias of aliases) {
      if (this.statuses.has(alias)) return alias;
      const def = SOURCE_DEFS.find((entry) => entry.aliases?.includes(alias));
      if (def) return def.id;
    }
    return aliases[0] || null;
  }

  getStatus(sourceNameOrAliases) {
    const id = this.resolveSourceId(sourceNameOrAliases);
    if (!id) {
      return createStatus(
        { id: null, label: 'Unknown', role: '', policy: 'strict', kind: 'unknown' },
        { detail: 'No source id.' }
      );
    }
    return { ...(this.statuses.get(id) || createStatus({ id, label: id, role: '', policy: 'strict', kind: 'unknown' })) };
  }

  /**
   * Framework YES/NO for refresh.
   * optimistic: YES until proven down (sticky TTL reopens after OPTIMISTIC_STICKY_TTL_MS)
   * strict: YES only after a successful probe
   */
  canRefresh(sourceNameOrAliases) {
    const ids = normalizeSourceIds(sourceNameOrAliases).map((id) => this.resolveSourceId(id) || id);
    if (!ids.length) return true;
    return ids.every((id) => {
      this.#expireOptimisticSticky(id);
      const status = this.getStatus(id);
      if (status.policy === 'optimistic') {
        return !(status.checked === true && status.available === false);
      }
      return status.checked === true && status.available === true;
    });
  }

  getUnavailableMessage(sourceNameOrAliases) {
    const ids = normalizeSourceIds(sourceNameOrAliases).map((id) => this.resolveSourceId(id) || id);
    const blocked = ids
      .map((id) => this.getStatus(id))
      .filter((status) => !this.canRefresh(status.id));
    if (!blocked.length) return null;
    return blocked
      .map((status) => `${status.label || status.id}: ${humanizeSourceFailure(status.detail || 'unavailable')}`)
      .join(' · ');
  }

  /**
   * Throw if any required source cannot refresh. Used by framework fetch paths.
   */
  assertCanRefresh(sourceNameOrAliases) {
    if (this.canRefresh(sourceNameOrAliases)) return;
    const error = new Error(
      this.getUnavailableMessage(sourceNameOrAliases) || 'Required data source unavailable — refresh skipped.'
    );
    error.code = 'SOURCE_UNAVAILABLE';
    error.sourceIds = normalizeSourceIds(sourceNameOrAliases);
    throw error;
  }

  /**
   * If sources are blocked, re-probe **only those sources** then re-assert.
   * Never waits on Synapse/B2B when the panel only needs Talia GraphQL.
   */
  async ensureCanRefresh(sourceNameOrAliases) {
    if (this.canRefresh(sourceNameOrAliases)) return;
    this.start();
    const ids = normalizeSourceIds(sourceNameOrAliases)
      .map((id) => this.resolveSourceId(id) || id)
      .filter(Boolean);
    await this.probeSources(ids);
    this.assertCanRefresh(sourceNameOrAliases);
  }

  reportSuccess(sourceName, detail = 'Reachable.') {
    const id = this.resolveSourceId(sourceName);
    if (!id) return;
    this.#clearRecovery(id);
    this.#patch(id, {
      checked: true,
      available: true,
      consecutiveFailures: 0,
      detail,
      downSince: null,
      lastChecked: new Date().toISOString(),
    });
  }

  reportFailure(sourceName, detail = 'Unreachable.') {
    const id = this.resolveSourceId(sourceName);
    if (!id) return;
    const prev = this.statuses.get(id);
    const policy = prev?.policy || 'strict';
    const outcome = resolveProbeAvailability({
      policy,
      consecutiveFailures: prev?.consecutiveFailures || 0,
      ok: false,
    });
    const human = humanizeSourceFailure(detail);
    const goingDown = !outcome.available && outcome.checked;
    this.#patch(id, {
      checked: outcome.checked,
      available: outcome.available,
      consecutiveFailures: outcome.consecutiveFailures,
      detail: outcome.softFail
        ? `Soft-fail ${outcome.consecutiveFailures}/${OPTIMISTIC_PROBE_FAILURES_BEFORE_DOWN}: ${human}`
        : human,
      downSince: goingDown ? (prev?.downSince || Date.now()) : null,
      lastChecked: new Date().toISOString(),
    });
    if (goingDown) {
      this.#scheduleRecovery(id);
    }
  }

  async refreshNow() {
    this.start();
    await this.refreshCatalogAndProbe();
    return this.getAllStatuses();
  }

  async refreshCatalogAndProbe() {
    await this.#loadCatalog();
    await this.probeAll();
  }

  /**
   * Probe a subset of sources (per-source in-flight coalesce).
   * Prefer this over probeAll for Retry / panel gates.
   */
  async probeSources(sourceIds = []) {
    const ids = [...new Set(
      (Array.isArray(sourceIds) ? sourceIds : [sourceIds])
        .map((id) => this.resolveSourceId(id) || id)
        .filter(Boolean)
    )];
    if (!ids.length) return;
    await Promise.all(ids.map((id) => this.#probeSourceId(id)));
  }

  /** Full catalog probe (includes Synapse). Used on start + catalog interval only. */
  async probeAll() {
    await this.probeSources(SOURCE_DEFS.map((def) => def.id));
  }

  async #probeSourceId(sourceId) {
    const existing = this.inFlightBySource.get(sourceId);
    if (existing) return existing;
    const def = SOURCE_DEFS.find((entry) => entry.id === sourceId);
    if (!def) return undefined;
    const promise = this.#probeDef(def)
      .catch(() => {})
      .finally(() => {
        this.inFlightBySource.delete(sourceId);
      });
    this.inFlightBySource.set(sourceId, promise);
    return promise;
  }

  /** Soft-reopen optimistic sticky-down after TTL so panels are not wedged forever. */
  #expireOptimisticSticky(sourceId) {
    const prev = this.statuses.get(sourceId);
    if (!prev || prev.policy !== 'optimistic') return;
    if (!(prev.checked === true && prev.available === false)) return;
    const since = Number(prev.downSince) || 0;
    if (!since || (Date.now() - since) < OPTIMISTIC_STICKY_TTL_MS) return;
    this.#patch(sourceId, {
      available: true,
      consecutiveFailures: 0,
      detail: `Sticky-down expired after ${OPTIMISTIC_STICKY_TTL_MS}ms — retrying.`,
      downSince: null,
      lastChecked: new Date().toISOString(),
    });
    this.#scheduleRecovery(sourceId);
  }

  /**
   * Infer required source ids from a GraphQL URL for framework gating.
   */
  inferSourcesForUrl(url = '/api/graphql') {
    const value = String(url || '').trim();
    if (!value || value.startsWith('/')) return [SOURCE_IDS.TALIA_GRAPHQL];
    try {
      const origin = typeof window !== 'undefined' ? window.location.origin : null;
      if (origin && new URL(value, origin).origin === origin) {
        return [SOURCE_IDS.TALIA_GRAPHQL];
      }
    } catch {
      // fall through
    }
    const read = this.getStatus(SOURCE_IDS.B2B_READ);
    const write = this.getStatus(SOURCE_IDS.B2B_WRITE);
    if (read.endpoint && value.startsWith(read.endpoint.replace(/\/$/, ''))) {
      return [SOURCE_IDS.B2B_READ];
    }
    if (write.endpoint && value.startsWith(write.endpoint.replace(/\/$/, ''))) {
      return [SOURCE_IDS.B2B_WRITE];
    }
    // Unknown external host → treat as strict B2B read dependency.
    if (/^https?:\/\//i.test(value)) return [SOURCE_IDS.B2B_READ];
    return [SOURCE_IDS.TALIA_GRAPHQL];
  }

  async #loadCatalog() {
    const timeoutMs = probeTimeoutMsForSource(SOURCE_IDS.TALIA_GRAPHQL);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch('/api/graphql', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: DATA_SOURCES_QUERY }),
        signal: controller.signal,
      });
      const payload = await response.json();
      const sources = payload?.data?.dataSources || [];
      const applyEndpoint = (aliases, sourceId, fallback) => {
        const match = aliases
          .map((name) => sources.find((source) => source.sourceName === name))
          .find(Boolean);
        const endpoint = match?.connectionConfig?.endpoint || fallback;
        this.#patch(sourceId, { endpoint });
      };
      applyEndpoint(B2B_READ_ALIASES, SOURCE_IDS.B2B_READ, DIRECT_B2B_DEFAULT_ENDPOINT);
      applyEndpoint(B2B_WRITE_ALIASES, SOURCE_IDS.B2B_WRITE, DIRECT_B2B_DEFAULT_ENDPOINT);
    } catch (error) {
      // Catalog failure does not mark talia_graphql down (probe will).
      this.#patch(SOURCE_IDS.B2B_READ, {
        checked: true,
        available: false,
        detail: `Catalog load failed: ${error?.message || error}`,
        lastChecked: new Date().toISOString(),
      });
    } finally {
      clearTimeout(timer);
    }
  }

  async #probeDef(def) {
    if (def.kind === 'synapse_status') {
      await this.#probeSynapse(def.id);
      return;
    }
    if (def.kind === 'graphql_http') {
      const status = this.statuses.get(def.id);
      const endpoint = status?.endpoint || def.endpoint;
      await this.#probeGraphqlHttp(def.id, endpoint);
    }
  }

  async #probeGraphqlHttp(sourceId, endpoint) {
    if (!endpoint) {
      this.reportFailure(sourceId, 'Endpoint not set.');
      return;
    }
    const timeoutMs = probeTimeoutMsForSource(sourceId);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ query: LIGHT_PROBE_QUERY }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const json = await response.json();
      if (json?.errors?.length) throw new Error(json.errors[0].message);
      this.#applyProbeOutcome(sourceId, {
        ok: true,
        detail: 'Probe OK.',
        endpoint,
      });
    } catch (error) {
      const timedOut = error?.name === 'AbortError' || controller.signal.aborted;
      this.#applyProbeOutcome(sourceId, {
        ok: false,
        detail: timedOut
          ? `Probe timed out after ${timeoutMs}ms`
          : (error?.message || 'Probe failed.'),
        endpoint,
      });
    } finally {
      clearTimeout(timer);
    }
  }

  async #probeSynapse(sourceId) {
    const timeoutMs = probeTimeoutMsForSource(sourceId);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch('/api/graphql', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: SYNAPSE_STATUS_QUERY }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const json = await response.json();
      if (json?.errors?.length) throw new Error(json.errors[0].message);
      const status = json?.data?.synapseConnectionStatus;
      const online = status?.online === true;
      this.#applyProbeOutcome(sourceId, {
        ok: online,
        detail: online
          ? `Probe OK${status?.server ? ` (${status.server})` : ''}.`
          : (status?.error || 'Synapse unreachable.'),
        endpoint: status?.server || null,
        lastChecked: status?.lastChecked || null,
      });
    } catch (error) {
      const timedOut = error?.name === 'AbortError' || controller.signal.aborted;
      this.#applyProbeOutcome(sourceId, {
        ok: false,
        detail: timedOut
          ? `Probe timed out after ${timeoutMs}ms`
          : (error?.message || 'Synapse probe failed.'),
      });
    } finally {
      clearTimeout(timer);
    }
  }

  #applyProbeOutcome(sourceId, { ok, detail, endpoint, lastChecked }) {
    const prev = this.statuses.get(sourceId);
    if (!prev) return;
    const outcome = resolveProbeAvailability({
      policy: prev.policy,
      consecutiveFailures: prev.consecutiveFailures || 0,
      ok,
    });
    const human = humanizeSourceFailure(detail);
    let nextDetail = human;
    if (!ok && outcome.softFail) {
      nextDetail = `Soft-fail ${outcome.consecutiveFailures}/${OPTIMISTIC_PROBE_FAILURES_BEFORE_DOWN}: ${human}`;
    }
    const goingDown = !ok && !outcome.available && outcome.checked;
    this.#patch(sourceId, {
      checked: outcome.checked,
      available: outcome.available,
      consecutiveFailures: outcome.consecutiveFailures,
      detail: nextDetail,
      downSince: ok ? null : (goingDown ? (prev.downSince || Date.now()) : prev.downSince),
      lastChecked: lastChecked || new Date().toISOString(),
      ...(endpoint !== undefined ? { endpoint } : {}),
    });
    if (ok) {
      this.#clearRecovery(sourceId);
      return;
    }
    if (!outcome.available && outcome.checked) {
      this.#scheduleRecovery(sourceId);
      return;
    }
    // Soft-fail: still schedule a faster recovery so we clear the soft counter.
    this.#scheduleRecovery(sourceId);
  }

  #scheduleRecovery(sourceId) {
    if (typeof window === 'undefined') return;
    this.#clearRecovery(sourceId);
    const handle = window.setTimeout(() => {
      this.recoveryTimers.delete(sourceId);
      const def = SOURCE_DEFS.find((entry) => entry.id === sourceId);
      if (!def) return;
      this.#probeDef(def).catch(() => {});
    }, PROBE_RECOVERY_MS);
    this.recoveryTimers.set(sourceId, handle);
  }

  #clearRecovery(sourceId) {
    if (typeof window === 'undefined') return;
    const handle = this.recoveryTimers.get(sourceId);
    if (handle) {
      window.clearTimeout(handle);
      this.recoveryTimers.delete(sourceId);
    }
  }

  #patch(sourceId, patch) {
    const prev = this.statuses.get(sourceId);
    if (!prev) return;
    this.statuses.set(sourceId, { ...prev, ...patch, id: sourceId, sourceName: sourceId });
    this.notify();
  }

  notify() {
    const all = this.getAllStatuses();
    this.listeners.forEach((listener) => {
      try {
        listener(all);
      } catch {
        // ignore
      }
    });
  }
}

const sourceAvailability = new SourceAvailabilityService();

export const initSourceAvailability = () => {
  sourceAvailability.start();
  return sourceAvailability;
};

export const getSourceAvailability = () => sourceAvailability;

export default sourceAvailability;
