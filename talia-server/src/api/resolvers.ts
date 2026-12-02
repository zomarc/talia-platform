// Enhanced GraphQL Resolvers for Talia Focus Management System

import { sampleData } from './schema.js';
import { supabaseDataService } from '../services/supabase.js';
import { synapseSyncService, isSynapseSyncDisabled } from '../services/synapse-sync.js';
import { googleSearchService } from '../services/google-search.js';
import { googleTrendsService } from '../services/google-trends.js';
import { googleTrendsService as googleTrendsApiService } from '../services/google-trends-service.js';
import { getCategories, getQueriesByCategory, ALL_QUERIES } from '../config/googleTrendsQueries.js';
import { syncInventoryStatusByDay } from '../services/inventory-status-sync.js';
import { SyncLogger } from '../services/sync-logger.js';
import { SyncOperation } from '../services/sync-operation.js';
import { syncEventEmitter } from '../services/sync-event-emitter.js';
import { getDateRangeConfigSummary, getDateRange } from '../config/date-range-config.js';
import { configService } from '../services/config-service.js';
import { shipPositionService } from '../services/ship-position-service.js';
import {
  getAvailableSyncConfigTableNames,
  getSyncConfigNameForTable,
  getSyncTypeForTable,
  hasSyncConfigForTable,
} from '../config/table-mappings.js';
import { fetchTableDateFacts as fetchTableDateFactsFromClient } from '../lib/integrationDateRange.js';
import { uiActivityMutationResolvers, uiActivityQueryResolvers } from './resolver-modules/uiActivityResolvers.js';
import { panelLineageMutationResolvers, panelLineageQueryResolvers } from './resolver-modules/panelLineageResolvers.js';
import { engineMutationResolvers, engineQueryResolvers } from './resolver-modules/engineResolvers.js';
import { requirementMutationResolvers, requirementQueryResolvers } from './resolver-modules/requirementResolvers.js';
import { functionalityMatrixMutationResolvers, functionalityMatrixQueryResolvers } from './resolver-modules/functionalityMatrixResolvers.js';
import { projectDocumentMutationResolvers, projectDocumentQueryResolvers } from './resolver-modules/projectDocumentResolvers.js';
import { projectPlanMutationResolvers, projectPlanQueryResolvers } from './resolver-modules/projectPlanResolvers.js';
import { riskRegisterMutationResolvers, riskRegisterQueryResolvers } from './resolver-modules/riskRegisterResolvers.js';
import { portCityQueryResolvers } from './resolver-modules/portCityResolvers.js';
import { sourceMrReviewQueryResolvers } from './resolver-modules/sourceMrReviewResolvers.js';
import { sourceMrPathQueryResolvers } from './resolver-modules/sourceMrPathResolvers.js';
import { userMutationResolvers, userQueryResolvers } from './resolver-modules/userResolvers.js';
import { statusQueryResolvers } from './resolver-modules/statusResolvers.js';
import { instanceConnectionQueryResolvers } from './resolver-modules/instanceConnectionResolvers.js';
import { refreshQueryResolvers } from './resolver-modules/refreshResolvers.js';
import { projectSummaryQueryResolvers } from './resolver-modules/projectSummaryResolvers.js';
import { metadataQueryResolvers } from './resolver-modules/metadataResolvers.js';
import { buildTableCatalogQueryResolvers } from './resolver-modules/tableCatalogResolvers.js';
import { buildTableDataQueryResolvers } from './resolver-modules/tableDataResolvers.js';
import { TALIA_INTEL_PROFILE_SCOPE, TALIA_SYSTEM_OWNER_KEY } from '../constants/taliaIntel.js';
import { getStgDomainCatalog, getStgQualityBaselineQueries } from '../config/stg-domain-catalog.js';
import { getCanonicalDataContracts } from '../config/canonical-data-contracts.js';
import { getExternalFeedContracts } from '../config/external-feed-contracts.js';
import {
  buildCurrentVsTarget,
  buildExternalFeedStatuses,
  buildPricingInventoryRecommendations
} from '../services/talia-intel-service.js';

// Helper function to check user permissions
const hasPermission = (userRole: string, requiredRole: string): boolean => {
  const roleHierarchy = {
    'GUEST': 0,
    'USER': 1,
    'MANAGER': 2,
    'ADMIN': 3
  };
  
  return roleHierarchy[userRole] >= roleHierarchy[requiredRole];
};

const normalizeUserRole = (role: any) => String(role || 'USER').toUpperCase();

/** Mutate Talia-owned intelligence (curves, target_profiles): MANAGER+ (and SUPER_USER if used). */
const canEditTaliaIntel = (context: any) => {
  const r = normalizeUserRole(context?.user?.role);
  if (r === 'SUPER_USER' || r === 'SUPERUSER') return true;
  return hasPermission(r, 'MANAGER');
};

const canManageInstanceConfig = (context: any) => {
  const r = normalizeUserRole(context?.user?.role);
  return r === 'SUPER_USER' || r === 'SUPERUSER' || hasPermission(r, 'ADMIN');
};

const SENSITIVE_CONFIG_KEY_PATTERN = /(password|secret|token|api[_-]?key|apikey|bearer|authorization|credential)/i;
const SEAWARE_READ_SOURCE = 'celestyal_b2b_api_read';
const SEAWARE_WRITE_SOURCE = 'celestyal_b2b_api_write';
const SEAWARE_LEGACY_SOURCE = 'celestyal_b2b_api';

const redactConnectionConfig = (value: any): any => {
  if (Array.isArray(value)) {
    return value.map(redactConnectionConfig);
  }
  if (!value || typeof value !== 'object') {
    return value;
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, entryValue]) => [
      key,
      SENSITIVE_CONFIG_KEY_PATTERN.test(key) ? '[redacted]' : redactConnectionConfig(entryValue)
    ])
  );
};

const mergeConnectionConfigUpdate = (existing: any, updates: any): any => {
  const base = existing && typeof existing === 'object' && !Array.isArray(existing) ? existing : {};
  const patch = updates && typeof updates === 'object' && !Array.isArray(updates) ? updates : {};
  const merged: any = { ...base };
  Object.entries(patch).forEach(([key, value]) => {
    if (value === '[redacted]') {
      return;
    }
    if (
      value &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      base[key] &&
      typeof base[key] === 'object' &&
      !Array.isArray(base[key])
    ) {
      merged[key] = mergeConnectionConfigUpdate(base[key], value);
      return;
    }
    merged[key] = value;
  });
  return merged;
};

const isUatEndpoint = (value: any): boolean => {
  const endpoint = String(value || '').toLowerCase();
  return endpoint.includes('uat.b2b.celestyal.com');
};

const currentUserKey = (context: any) =>
  context?.user?.id != null && context.user.id !== '' ? String(context.user.id) : null;

const intelAuditStamp = (context: any) => {
  const id = currentUserKey(context);
  const email = context?.user?.email ? String(context.user.email) : '';
  if (id && email) return `${id} (${email})`;
  return id || email || 'unknown';
};

// Helper function to filter data based on user role
const filterDataByRole = (data: any[], userRole: string, roleField?: string) => {
  if (!userRole) return data;
  
  // For now, return all data. In production, implement role-based filtering
  return data;
};

const mapDbInventoryItemToGraphQL = (row: any) => ({
  id: row.id,
  localKey: row.local_key,
  sailCode: row.sail_code,
  referenceSailCode: row.reference_sail_code,
  sailingRole: row.sailing_role,
  parentInventoryItemId: row.parent_inventory_item_id,
  isOperational: row.is_operational,
  mmsi: row.mmsi,
  imoNumber: row.imo_number,
  shipCode: row.ship_code,
  shipName: row.ship_name,
  masterSailId: row.master_sail_id,
  packageId: row.package_id,
  sourceTable: row.source_table,
  sourceRowId: row.source_row_id,
  metadata: row.metadata || {},
  createdAt: row.created_at,
  updatedAt: row.updated_at
});

const mapDbInventoryMemoToGraphQL = (row: any) => ({
  id: row.id,
  inventoryItemId: row.inventory_item_id,
  memoText: row.memo_text,
  memoType: row.memo_type,
  createdBy: row.created_by,
  createdAt: row.created_at,
  updatedAt: row.updated_at
});

const profileScopeToGraphQL = (raw: any) => {
  const u = String(raw || 'SYSTEM').toUpperCase();
  if (u === 'SYSTEM') return 'SYSTEM';
  if (u === 'GLOBAL') return 'GLOBAL';
  return 'USER';
};

const seriesIdentityKey = (s: { kind?: string; modelKey?: any; profileScope?: any; ownerKey?: any }) => {
  const kind = String(s.kind || '').toUpperCase();
  const modelKey = s.modelKey || '';
  const ps = profileScopeToGraphQL(s.profileScope);
  const ok = s.ownerKey != null && s.ownerKey !== '' ? String(s.ownerKey) : '';
  return `${kind}::${modelKey}::${ps}::${ok}`;
};

const groupProfileSeriesRows = (inventoryItemId: number, rows: any[]) => {
  const grouped = new Map<string, any>();
  rows.forEach((row) => {
    const kind = String(row.series_kind || '').toUpperCase();
    const modelKey = row.model_key || null;
    const profileScope = profileScopeToGraphQL(row.profile_scope);
    const ownerKey = row.owner_key != null && row.owner_key !== '' ? String(row.owner_key) : null;
    const key = seriesIdentityKey({ kind, modelKey, profileScope, ownerKey });
    if (!grouped.has(key)) {
      grouped.set(key, {
        inventoryItemId,
        kind,
        modelKey,
        modelLabel: row.model_label || null,
        profileScope,
        ownerKey,
        lastEditedBy: row.last_edited_by || null,
        points: []
      });
    } else if (row.last_edited_by) {
      const g = grouped.get(key);
      if (g && !g.lastEditedBy) g.lastEditedBy = row.last_edited_by;
    }
    grouped.get(key).points.push({
      pointOrder: row.point_order ?? 0,
      weekLabel: row.week_label,
      weeksUntilSailing: row.weeks_until_sailing,
      valueBookings: row.value_bookings != null ? Number(row.value_bookings) : null,
      valueGuests: row.value_guests != null ? Number(row.value_guests) : null,
      asOfDate: row.as_of_date || null,
      source: row.source || null,
      metadata: row.metadata || {}
    });
  });
  return Array.from(grouped.values())
    .map((series) => ({
      ...series,
      points: (series.points || []).sort((a: any, b: any) => (a.pointOrder || 0) - (b.pointOrder || 0))
    }))
    .sort((a, b) => {
      if (a.kind === b.kind) return String(a.modelKey || '').localeCompare(String(b.modelKey || ''));
      return String(a.kind).localeCompare(String(b.kind));
    });
};

const decodeHtml = (value: string) => (
  String(value || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/<!\[CDATA\[(.*?)\]\]>/g, '$1')
    .trim()
);

const extractTag = (xml: string, tagName: string) => {
  const regex = new RegExp(`<${tagName}>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const match = xml.match(regex);
  return match ? decodeHtml(match[1]) : '';
};

const fetchPortNewsItems = async (port: string, limit = 5) => {
  const safePort = String(port || '').trim();
  if (!safePort) return [];

  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(`${safePort} port`)}&hl=en-US&gl=US&ceid=US:en`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) return [];
    const xml = await response.text();
    const items = xml.match(/<item>[\s\S]*?<\/item>/gi) || [];
    return items.slice(0, Math.max(1, Math.min(10, limit))).map((item, index) => {
      const title = extractTag(item, 'title') || 'Untitled';
      const link = extractTag(item, 'link') || '';
      const publishedAt = extractTag(item, 'pubDate') || null;
      const source = extractTag(item, 'source') || 'Google News';
      const description = extractTag(item, 'description') || null;
      return {
        id: `${safePort}-${index}-${link || title}`,
        title,
        url: link,
        source,
        publishedAt,
        summary: description,
        port: safePort
      };
    }).filter((row) => row.url);
  } catch (error) {
    console.warn(`[portNews] Failed to fetch news for ${safePort}:`, (error as any)?.message || error);
    return [];
  } finally {
    clearTimeout(timeout);
  }
};

const PUBLIC_ITINERARY_CATALOG_TTL_MS = 12 * 60 * 60 * 1000;
let publicItineraryCatalogCache: {
  expiresAt: number;
  items: Array<{
    url: string;
    title: string;
    description: string;
    image: string;
    durationNights: number | null;
    slug: string;
  }>;
} | null = null;

const getPublicMeta = (html: string, key: string, attr: 'property' | 'name') => {
  const pattern = new RegExp(`<meta[^>]+${attr}=["']${key}["'][^>]+content=["']([^"']+)["']`, 'i');
  const match = html.match(pattern);
  return match?.[1]
    ? match[1]
      .replace(/&amp;/g, '&')
      .replace(/&#x26;/gi, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, '\'')
      .trim()
    : '';
};

const getDurationNights = (value: string) => {
  const match = value.match(/(\d{1,2})\s*night/i);
  return match ? Number(match[1]) : null;
};

const getUrlSlug = (urlValue: string) => {
  try {
    const pathname = new URL(urlValue).pathname;
    const parts = pathname.split('/').filter(Boolean);
    return parts[parts.length - 1] || '';
  } catch {
    return '';
  }
};

const normalizeImageUrl = (value: string) => {
  const raw = (value || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith('//')) return `https:${raw}`;
  return '';
};

const isUsefulImage = (value: string) => {
  const v = value.toLowerCase();
  return v.includes('.jpg') || v.includes('.jpeg') || v.includes('.png') || v.includes('.webp');
};

const fetchPublicItineraryCatalog = async (limit = 120) => {
  const now = Date.now();
  if (publicItineraryCatalogCache && publicItineraryCatalogCache.expiresAt > now) {
    return publicItineraryCatalogCache.items;
  }

  const maxPages = Math.max(10, Math.min(200, Number(limit || 120)));
  const sitemapResponse = await fetch('https://celestyal.com/sitemap.xml', {
    headers: { 'User-Agent': 'Talia-Public-Itinerary-Catalog/1.0' },
  });
  if (!sitemapResponse.ok) {
    throw new Error(`Failed to fetch sitemap: ${sitemapResponse.status}`);
  }

  const sitemapXml = await sitemapResponse.text();
  const locMatches = Array.from(sitemapXml.matchAll(/<loc>(.*?)<\/loc>/g)).map((match) => match[1]);
  const itineraryUrls = Array.from(new Set(
    locMatches
      .map((urlValue) => (urlValue || '').trim())
      .filter((urlValue) =>
        /https:\/\/celestyal\.com\/gb\/our-cruises\/[^/?#]+$/i.test(urlValue)
      )
  )).slice(0, maxPages);

  const items: Array<{
    url: string;
    title: string;
    description: string;
    image: string;
    durationNights: number | null;
    slug: string;
  }> = [];

  for (const urlValue of itineraryUrls) {
    try {
      const pageResponse = await fetch(urlValue, {
        headers: { 'User-Agent': 'Talia-Public-Itinerary-Catalog/1.0' },
        signal: AbortSignal.timeout(12000),
      });
      if (!pageResponse.ok) continue;
      const pageHtml = await pageResponse.text();
      const title = getPublicMeta(pageHtml, 'og:title', 'property');
      const description = getPublicMeta(pageHtml, 'og:description', 'property')
        || getPublicMeta(pageHtml, 'description', 'name');
      const image = getPublicMeta(pageHtml, 'og:image', 'property')
        || getPublicMeta(pageHtml, 'twitter:image', 'name');
      if (!title || !image) continue;

      items.push({
        url: urlValue,
        title,
        description,
        image,
        durationNights: getDurationNights(title),
        slug: getUrlSlug(urlValue),
      });
    } catch {
      // skip pages that timeout/fail
    }
  }

  publicItineraryCatalogCache = {
    expiresAt: now + PUBLIC_ITINERARY_CATALOG_TTL_MS,
    items,
  };
  return items;
};

const fetchPublicImagePool = async (limit = 20) => {
  const maxPages = Math.max(3, Math.min(40, Number(limit || 20)));
  const sources = [
    { page: 'https://www.tui.co.uk/cruise/deals/next-summer', label: 'TUI Cruise Deals' },
    { page: 'https://www.virginvoyages.com/cruise-deals', label: 'Virgin Voyages Deals' },
    { page: 'https://www.royalcaribbean.com/gbr/en/cruise-deals', label: 'Royal Caribbean Deals' },
    { page: 'https://www.celebritycruises.com/cruise-deals', label: 'Celebrity Cruises Deals' },
  ];

  const items: Array<{ sourcePage: string; sourceLabel: string; imageUrl: string; title: string }> = [];
  for (const source of sources.slice(0, maxPages)) {
    try {
      const pageResponse = await fetch(source.page, {
        headers: { 'User-Agent': 'Talia-Public-Image-Pool/1.0' },
        signal: AbortSignal.timeout(12000),
      });
      if (!pageResponse.ok) continue;
      const html = await pageResponse.text();

      const ogImage = normalizeImageUrl(getPublicMeta(html, 'og:image', 'property'));
      const twitterImage = normalizeImageUrl(getPublicMeta(html, 'twitter:image', 'name'));
      const title = getPublicMeta(html, 'og:title', 'property') || source.label;
      const candidates = Array.from(new Set([ogImage, twitterImage].filter(Boolean)));

      candidates.forEach((imageUrl) => {
        if (!isUsefulImage(imageUrl)) return;
        items.push({
          sourcePage: source.page,
          sourceLabel: source.label,
          imageUrl,
          title,
        });
      });
    } catch {
      // best effort only
    }
  }

  return Array.from(new Map(items.map((item) => [item.imageUrl, item])).values());
};

const weatherCodeLabel = (code: number | null | undefined) => {
  const weatherMap: Record<number, string> = {
    0: 'Clear',
    1: 'Mainly clear',
    2: 'Partly cloudy',
    3: 'Overcast',
    45: 'Fog',
    48: 'Fog',
    51: 'Light drizzle',
    53: 'Drizzle',
    55: 'Dense drizzle',
    61: 'Light rain',
    63: 'Rain',
    65: 'Heavy rain',
    71: 'Light snow',
    73: 'Snow',
    75: 'Heavy snow',
    80: 'Rain showers',
    81: 'Rain showers',
    82: 'Heavy showers',
    95: 'Thunderstorm'
  };
  if (code == null) return 'Unknown';
  return weatherMap[code] || 'Unknown';
};

const fetchWeatherPoint = async (latitude: number, longitude: number, date?: string | null) => {
  const lat = Number(latitude);
  const lon = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

  const today = new Date().toISOString().slice(0, 10);
  const targetDate = String(date || '').trim() || null;
  const isArchive = Boolean(targetDate && targetDate < today);
  const endpoint = isArchive
    ? 'https://archive-api.open-meteo.com/v1/archive'
    : 'https://api.open-meteo.com/v1/forecast';
  const query = isArchive
    ? `daily=weather_code,temperature_2m_max,wind_speed_10m_max&start_date=${targetDate}&end_date=${targetDate}`
    : 'current=temperature_2m,wind_speed_10m,weather_code';
  const url = `${endpoint}?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&${query}&timezone=GMT`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  const fetchFallbackWeather = async () => {
    const fallbackUrl = `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`;
    const fallbackResponse = await fetch(fallbackUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'talia-local/0.1 (+https://localhost)'
      }
    });
    if (!fallbackResponse.ok) return null;
    const fallbackPayload: any = await fallbackResponse.json();
    const first = fallbackPayload?.properties?.timeseries?.[0];
    const instant = first?.data?.instant?.details || null;
    if (!instant) return null;
    const description =
      first?.data?.next_1_hours?.summary?.symbol_code ||
      first?.data?.next_6_hours?.summary?.symbol_code ||
      first?.data?.next_12_hours?.summary?.symbol_code ||
      'Current conditions';
    const temperature = Number.isFinite(Number(instant?.air_temperature)) ? Number(instant.air_temperature) : null;
    const windMs = Number.isFinite(Number(instant?.wind_speed)) ? Number(instant.wind_speed) : null;
    const windSpeed = Number.isFinite(windMs) ? windMs * 3.6 : null;
    return {
      label: `${String(description).replace(/_/g, ' ')} (live)`,
      code: null,
      temperature,
      windSpeed,
      date: first?.time || today
    };
  };

  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      return await fetchFallbackWeather();
    }
    const payload: any = await response.json();
    if (payload?.error) {
      return await fetchFallbackWeather();
    }
    if (isArchive) {
      const daily = payload?.daily;
      const code = Array.isArray(daily?.weather_code) ? Number(daily.weather_code[0]) : null;
      const temperature = Array.isArray(daily?.temperature_2m_max) ? Number(daily.temperature_2m_max[0]) : null;
      const windSpeed = Array.isArray(daily?.wind_speed_10m_max) ? Number(daily.wind_speed_10m_max[0]) : null;
      if (code == null && temperature == null && windSpeed == null) {
        return await fetchFallbackWeather();
      }
      return {
        label: weatherCodeLabel(code),
        code,
        temperature: Number.isFinite(temperature) ? temperature : null,
        windSpeed: Number.isFinite(windSpeed) ? windSpeed : null,
        date: targetDate
      };
    }
    const current = payload?.current;
    if (!current) return await fetchFallbackWeather();
    const code = Number.isFinite(Number(current.weather_code)) ? Number(current.weather_code) : null;
    const temperature = Number.isFinite(Number(current.temperature_2m)) ? Number(current.temperature_2m) : null;
    const windSpeed = Number.isFinite(Number(current.wind_speed_10m)) ? Number(current.wind_speed_10m) : null;
    return {
      label: weatherCodeLabel(code),
      code,
      temperature,
      windSpeed,
      date: today
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
};

const getOperationMetadataKeysForTable = (tableName: string): string[] => {
  // Prefer config-format names used by current sync configuration,
  // while still supporting legacy sync-type/table-name records.
  return Array.from(
    new Set([
      getSyncConfigNameForTable(tableName),
      getSyncTypeForTable(tableName),
      tableName
    ])
  );
};

const fetchTableDateFacts = (args: {
  tableName: string;
  rowCount: number;
  configuredRange?: { min: string | null; max: string | null } | null;
  includeSailCoverage?: boolean;
}) => fetchTableDateFactsFromClient(supabaseDataService.client, args);

// Older graphql-server images may ship a FocusType enum without ROLE; Postgres can still store type='role'.
// Resolvers filter using raw DB rows (before this mapper); only the GraphQL `type` field is adjusted here.
const legacyFocusEnumWithoutRole = () =>
  process.env.TALIA_GRAPHQL_LEGACY_FOCUS_ENUM === '1' ||
  process.env.TALIA_GRAPHQL_LEGACY_FOCUS_ENUM === 'true';

// Helper function to map database focus to GraphQL Focus format
const mapDbFocusToGraphQL = (dbFocus: any) => {
  if (!dbFocus) return null;
  
  // Extract components from layout_data if it exists
  const layoutData = dbFocus.layout_data || {};
  const components = layoutData.components || [];
  
  // Use first assigned role as the primary role, or default to ADMIN
  const primaryRole = dbFocus.assigned_roles && dbFocus.assigned_roles.length > 0 
    ? dbFocus.assigned_roles[0].toUpperCase() 
    : 'ADMIN';

  const rawType = dbFocus.type ? String(dbFocus.type).toUpperCase() : 'STANDARD';
  let graphqlType = rawType;
  if (legacyFocusEnumWithoutRole() && graphqlType === 'ROLE') {
    graphqlType = 'STANDARD';
  }
  
  return {
    id: dbFocus.id,
    name: dbFocus.name,
    description: dbFocus.description || null,
    type: graphqlType,
    role: primaryRole,
    assignedRoles: (dbFocus.assigned_roles || []).map((r: string) => String(r).toUpperCase()),
    assignedUserId: dbFocus.assigned_user_id || null,
    components: components.map((comp: any, index: number) => ({
      id: comp.id || `comp-${index}`,
      type: comp.type || 'TABLE',
      position: comp.position || { x: 0, y: 0, width: 6, height: 4 },
      settings: comp.settings || null,
      dataSource: comp.dataSource || null
    })),
    layoutData: layoutData,
    createdBy: dbFocus.created_by || '',
    createdAt: dbFocus.created_at || new Date().toISOString(),
    updatedAt: dbFocus.updated_at || dbFocus.created_at || new Date().toISOString(),
    isPublic: dbFocus.is_standard || false,
    sortOrder: Number.isFinite(Number(dbFocus.sort_order)) ? Number(dbFocus.sort_order) : 0,
    isLegacy: dbFocus.is_legacy === true
  };
};

// Hoist Dockview JSON from the first component (GraphQL transport) into layout_data.dockviewLayout,
// matching updateFocus so createFocus persists full layouts.
const layoutDataFromFocusComponentsInput = (rawComponents: any[]) => {
  let components: any[];
  try {
    components = Array.isArray(rawComponents) ? JSON.parse(JSON.stringify(rawComponents)) : [];
  } catch {
    components = [];
  }

  const layoutData: any = { components };

  if (components.length > 0 && components[0]?.settings?._dockviewLayout) {
    const dockviewLayout = components[0].settings._dockviewLayout;
    delete components[0].settings._dockviewLayout;
    const rest = components[0].settings;
    if (rest && typeof rest === 'object' && Object.keys(rest).length === 0) {
      components[0].settings = null;
    }
    if (dockviewLayout) {
      layoutData.dockviewLayout = dockviewLayout;
    }
  }

  return layoutData;
};

// Helper function to map GraphQL FocusInput to database format
const mapGraphQLFocusToDb = (input: any, createdBy?: string) => {
  const layoutData = layoutDataFromFocusComponentsInput(input.components || []);
  
  const assignedRoles = input.assignedRoles || (input.role ? [input.role] : []);
  
  return {
    name: input.name,
    description: input.description || null,
    type: input.type ? input.type.toLowerCase() : 'standard',
    isStandard: input.isPublic !== undefined ? input.isPublic : (input.isStandard || false),
    assignedRoles: assignedRoles.map((r: string) => r.toUpperCase()),
    assignedUserId: input.assignedUserId || null,
    isDefault: input.isDefault || false,
    isActive: input.isActive !== undefined ? input.isActive : true,
    createdBy: createdBy,
    layoutData: layoutData
  };
};

const APPEARANCE_SETTINGS_CATEGORY = 'ui_appearance';
const THEME_REGISTRY_SETTING_KEY = 'theme_registry';
const THEME_ASSET_OVERRIDES_SETTING_KEY = 'theme_asset_overrides';
const COLUMN_TERMINOLOGY_DEFINITIONS_KEY = 'column_terminology_definitions';
const USER_PROFILE_CATEGORY = 'ui_profile';
const ROLE_CRITERIA_KEY_PREFIX = 'role_criteria:';
const ROLE_COMPONENT_OPS_KEY_PREFIX = 'role_component_ops:';
const ROLE_APPEARANCE_THEMES_KEY_PREFIX = 'role_appearance_themes:';
const GAME_SETTINGS_CATEGORY = 'ui_game';
const DEFAULT_GAME_ID = 'breakout';
const INTEGRATIONS_CATEGORY = 'integrations';
const AIS_PROVIDER_SETTING_KEY = 'ais_provider_keys';

const appearanceKey = (base: string, userId?: string | null) =>
  userId ? `${base}:${userId}` : base;

const gameSettingKey = (base: string, userId?: string | null) =>
  userId ? `${base}:${userId}` : base;

const normalizeGameId = (value: any) => String(value || DEFAULT_GAME_ID).trim().toLowerCase();
const normalizeUserId = (value: any) => String(value || 'dev-user-1').trim();
const userProfileStateKey = (userId: string) => `state:${normalizeUserId(userId)}`;
const normalizeRoleKey = (value: any) => {
  const role = String(value || 'USER').trim().toUpperCase();
  if (role === 'SUPERUSER') return 'SUPER_USER';
  return role || 'USER';
};
const roleCriteriaKey = (role: string) => `${ROLE_CRITERIA_KEY_PREFIX}${normalizeRoleKey(role)}`;
const roleComponentOpsKey = (role: string) => `${ROLE_COMPONENT_OPS_KEY_PREFIX}${normalizeRoleKey(role)}`;
const roleAppearanceThemesKey = (role: string) =>
  `${ROLE_APPEARANCE_THEMES_KEY_PREFIX}${normalizeRoleKey(role)}`;

const normalizeAllowedThemeKeys = (raw: any) => {
  const obj = asPlainObject(raw);
  const list = Array.isArray(obj.allowedThemeKeys)
    ? obj.allowedThemeKeys
    : Array.isArray(raw)
      ? raw
      : [];
  const keys = list
    .map((k: any) => String(k || '').trim())
    .filter((k: string) => k.length > 0);
  return [...new Set(keys)];
};

const asPlainObject = (raw: any) => (
  raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
);

/** Keep sibling components and sibling panel-instance view maps when a patch arrives. */
const mergeUserComponentOptions = (current: any, patch: any) => {
  const base = asPlainObject(current);
  const incoming = asPlainObject(patch);
  const out: Record<string, any> = { ...base };
  Object.keys(incoming).forEach((id) => {
    const prevEntry = asPlainObject(base[id]);
    const nextEntry = asPlainObject(incoming[id]);
    const mergedEntry: Record<string, any> = { ...prevEntry, ...nextEntry };
    if (nextEntry.instances && typeof nextEntry.instances === 'object') {
      mergedEntry.instances = {
        ...asPlainObject(prevEntry.instances),
        ...asPlainObject(nextEntry.instances),
      };
    }
    out[id] = mergedEntry;
  });
  return out;
};

/** Role baseline + user deltas; adminOverride (if present) wins entirely for criteria. */
const mergeEffectiveCriteria = (roleCriteria: any, userState: any) => {
  const role = asPlainObject(roleCriteria);
  const state = asPlainObject(userState);
  const override = asPlainObject(state.adminCriteriaOverride);
  if (Object.keys(override).length > 0) {
    return { ...role, ...override };
  }
  const deltas = asPlainObject(state.globalCriteria);
  return { ...role, ...deltas };
};

const gameScoreKey = (gameId: string, userId: string) => `score:${normalizeGameId(gameId)}:${normalizeUserId(userId)}`;

const normalizeColumnTerminologyDefinitions = (raw: any) => {
  const list = Array.isArray(raw)
    ? raw
    : (raw && typeof raw === 'object' ? Object.values(raw) : []);
  return list
    .map((entry: any) => {
      const field = String(entry?.field || '').trim();
      if (!field) return null;
      return {
        field,
        shortLabel: String(entry?.shortLabel || '').trim(),
        longLabel: String(entry?.longLabel || '').trim(),
        userDefinition: String(entry?.userDefinition || '').trim(),
        adminDefinition: String(entry?.adminDefinition || '').trim(),
        updatedAt: entry?.updatedAt ? String(entry.updatedAt) : null,
        updatedBy: entry?.updatedBy ? String(entry.updatedBy) : null,
      };
    })
    .filter(Boolean);
};

const columnTerminologyContentEqual = (left: any, right: any) => (
  String(left?.shortLabel || '') === String(right?.shortLabel || '')
  && String(left?.longLabel || '') === String(right?.longLabel || '')
  && String(left?.userDefinition || '') === String(right?.userDefinition || '')
  && String(left?.adminDefinition || '') === String(right?.adminDefinition || '')
);

const mergeColumnTerminologyDefinitions = (
  existingRaw: any,
  incomingRaw: any,
  auditBy: string
) => {
  const existing = normalizeColumnTerminologyDefinitions(existingRaw);
  const incoming = normalizeColumnTerminologyDefinitions(incomingRaw);
  const byField = new Map(existing.map((entry: any) => [entry.field, entry]));
  const now = new Date().toISOString();

  incoming.forEach((entry: any) => {
    const previous = byField.get(entry.field);
    if (previous && columnTerminologyContentEqual(previous, entry)) {
      byField.set(entry.field, {
        ...entry,
        updatedAt: previous.updatedAt || null,
        updatedBy: previous.updatedBy || null,
      });
      return;
    }
    byField.set(entry.field, {
      ...entry,
      updatedAt: now,
      updatedBy: auditBy,
    });
  });

  return Array.from(byField.values()).sort((left: any, right: any) => (
    String(left.field).localeCompare(String(right.field))
  ));
};

const normalizeIntegrationValue = (value: any) => {
  if (value === undefined) return undefined;
  if (value === null) return null;
  const trimmed = String(value).trim();
  return trimmed ? trimmed : null;
};

const mapIntegrationSettings = (raw: any) => {
  const config = raw && typeof raw === 'object' ? raw : {};
  return {
    aisstreamApiKeyPresent: Boolean(config.aisstreamApiKey),
    aishubUsername: config.aishubUsername || null,
    vesselfinderApiKeyPresent: Boolean(config.vesselfinderApiKey),
    marinetrafficApiKeyPresent: Boolean(config.marinetrafficApiKey),
  };
};

const mapDataSourceToGraphQL = (s: any) => ({
  id: s.id,
  sourceName: s.source_name,
  displayName: s.display_name,
  sourceType: s.source_type,
  isActive: s.is_active,
  isAvailable: s.is_available,
  healthStatus: s.health_status,
  lastHealthCheck: s.last_health_check,
  description: s.description,
  connectionConfig: redactConnectionConfig(s.connection_config || {})
});

const mapBreakoutScorePayload = (raw: any, userId: string) => {
  const normalized = raw && typeof raw === 'object' ? raw : {};
  const highScore = Number.isFinite(Number(normalized.highScore)) ? Number(normalized.highScore) : 0;
  const lastScore = Number.isFinite(Number(normalized.lastScore)) ? Number(normalized.lastScore) : 0;
  return {
    userId,
    highScore: Math.max(0, Math.floor(highScore)),
    lastScore: Math.max(0, Math.floor(lastScore)),
    updatedAt: typeof normalized.updatedAt === 'string' ? normalized.updatedAt : null
  };
};

const mapGameScorePayload = (raw: any, gameId: string, userId: string) => {
  const normalized = raw && typeof raw === 'object' ? raw : {};
  const highScore = Number.isFinite(Number(normalized.highScore)) ? Number(normalized.highScore) : 0;
  const lastScore = Number.isFinite(Number(normalized.lastScore)) ? Number(normalized.lastScore) : 0;
  return {
    gameId: normalizeGameId(normalized.gameId || gameId),
    userId: normalizeUserId(normalized.userId || userId),
    highScore: Math.max(0, Math.floor(highScore)),
    lastScore: Math.max(0, Math.floor(lastScore)),
    updatedAt: typeof normalized.updatedAt === 'string' ? normalized.updatedAt : null
  };
};

const toBreakoutScorePayload = (gameScore: any) => ({
  userId: normalizeUserId(gameScore?.userId),
  highScore: Math.max(0, Math.floor(Number(gameScore?.highScore || 0))),
  lastScore: Math.max(0, Math.floor(Number(gameScore?.lastScore || 0))),
  updatedAt: typeof gameScore?.updatedAt === 'string' ? gameScore.updatedAt : null
});

const extractBreakoutLeaderboardRows = (settingsRows: any[]) => {
  const rows = Array.isArray(settingsRows) ? settingsRows : [];
  return rows
    .filter((row) => String(row?.setting_key || '').startsWith('breakout_score'))
    .map((row) => {
      const settingKey = String(row?.setting_key || '');
      const inferredUserId = settingKey.includes(':')
        ? settingKey.slice(settingKey.indexOf(':') + 1).trim()
        : 'dev-user-1';
      const mapped = mapBreakoutScorePayload(row?.setting_value, inferredUserId);
      return mapped;
    })
    .filter((entry) => entry.userId);
};

const extractGameLeaderboardRows = (settingsRows: any[], gameId: string) => {
  const normalizedGameId = normalizeGameId(gameId);
  const rows = Array.isArray(settingsRows) ? settingsRows : [];
  const keyPrefix = `score:${normalizedGameId}:`;
  const genericRows = rows
    .filter((row) => String(row?.setting_key || '').startsWith(keyPrefix))
    .map((row) => {
      const settingKey = String(row?.setting_key || '');
      const inferredUserId = settingKey.slice(keyPrefix.length).trim() || 'dev-user-1';
      return mapGameScorePayload(row?.setting_value, normalizedGameId, inferredUserId);
    });

  if (normalizedGameId !== DEFAULT_GAME_ID) {
    return genericRows.filter((entry) => entry.userId);
  }

  const legacyRows = rows
    .filter((row) => String(row?.setting_key || '').startsWith('breakout_score:'))
    .map((row) => {
      const settingKey = String(row?.setting_key || '');
      const inferredUserId = settingKey.slice('breakout_score:'.length).trim() || 'dev-user-1';
      return mapGameScorePayload(row?.setting_value, DEFAULT_GAME_ID, inferredUserId);
    });

  const deduped = new Map<string, any>();
  [...genericRows, ...legacyRows].forEach((entry) => {
    const existing = deduped.get(entry.userId);
    if (!existing) {
      deduped.set(entry.userId, entry);
      return;
    }
    const existingTime = Date.parse(existing.updatedAt || '') || 0;
    const currentTime = Date.parse(entry.updatedAt || '') || 0;
    if (currentTime >= existingTime) {
      deduped.set(entry.userId, entry);
    }
  });
  return Array.from(deduped.values()).filter((entry) => entry.userId);
};

const extractAllGameRows = (settingsRows: any[], gameId?: string | null) => {
  const rows = Array.isArray(settingsRows) ? settingsRows : [];
  const gameFilter = gameId ? normalizeGameId(gameId) : null;
  const genericRows = rows
    .filter((row) => String(row?.setting_key || '').startsWith('score:'))
    .map((row) => {
      const key = String(row?.setting_key || '');
      const parts = key.split(':');
      if (parts.length < 3) return null;
      const parsedGameId = normalizeGameId(parts[1] || DEFAULT_GAME_ID);
      const parsedUserId = normalizeUserId(parts.slice(2).join(':'));
      return mapGameScorePayload(row?.setting_value, parsedGameId, parsedUserId);
    })
    .filter(Boolean)
    .filter((entry: any) => !gameFilter || entry.gameId === gameFilter);

  const legacyRows = rows
    .filter((row) => String(row?.setting_key || '').startsWith('breakout_score:'))
    .map((row) => {
      const settingKey = String(row?.setting_key || '');
      const inferredUserId = settingKey.slice('breakout_score:'.length).trim() || 'dev-user-1';
      return mapGameScorePayload(row?.setting_value, DEFAULT_GAME_ID, inferredUserId);
    })
    .filter((entry: any) => !gameFilter || entry.gameId === gameFilter);

  const deduped = new Map<string, any>();
  [...genericRows, ...legacyRows].forEach((entry: any) => {
    const dedupeKey = `${entry.gameId}:${entry.userId}`;
    const existing = deduped.get(dedupeKey);
    if (!existing) {
      deduped.set(dedupeKey, entry);
      return;
    }
    const existingTime = Date.parse(existing.updatedAt || '') || 0;
    const currentTime = Date.parse(entry.updatedAt || '') || 0;
    if (currentTime >= existingTime) {
      deduped.set(dedupeKey, entry);
    }
  });

  return Array.from(deduped.values())
    .filter((entry) => entry.userId && entry.gameId);
};

const getStoredGameScore = async (gameId: string, userId: string) => {
  const normalizedGameId = normalizeGameId(gameId);
  const normalizedUserId = normalizeUserId(userId);
  const primary = await configService.getSetting(
    GAME_SETTINGS_CATEGORY,
    gameScoreKey(normalizedGameId, normalizedUserId)
  );
  if (primary) {
    return mapGameScorePayload(primary, normalizedGameId, normalizedUserId);
  }
  if (normalizedGameId === DEFAULT_GAME_ID) {
    const legacy = await configService.getSetting(
      GAME_SETTINGS_CATEGORY,
      gameSettingKey('breakout_score', normalizedUserId)
    );
    if (legacy) {
      return mapGameScorePayload(legacy, normalizedGameId, normalizedUserId);
    }
  }
  return {
    gameId: normalizedGameId,
    userId: normalizedUserId,
    highScore: 0,
    lastScore: 0,
    updatedAt: null
  };
};

const saveStoredGameScore = async (gameId: string, userId: string, score: number) => {
  const normalizedGameId = normalizeGameId(gameId);
  const normalizedUserId = normalizeUserId(userId);
  const nextScore = Math.max(0, Math.floor(Number(score) || 0));
  const existingPayload = await getStoredGameScore(normalizedGameId, normalizedUserId);
  const payload = {
    gameId: normalizedGameId,
    userId: normalizedUserId,
    highScore: Math.max(existingPayload.highScore, nextScore),
    lastScore: nextScore,
    updatedAt: new Date().toISOString()
  };
  await configService.upsertSetting(
    GAME_SETTINGS_CATEGORY,
    gameScoreKey(normalizedGameId, normalizedUserId),
    payload,
    {
      displayName: `Game Score (${normalizedGameId}/${normalizedUserId})`,
      description: 'Per-user game high and last scores'
    }
  );
  return payload;
};


const normalizeAppearanceProfiles = (raw: any): Array<{ id: string; name: string; settings: any; updatedAt: string }> => {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((entry: any) => {
      const id = String(entry?.id || '').trim();
      const nameRaw = String(entry?.name || '').trim();
      const name = nameRaw || (id ? `Profile ${id.slice(-6)}` : '');
      return {
        id,
        name,
        settings: entry?.settings && typeof entry.settings === 'object' ? entry.settings : {},
        updatedAt: entry?.updatedAt || new Date().toISOString()
      };
    })
    .filter((entry) => entry.id && entry.name);
};

/** Union global + per-user profile lists (same id: user row wins). Empty per-user array must not hide global profiles. */
const mergeAppearanceProfileLists = (
  globalList: Array<{ id: string; name: string; settings: any; updatedAt: string }>,
  userList: Array<{ id: string; name: string; settings: any; updatedAt: string }>
) => {
  const map = new Map<string, { id: string; name: string; settings: any; updatedAt: string }>();
  for (const p of globalList) {
    if (p.id) map.set(p.id, p);
  }
  for (const p of userList) {
    if (p.id) map.set(p.id, p);
  }
  return Array.from(map.values());
};

const mapAppearanceSettingsPayload = (settings: any, profiles: any, activeProfileId: any) => ({
  settings: settings && typeof settings === 'object' ? settings : {},
  profiles: normalizeAppearanceProfiles(profiles),
  activeProfileId: typeof activeProfileId === 'string' ? activeProfileId : null
});

const mergeAppearanceSettingsObjects = (globalSettings: any, userSettings: any) => {
  const g = globalSettings && typeof globalSettings === 'object' && !Array.isArray(globalSettings) ? globalSettings : {};
  if (userSettings === undefined || userSettings === null) {
    return { ...g };
  }
  const u = userSettings && typeof userSettings === 'object' && !Array.isArray(userSettings) ? userSettings : {};
  return { ...g, ...u };
};

const normalizeUserProfileState = (raw: any) => {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return raw;
};

const tableCatalogQueryResolvers = buildTableCatalogQueryResolvers({
  supabaseDataService,
  configService,
  fetchTableDateFacts,
  getOperationMetadataKeysForTable,
  getSyncTypeForTable,
  hasSyncConfigForTable
});

const tableDataQueryResolvers = buildTableDataQueryResolvers({
  supabaseDataService
});

export const resolvers = {
  Query: {
    // User Management
    ...userQueryResolvers,
    ...uiActivityQueryResolvers,
    ...panelLineageQueryResolvers,
    ...engineQueryResolvers,
    ...requirementQueryResolvers,
    ...functionalityMatrixQueryResolvers,
    ...riskRegisterQueryResolvers,
    ...projectDocumentQueryResolvers,
    ...projectPlanQueryResolvers,
    ...portCityQueryResolvers,
    ...sourceMrReviewQueryResolvers,
    ...sourceMrPathQueryResolvers,

    // Focus Management
    focuses: async (parent: any, args: any, context: any) => {
      const { filters } = args;
      try {
        // Get focuses from Supabase
        const dbFocuses = await supabaseDataService.getFocuses(filters || {});
        
        // Map to GraphQL format
        const mappedFocuses = dbFocuses.map(mapDbFocusToGraphQL).filter(Boolean);
        
        // Apply additional filtering if needed
        let filteredFocuses = mappedFocuses;
        if (filters) {
          if (filters.role) {
            filteredFocuses = filteredFocuses.filter(focus => focus.role === filters.role);
          }
          if (filters.type) {
            filteredFocuses = filteredFocuses.filter(focus => focus.type === filters.type);
          }
          if (filters.isPublic !== undefined) {
            filteredFocuses = filteredFocuses.filter(focus => focus.isPublic === filters.isPublic);
          }
        }
        
        return filteredFocuses;
      } catch (error) {
        console.error('Error fetching focuses:', error);
        // Fallback to sample data on error
        return sampleData.focuses;
      }
    },

    focus: async (parent: any, args: any) => {
      const { id } = args;
      try {
        const dbFocus = await supabaseDataService.getFocusById(id);
        return mapDbFocusToGraphQL(dbFocus);
      } catch (error) {
        console.error('Error fetching focus:', error);
        // Fallback to sample data
        return sampleData.focuses.find(focus => focus.id === id);
      }
    },

    focusesByRole: async (parent: any, args: any) => {
      const { role, userId } = args;
      try {
        const normalizedRole = role?.toUpperCase() || 'USER';
        const roleLevel = (r: string) =>
          ({ GUEST: 0, USER: 1, MANAGER: 2, ADMIN: 3 } as Record<string,number>)[String(r).toUpperCase()] ?? 1;
        const userLevel = roleLevel(normalizedRole);

        const allFocuses = await supabaseDataService.getFocuses();
        if (allFocuses.length === 0) return [];

        const filteredFocuses = allFocuses.filter(focus => {
          if (focus.is_active === false) return false;

          const focusType = (focus.type || 'standard').toUpperCase();

          // STANDARD / TEMPLATE / SHARED — visible to all roles
          if (focusType === 'STANDARD' || focusType === 'TEMPLATE' || focusType === 'SHARED') {
            return true;
          }

          // ROLE — visible if user's role level >= minimum role in assigned_roles
          if (focusType === 'ROLE') {
            const roles = focus.assigned_roles;
            if (!roles || !Array.isArray(roles) || roles.length === 0) return true;
            const minLevel = Math.min(...roles.map(roleLevel));
            return userLevel >= minLevel;
          }

          // USER — visible only to the assigned user
          if (focusType === 'USER') {
            if (normalizedRole === 'ADMIN') return true;
            if (!focus.assigned_user_id) return true;
            return userId ? focus.assigned_user_id === userId : false;
          }

          return true;
        });

        const mapped = filteredFocuses.map(mapDbFocusToGraphQL).filter(Boolean);
        return mapped;
      } catch (error) {
        console.error('[focusesByRole] Error:', error);
        throw error;
      }
    },

    myFocuses: async (parent: any, args: any, context: any) => {
      try {
        // In a real app, get current user from context
        const userId = context?.user?.id || "1";
        const dbFocuses = await supabaseDataService.getFocuses({ createdBy: userId });
        return dbFocuses.map(mapDbFocusToGraphQL).filter(Boolean);
      } catch (error) {
        console.error('Error fetching my focuses:', error);
        // Fallback to sample data
        return sampleData.focuses.filter(focus => focus.createdBy === "1");
      }
    },

    myFocusPreferences: async (parent: any, args: any, context: any) => {
      try {
        // In a real app, get current user from context
        const userId = context?.user?.id || "1";
        let preferences;
        try {
          preferences = await supabaseDataService.getUserFocusPreferences(userId);
        } catch (serviceError) {
          console.error('Error calling getUserFocusPreferences:', serviceError);
          return [];
        }
        
        // Ensure we always return an array, never null
        if (!preferences || !Array.isArray(preferences)) {
          return [];
        }
        
        // Map database format to GraphQL format
        const mapped = preferences.map((pref: any) => ({
          id: pref.id,
          userId: pref.user_id,
          focusId: pref.focus_id,
          isFavorite: pref.is_favorite || false,
          lastUsed: pref.last_used || null,
          customLayout: pref.custom_layout || null,
          createdAt: pref.created_at || new Date().toISOString(),
          updatedAt: pref.updated_at || pref.created_at || new Date().toISOString()
        }));
        
        return mapped;
      } catch (error) {
        console.error('Error fetching my focus preferences:', error);
        // Return empty array instead of null to satisfy non-nullable field
        return [];
      }
    },

    focusGroups: async (parent: any, args: any) => {
      const { isActive } = args;
      try {
        // Get focus groups from Supabase
        const filters = isActive !== undefined ? { isActive } : {};
        const focusGroups = await supabaseDataService.getFocusGroups(filters);
        // Always return an array, never null (required by GraphQL schema)
        if (!focusGroups || !Array.isArray(focusGroups)) {
          return [];
        }
        return focusGroups;
      } catch (error) {
        console.error('Error fetching focus groups:', error);
        // Return empty array instead of null to satisfy non-nullable field
        return [];
      }
    },

    // Data Queries with Role-based Filtering
    sailings: (parent: any, args: any) => {
      const { filters, userRole } = args;
      let sailings = filterDataByRole(sampleData.sailings, userRole);

      if (filters) {
        if (filters.ship) {
          sailings = sailings.filter(sailing => sailing.ship === filters.ship);
        }
        if (filters.sailing) {
          sailings = sailings.filter(sailing => 
            sailing.sailing.toLowerCase().includes(filters.sailing.toLowerCase())
          );
        }
        if (filters.status) {
          sailings = sailings.filter(sailing => sailing.status === filters.status);
        }
        if (filters.dateFrom) {
          sailings = sailings.filter(sailing => sailing.depart >= filters.dateFrom);
        }
        if (filters.dateTo) {
          sailings = sailings.filter(sailing => sailing.depart <= filters.dateTo);
        }
        if (filters.bookedMin) {
          sailings = sailings.filter(sailing => sailing.booked >= filters.bookedMin);
        }
        if (filters.bookedMax) {
          sailings = sailings.filter(sailing => sailing.booked <= filters.bookedMax);
        }
      }

      return sailings;
    },

    masterSail: async (parent: any, args: any) => {
      const { filters } = args;
      try {
        // Get data from Supabase
        const supabaseData = await supabaseDataService.getMasterSail(filters || {});
        
        // Transform dates to strings for GraphQL
        return supabaseData.map(sail => ({
          ...sail,
          sail_date_from: sail.sail_date_from ? new Date(sail.sail_date_from).toISOString().split('T')[0] : null,
          sail_date_to: sail.sail_date_to ? new Date(sail.sail_date_to).toISOString().split('T')[0] : null,
          vacation_date: sail.vacation_date ? new Date(sail.vacation_date).toISOString().split('T')[0] : null,
          master_voyage_departure_date: sail.master_voyage_departure_date ? new Date(sail.master_voyage_departure_date).toISOString().split('T')[0] : null,
          created_at: sail.created_at ? new Date(sail.created_at).toISOString() : null
        }));
      } catch (error) {
        console.error('Error fetching master sail data:', error);
        // Return empty array on error rather than throwing
        return [];
      }
    },

    reservations: async (parent: any, args: any) => {
      const { filters } = args;
      try {
        // Get data from Supabase
        const supabaseData = await supabaseDataService.getReservations(filters || {});
        
        // Transform dates to strings for GraphQL
        return supabaseData.map(reservation => ({
          ...reservation,
          sail_from_date: reservation.sail_from_date ? new Date(reservation.sail_from_date).toISOString().split('T')[0] : null,
          sail_to_date: reservation.sail_to_date ? new Date(reservation.sail_to_date).toISOString().split('T')[0] : null,
          created_at: reservation.created_at ? new Date(reservation.created_at).toISOString() : null
        }));
      } catch (error) {
        console.error('Error fetching reservations data:', error);
        // Return empty array on error rather than throwing
        return [];
      }
    },

    inventoryItems: async (parent: any, args: any) => {
      try {
        const filters = args?.filters || {};
        const dbFilters: any = {};
        if (filters.id) dbFilters.id = Number(filters.id);
        if (filters.localKey) dbFilters.local_key = filters.localKey;
        if (filters.sailCode) dbFilters.sail_code = filters.sailCode;
        if (filters.referenceSailCode) dbFilters.reference_sail_code = filters.referenceSailCode;
        if (filters.sailingRole) dbFilters.sailing_role = filters.sailingRole;
        if (filters.isOperational != null) dbFilters.is_operational = filters.isOperational;
        if (filters.mmsi) dbFilters.mmsi = filters.mmsi;
        if (filters.shipCode) dbFilters.ship_code = filters.shipCode;
        if (filters.masterSailId != null) dbFilters.master_sail_id = filters.masterSailId;
        if (filters.limit != null) dbFilters.limit = filters.limit;

        const rows = await supabaseDataService.getInventoryItems(dbFilters);
        return rows.map(mapDbInventoryItemToGraphQL);
      } catch (error) {
        console.error('Error fetching inventory items:', error);
        return [];
      }
    },

    inventoryMemos: async (parent: any, args: any) => {
      try {
        const inventoryItemId = Number(args?.inventoryItemId);
        if (!Number.isFinite(inventoryItemId)) {
          throw new Error('inventoryItemId is required');
        }
        const rows = await supabaseDataService.getInventoryMemos(inventoryItemId);
        return rows.map(mapDbInventoryMemoToGraphQL);
      } catch (error) {
        console.error('Error fetching inventory memos:', error);
        return [];
      }
    },

    inventoryItemProfileSeries: async (parent: any, args: any, context: any) => {
      try {
        const inventoryItemId = Number(args?.inventoryItemId);
        if (!Number.isFinite(inventoryItemId)) {
          throw new Error('inventoryItemId is required');
        }

        const inventoryItems = await supabaseDataService.getInventoryItems({ id: inventoryItemId, limit: 1 });
        const item = inventoryItems?.[0];
        if (!item) return [];

        const sailCode = item.sail_code || item.reference_sail_code || null;
        const series: any[] = [];

        // REAL from raw booking data, grouped into week buckets from departure.
        let realPointsForOverlay: any[] = [];
        if (sailCode) {
          try {
            const profile = await supabaseDataService.getBookingProfile(sailCode);
            const sailDateTs = Date.parse(String(profile?.sailDate || ''));
            const profileDate = profile?.bookingDataPoints?.length
              ? profile.bookingDataPoints[profile.bookingDataPoints.length - 1]?.date
              : null;
            const weeklyByKey = new Map<string, any>();
            (profile?.bookingDataPoints || []).forEach((point: any) => {
              const pointTs = Date.parse(String(point?.date || ''));
              if (!Number.isFinite(sailDateTs) || !Number.isFinite(pointTs)) return;
              const diffDays = Math.max(0, Math.ceil((sailDateTs - pointTs) / (1000 * 60 * 60 * 24)));
              const weeksUntilSailing = Math.max(0, Math.ceil(diffDays / 7));
              const weekLabel = weeksUntilSailing === 0 ? 'Sail' : `W-${weeksUntilSailing}`;
              const key = `${weekLabel}::${weeksUntilSailing}`;
              const existing = weeklyByKey.get(key);
              const candidate = {
                pointOrder: 0,
                weekLabel,
                weeksUntilSailing,
                valueBookings: Math.max(0, Number(point?.bookings || 0)),
                valueGuests: Math.max(0, Number(point?.guests || 0)),
                asOfDate: point?.date || profileDate || null,
                source: 'booking_profile_raw',
                metadata: {}
              };
              if (!existing || String(candidate.asOfDate || '') > String(existing.asOfDate || '')) {
                weeklyByKey.set(key, candidate);
              }
            });
            const points = Array.from(weeklyByKey.values())
              .sort((a: any, b: any) => {
                if (a.weekLabel === 'Sail') return 1;
                if (b.weekLabel === 'Sail') return -1;
                return (b.weeksUntilSailing || 0) - (a.weeksUntilSailing || 0);
              })
              .map((point: any, idx: number) => ({ ...point, pointOrder: idx }));
            realPointsForOverlay = points;
            if (points.length) {
              series.push({
                inventoryItemId,
                kind: 'REAL',
                modelKey: null,
                modelLabel: null,
                profileScope: 'SYSTEM',
                ownerKey: TALIA_SYSTEM_OWNER_KEY,
                lastEditedBy: null,
                points
              });
            }
          } catch (error) {
            console.warn('[inventoryItemProfileSeries] REAL series unavailable:', error);
          }

          // TARGET from business-supplied CSV import
          try {
            const supplied = await supabaseDataService.getBookingTargetsSupplied(sailCode);
            const points = (supplied || []).map((row: any, idx: number) => ({
              pointOrder: idx,
              weekLabel: row.weekLabel,
              weeksUntilSailing: row.weeksUntilSailing,
              valueBookings: row.targetBookings ?? null,
              valueGuests: row.targetGuests ?? null,
              asOfDate: row.importedAt || null,
              source: 'booking_targets_supplied',
              metadata: { importBatchId: row.importBatchId }
            }));
            if (points.length) {
              series.push({
                inventoryItemId,
                kind: 'TARGET',
                modelKey: null,
                modelLabel: null,
                profileScope: 'SYSTEM',
                ownerKey: TALIA_SYSTEM_OWNER_KEY,
                lastEditedBy: null,
                points
              });
            }
          } catch (error) {
            console.warn('[inventoryItemProfileSeries] TARGET series unavailable:', error);
          }

          // BUDGET (best-effort): aggregate budget table by mapped voyage/sail
          try {
            const { data: budgetRows } = await supabaseDataService.client
              .from('budget')
              .select('passengers, master_voyage, active_record_flag')
              .eq('master_voyage', sailCode)
              .limit(100000);
            const activeRows = (budgetRows || []).filter((row: any) => {
              const flag = row?.active_record_flag;
              return flag === 1 || flag === '1' || flag === true || flag === 'true';
            });
            const totalPassengers = activeRows.reduce((acc: number, row: any) => (
              acc + (Number(row?.passengers) || 0)
            ), 0);
            if (totalPassengers > 0) {
              const budgetPoints = realPointsForOverlay.length
                ? realPointsForOverlay.map((point: any, idx: number) => ({
                  pointOrder: idx,
                  weekLabel: point.weekLabel,
                  weeksUntilSailing: point.weeksUntilSailing,
                  valueBookings: totalPassengers,
                  valueGuests: totalPassengers,
                  asOfDate: null,
                  source: 'budget',
                  metadata: { aggregation: 'flat_overlay_from_total_passengers' }
                }))
                : [{
                  pointOrder: 0,
                  weekLabel: 'Sail',
                  weeksUntilSailing: 0,
                  valueBookings: totalPassengers,
                  valueGuests: totalPassengers,
                  asOfDate: null,
                  source: 'budget',
                  metadata: { aggregation: 'sum(passengers) by master_voyage' }
                }];
              series.push({
                inventoryItemId,
                kind: 'BUDGET',
                modelKey: null,
                modelLabel: null,
                profileScope: 'SYSTEM',
                ownerKey: TALIA_SYSTEM_OWNER_KEY,
                lastEditedBy: null,
                points: budgetPoints
              });
            }
          } catch (error) {
            console.warn('[inventoryItemProfileSeries] BUDGET series unavailable:', error);
          }

          // MODEL from target profiles by mapped sail (supports many models)
          try {
            const models = await supabaseDataService.getTargetProfiles({ sailCode, isActive: true });
            (models || []).forEach((model: any) => {
              const points = (model.buildCurves || []).map((point: any, idx: number) => ({
                pointOrder: idx,
                weekLabel: point.weekLabel,
                weeksUntilSailing: point.weeksUntilSailing,
                valueBookings: point.targetBookings ?? null,
                valueGuests: point.targetGuests ?? null,
                asOfDate: model.updatedAt || null,
                source: 'target_profiles',
                metadata: { profileId: model.id }
              }));
              if (points.length) {
                series.push({
                  inventoryItemId,
                  kind: 'MODEL',
                  modelKey: String(model.id),
                  modelLabel: model.name || null,
                  profileScope: 'SYSTEM',
                  ownerKey: TALIA_SYSTEM_OWNER_KEY,
                  lastEditedBy: model.lastEditedBy || model.last_edited_by || null,
                  points
                });
              }
            });
          } catch (error) {
            console.warn('[inventoryItemProfileSeries] MODEL(target_profiles) series unavailable:', error);
          }
        }

        // MODEL/BUDGET/TARGET/REAL points explicitly stored by inventory item
        try {
          const storedRowsRaw = await supabaseDataService.getInventoryProfileSeriesPoints(inventoryItemId);
          const storedSeries = groupProfileSeriesRows(inventoryItemId, storedRowsRaw || []);
          const storedKeys = new Set(storedSeries.map(seriesIdentityKey));
          const merged = [
            ...series.filter((s) => !storedKeys.has(seriesIdentityKey(s))),
            ...storedSeries
          ];
          return merged;
        } catch (error) {
          console.warn('[inventoryItemProfileSeries] Stored series unavailable:', error);
        }

        return series;
      } catch (error) {
        console.error('Error fetching inventory item profile series:', error);
        return [];
      }
    },

    publicItineraryCatalog: async (parent: any, args: any) => {
      try {
        const limit = Number.isFinite(Number(args?.limit)) ? Number(args.limit) : 120;
        return await fetchPublicItineraryCatalog(limit);
      } catch (error) {
        console.error('Error fetching public itinerary catalog:', error);
        return [];
      }
    },

    publicImagePool: async (parent: any, args: any) => {
      try {
        const limit = Number.isFinite(Number(args?.limit)) ? Number(args.limit) : 20;
        return await fetchPublicImagePool(limit);
      } catch (error) {
        console.error('Error fetching public image pool:', error);
        return [];
      }
    },

    portNews: async (parent: any, args: any) => {
      try {
        const port = String(args?.port || '').trim();
        const limit = Number.isFinite(Number(args?.limit)) ? Number(args.limit) : 5;
        if (!port) return [];
        return await fetchPortNewsItems(port, limit);
      } catch (error) {
        console.error('Error fetching port news:', error);
        return [];
      }
    },

    weatherAt: async (parent: any, args: any) => {
      try {
        const latitude = Number(args?.latitude);
        const longitude = Number(args?.longitude);
        const date = args?.date ? String(args.date) : null;
        return await fetchWeatherPoint(latitude, longitude, date);
      } catch (error) {
        console.error('Error fetching weather point:', error);
        return null;
      }
    },

    ships: async () => {
      try {
        // Try to get data from Supabase first (local development)
        const supabaseData = await supabaseDataService.getShips();
        if (supabaseData && supabaseData.length > 0) {
          // Transform Supabase data to match GraphQL schema
          return supabaseData.map(ship => ({
            Ship_Id: ship.ship_id,
            Ship_Code: ship.ship_code,
            Ship_Name: ship.ship_name,
            Ship_Pax_Capacity: ship.ship_pax_capacity,
            Ship_Length: ship.ship_length,
            Ship_Tonnage: ship.ship_tonnage
          }));
        }
        
        // Fallback to sample data
        return [
          { Ship_Id: 1, Ship_Code: "DIS", Ship_Name: "Celestyal Discovery", Ship_Pax_Capacity: "950", Ship_Length: "180m", Ship_Tonnage: "45000" },
          { Ship_Id: 2, Ship_Code: "JRN", Ship_Name: "Celestyal Journey", Ship_Pax_Capacity: "980", Ship_Length: "185m", Ship_Tonnage: "47000" }
        ];
      } catch (error) {
        console.error('Error fetching ships data:', error);
        // Fallback to sample data
        return [
          { Ship_Id: 1, Ship_Code: "DIS", Ship_Name: "Celestyal Discovery", Ship_Pax_Capacity: "950", Ship_Length: "180m", Ship_Tonnage: "45000" },
          { Ship_Id: 2, Ship_Code: "JRN", Ship_Name: "Celestyal Journey", Ship_Pax_Capacity: "980", Ship_Length: "185m", Ship_Tonnage: "47000" }
        ];
      }
    },

    liveShipPositions: async (parent: any, args: any) => {
      try {
        const shipCodeAliases: Record<string, string> = {
          CD: 'DIS',
          CJ: 'JRN',
          DISCOVERY: 'DIS',
          JOURNEY: 'JRN'
        };
        const inventoryLookupByCanonical: Record<string, string[]> = {
          DIS: ['DIS', 'CD', 'DISCOVERY'],
          JRN: ['JRN', 'CJ', 'JOURNEY']
        };
        const toCanonical = (value: string) => {
          const upper = String(value || '').trim().toUpperCase();
          return shipCodeAliases[upper] || upper;
        };
        const defaultNameFor = (code: string) => (
          code === 'DIS' ? 'Celestyal Discovery' : code === 'JRN' ? 'Celestyal Journey' : code
        );

        const requestedCodes = Array.isArray(args?.shipCodes)
          ? args.shipCodes.map((code: string) => toCanonical(code)).filter(Boolean)
          : [];

        const canonicalRequested = requestedCodes.length ? requestedCodes : ['DIS', 'JRN'];
        const requestedSet = new Set(canonicalRequested);
        const inventoryLookupCodes = Array.from(new Set(
          canonicalRequested.flatMap((code) => inventoryLookupByCanonical[code] || [code])
        ));

        const inventoryRows: any[] = [];
        for (const code of inventoryLookupCodes) {
          const rows = await supabaseDataService.getInventoryItems({ ship_code: code, limit: 500 });
          inventoryRows.push(...rows);
        }
        const trackingRows: any[] = await supabaseDataService.getShipTrackingTargets({
          ship_codes: canonicalRequested,
          enabled: true,
          limit: 500
        });

        const bestInventoryByShip = new Map<string, any>();
        const bestTrackingByShip = new Map<string, any>();
        inventoryRows.forEach((row) => {
          const canonicalCode = toCanonical(row?.ship_code);
          if (!requestedSet.has(canonicalCode)) return;
          const existing = bestInventoryByShip.get(canonicalCode);
          if (!existing) {
            bestInventoryByShip.set(canonicalCode, row);
            return;
          }
          // Prefer rows with MMSI, then newer updates.
          const existingHasMmsi = Boolean(existing?.mmsi);
          const rowHasMmsi = Boolean(row?.mmsi);
          if (rowHasMmsi && !existingHasMmsi) {
            bestInventoryByShip.set(canonicalCode, row);
            return;
          }
          const existingUpdated = existing?.updated_at ? new Date(existing.updated_at).getTime() : 0;
          const rowUpdated = row?.updated_at ? new Date(row.updated_at).getTime() : 0;
          if (rowUpdated > existingUpdated) {
            bestInventoryByShip.set(canonicalCode, row);
          }
        });
        trackingRows.forEach((row) => {
          const canonicalCode = toCanonical(row?.ship_code);
          if (!requestedSet.has(canonicalCode)) return;
          const existing = bestTrackingByShip.get(canonicalCode);
          if (!existing) {
            bestTrackingByShip.set(canonicalCode, row);
            return;
          }
          const existingUpdated = existing?.updated_at ? new Date(existing.updated_at).getTime() : 0;
          const rowUpdated = row?.updated_at ? new Date(row.updated_at).getTime() : 0;
          if (rowUpdated > existingUpdated) {
            bestTrackingByShip.set(canonicalCode, row);
          }
        });

        const shipConfigs = canonicalRequested.map((shipCode) => {
          const inventory = bestInventoryByShip.get(shipCode);
          const tracking = bestTrackingByShip.get(shipCode);
          return {
            shipCode,
            shipName: tracking?.ship_name || inventory?.ship_name || defaultNameFor(shipCode),
            mmsi: tracking?.mmsi || inventory?.mmsi || null,
            imoNumber: tracking?.imo_number || inventory?.imo_number || null,
            regionScope: tracking?.region_scope || []
          };
        });

        return await shipPositionService.getLiveShipPositions(shipConfigs as any);
      } catch (error) {
        console.error('Error fetching live ship positions:', error);
        return [];
      }
    },

    cabinAvailability: async (parent: any, args: any) => {
      const { filters } = args;
      try {
        // Try to get data from Supabase first (local development)
        const supabaseData = await supabaseDataService.getCabinAvailability(filters);
        if (supabaseData && supabaseData.length > 0) {
          // Transform Supabase data to match GraphQL schema
          return supabaseData.map(cabin => ({
            Snapshot_Date: cabin.snapshot_date,
            Sail_Code: cabin.sail_code,
            Package_Name: cabin.package_name,
            Sail_Days: cabin.sail_days,
            Cabin_Category: cabin.cabin_category,
            Available_Cabins: cabin.available_cabins,
            Total_Cabins: cabin.total_cabins,
            Available_Absolute: cabin.available_absolute,
            Available_Weighted: cabin.available_weighted,
            Availability_Result: cabin.availability_result,
            Nested_Cabins: cabin.nested_cabins
          }));
        }
        
        // Fallback to sample data
        return [
          {
            Snapshot_Date: "2025-01-01",
            Package_Name: "7N Islands",
            Sail_Days: 7,
            Cabin_Category: "Interior",
            Available_Cabins: 120,
            Total_Cabins: 150,
            Available_Absolute: 120,
            Available_Weighted: 115.5,
            Availability_Result: "Good",
            Nested_Cabins: 0
          }
        ];
      } catch (error) {
        console.error('Error fetching cabin availability data:', error);
        // Fallback to sample data
        return [
          {
            Snapshot_Date: "2025-01-01",
            Package_Name: "7N Islands",
            Sail_Days: 7,
            Cabin_Category: "Interior",
            Available_Cabins: 120,
            Total_Cabins: 150,
            Available_Absolute: 120,
            Available_Weighted: 115.5,
            Availability_Result: "Good",
            Nested_Cabins: 0
          }
        ];
      }
    },

    kpis: async (parent: any, args: any) => {
      const { userRole } = args;
      try {
        // Try to get data from Supabase first (local development)
        const supabaseData = await supabaseDataService.getKPIs(userRole);
        if (supabaseData && supabaseData.length > 0) {
          return supabaseData;
        }
        
        // Fallback to sample data
        return filterDataByRole(sampleData.kpis, userRole);
      } catch (error) {
        console.error('Error fetching KPIs data:', error);
        // Fallback to sample data
        return filterDataByRole(sampleData.kpis, userRole);
      }
    },

    exceptions: async (parent: any, args: any) => {
      const { userRole } = args;
      
      // Only managers and admins can see exceptions
      if (!hasPermission(userRole, 'MANAGER')) {
        return [];
      }
      
      try {
        // Try to get data from Supabase first (local development)
        const supabaseData = await supabaseDataService.getExceptions(userRole);
        if (supabaseData && supabaseData.length > 0) {
          return supabaseData;
        }
        
        // Fallback to sample data
        return filterDataByRole(sampleData.exceptions, userRole);
      } catch (error) {
        console.error('Error fetching exceptions data:', error);
        // Fallback to sample data
        return filterDataByRole(sampleData.exceptions, userRole);
      }
    },

    // Google Search
    googleSearch: async (parent: any, args: any) => {
      const { filters } = args;
      try {
        if (!filters || !filters.query) {
          throw new Error('Search query is required');
        }

        const searchOptions = {
          query: filters.query,
          num: filters.num || 10,
          start: filters.start || 1,
          dateRestrict: filters.dateRestrict || null
        };

        const results = await googleSearchService.searchPublic(searchOptions);
        
        // Optionally track the search for trends (if trackTrend flag is set)
        if (filters.trackTrend) {
          try {
            await supabaseDataService.storeSearchTrend({
              query: filters.query,
              total_results: results.totalResults,
              search_time: results.searchTime,
              search_date: new Date().toISOString().split('T')[0],
              search_timestamp: new Date().toISOString()
            });
          } catch (error) {
            console.error('Error tracking search trend:', error);
            // Don't fail the search if tracking fails
          }
        }
        
        return {
          query: results.query,
          totalResults: results.totalResults,
          searchTime: results.searchTime,
          items: results.items,
          spelling: results.spelling,
          metadata: results.metadata
        };
      } catch (error) {
        console.error('Error performing Google search:', error);
        throw error;
      }
    },

    googleOAuthUrl: async (parent: any, args: any, context: any) => {
      const { service } = args;
      const userId = context.user?.id || 'anonymous';
      
      try {
        const serviceMap = {
          'ANALYTICS': 'analytics',
          'ADS': 'ads',
          'SEARCH_CONSOLE': 'searchConsole'
        };

        const serviceName = serviceMap[service];
        if (!serviceName) {
          throw new Error(`Invalid service: ${service}. Must be one of: ANALYTICS, ADS, SEARCH_CONSOLE`);
        }

        const authUrl = googleSearchService.getOAuthUrl(serviceName, userId);
        
        return {
          authorizationUrl: authUrl,
          state: JSON.stringify({ service: serviceName, userId })
        };
      } catch (error) {
        console.error('Error generating OAuth URL:', error);
        throw error;
      }
    },

    googleSearchTrends: async (parent: any, args: any) => {
      const { filters = {} } = args;
      try {
        const rawData = await supabaseDataService.getSearchTrends(filters);
        
        if (!rawData || rawData.length === 0) {
          return {
            queries: [],
            series: [],
            dateRange: {
              from: filters.dateFrom || new Date().toISOString().split('T')[0],
              to: filters.dateTo || new Date().toISOString().split('T')[0]
            },
            totalDataPoints: 0
          };
        }

        // Group by query
        const queries = [...new Set(rawData.map(item => item.query))];
        const series = queries.map(query => {
          const queryData = rawData
            .filter(item => item.query === query)
            .sort((a, b) => new Date(a.search_date).getTime() - new Date(b.search_date).getTime());
          
          const dataPoints = queryData.map(item => ({
            date: item.search_date,
            totalResults: item.total_results,
            searchTime: item.search_time || null,
            timestamp: item.search_timestamp
          }));

          // Calculate change
          let change = null;
          let changePercent = null;
          if (dataPoints.length >= 2) {
            const first = dataPoints[0].totalResults;
            const last = dataPoints[dataPoints.length - 1].totalResults;
            change = last - first;
            changePercent = first > 0 ? ((change / first) * 100) : 0;
          }

          return {
            query,
            dataPoints,
            latestCount: dataPoints.length > 0 ? dataPoints[dataPoints.length - 1].totalResults : 0,
            change: change || 0,
            changePercent: changePercent || 0
          };
        });

        // Get date range
        const dates = rawData.map(item => item.search_date).sort();
        const dateRange = {
          from: dates[0] || new Date().toISOString().split('T')[0],
          to: dates[dates.length - 1] || new Date().toISOString().split('T')[0]
        };

        return {
          queries,
          series,
          dateRange,
          totalDataPoints: rawData.length
        };
      } catch (error) {
        console.error('Error fetching Google search trends:', error);
        throw error;
      }
    },

    trackedSearchQueries: async () => {
      try {
        const queries = await supabaseDataService.getTrackedQueries();
        return queries;
      } catch (error) {
        console.error('Error fetching tracked queries:', error);
        throw error;
      }
    },

    historicalSearchTrends: async (parent: any, args: any) => {
      const { query, startDate, endDate, intervalDays = 7 } = args;
      try {
        if (!query || !startDate || !endDate) {
          throw new Error('Query, startDate, and endDate are required');
        }

        const trends = await googleTrendsService.getHistoricalTrends(query, {
          startDate,
          endDate,
          intervalDays
        });

        return trends.map(point => ({
          date: point.date,
          totalResults: point.totalResults,
          searchTime: point.searchTime || null
        }));
      } catch (error) {
        console.error('Error fetching historical search trends:', error);
        throw error;
      }
    },

    // Google Trends (what people are searching for)
    googleTrends: async (parent: any, args: any) => {
      const { filters } = args;
      try {
        if (!filters || !filters.queries || filters.queries.length === 0) {
          throw new Error('At least one query is required in filters.queries');
        }

        const { queries, startDate, endDate, region = '', granularity = 'daily', limit } = filters;

        // ONLY query from local database - no API calls for date range filtering
        const dbData = await supabaseDataService.getGoogleTrendsData({
          queries,
          startDate,
          endDate,
          region,
          limit
        });

        // Group data by query
        const seriesMap = new Map();
        
        dbData.forEach(point => {
          const searchQuery = point.search_query;
          if (!searchQuery) {
            return; // Skip points without search_query
          }
          
          if (!seriesMap.has(searchQuery)) {
            seriesMap.set(searchQuery, []);
          }
          seriesMap.get(searchQuery).push({
            id: point.id,
            searchQuery: searchQuery,
            date: point.date,
            interestScore: point.interest_score,
            region: point.region || '',
            category: point.category,
            createdAt: point.created_at,
            updatedAt: point.updated_at
          });
        });

        // Build series with statistics
        const series = queries.map(query => {
          const dataPoints = seriesMap.get(query) || [];
          const scores = dataPoints.map(p => p.interestScore).filter(s => s !== null && s !== undefined);
          
          return {
            query,
            dataPoints: dataPoints.sort((a, b) => a.date.localeCompare(b.date)),
            minScore: scores.length > 0 ? Math.min(...scores) : 0,
            maxScore: scores.length > 0 ? Math.max(...scores) : 0,
            avgScore: scores.length > 0 ? (scores.reduce((a, b) => a + b, 0) / scores.length) : 0
          };
        });

        // Get date range
        const allDates = dbData.map(item => item.date).sort();
        const dateRange = {
          from: allDates[0] || (startDate || new Date(Date.now() - 5 * 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]),
          to: allDates[allDates.length - 1] || (endDate || new Date().toISOString().split('T')[0])
        };

        return {
          queries,
          series,
          dateRange,
          region: region || '',
          totalDataPoints: dbData.length
        };
      } catch (error) {
        console.error('Error fetching Google Trends:', error);
        throw error;
      }
    },

    googleTrendsQueries: async () => {
      try {
        // Get search terms from search_terms table
        const searchTerms = await supabaseDataService.getGoogleTrendsSearchTerms();
        return searchTerms.map(st => st.searchTerm);
      } catch (error) {
        console.error('Error fetching Google Trends queries:', error);
        throw error;
      }
    },

    googleTrendsCategories: async () => {
      try {
        return getCategories();
      } catch (error) {
        console.error('Error fetching Google Trends categories:', error);
        throw error;
      }
    },

    googleTrendsQueriesByCategory: async (parent: any, args: any) => {
      const { category } = args;
      try {
        if (!category) {
          throw new Error('Category is required');
        }
        return getQueriesByCategory(category);
      } catch (error) {
        console.error('Error fetching queries by category:', error);
        throw error;
      }
    },

    googleTrendsSearchTerms: async () => {
      try {
        return await supabaseDataService.getGoogleTrendsSearchTerms();
      } catch (error) {
        console.error('Error fetching search terms:', error);
        throw error;
      }
    },

    ...refreshQueryResolvers,

    // Demand Heatmap
    demandHeatmapData: async (parent: any, args: any) => {
      const { filters = {}, includeMockData = true } = args;
      try {
        const rawData = await supabaseDataService.getDemandHeatmapData(filters, includeMockData);
        
        if (!rawData || rawData.length === 0) {
          return {
            data: [],
            months: [],
            containsMockData: false
          };
        }

        // Check if any data is mock
        const containsMockData = rawData.some(row => row.is_mock_data === true);

        // Group by region and itinerary, aggregate by month
        const groupedMap = new Map();
        const allMonths = new Set();

        rawData.forEach(row => {
          const key = `${row.region}|||${row.itinerary}`;
          if (!groupedMap.has(key)) {
            groupedMap.set(key, {
              region: row.region,
              itinerary: row.itinerary,
              geog_area_code: row.geog_area_code,
              months: new Map()
            });
          }
          
          const group = groupedMap.get(key);
          const month = row.departure_month;
          allMonths.add(month);
          
          // Sum guest counts for the same month
          const currentCount = group.months.get(month) || 0;
          group.months.set(month, currentCount + (parseFloat(row.guest_count) || 0));
        });

        // Convert to array format with months as object structure
        const data = Array.from(groupedMap.values()).map(group => {
          const row = {
            region: group.region,
            itinerary: group.itinerary,
            geog_area_code: group.geog_area_code,
            months: []
          };
          
          // Add all months with their values
          Array.from(allMonths).sort().forEach((month: string) => {
            const guestCount = group.months.get(month) || 0;
            row.months.push({
              month,
              guest_count: parseFloat(guestCount)
            });
            // Also add as direct property for backward compatibility
            (row as any)[month] = guestCount;
          });
          
          return row;
        });

        // Sort months
        const sortedMonths = Array.from(allMonths).sort();

        return {
          data,
          months: sortedMonths,
          containsMockData
        };
      } catch (error) {
        console.error('Error fetching demand heatmap data:', error);
        throw error;
      }
    },

    // Booking Profile
    bookingProfile: async (parent: any, args: any) => {
      const { sailCode } = args;
      try {
        const profile = await supabaseDataService.getBookingProfile(sailCode);
        console.log(`[resolver] bookingProfile for ${sailCode}: ${profile?.bookingDataPoints?.length || 0} data points`);
        return profile;
      } catch (error) {
        console.error('Error fetching booking profile:', error);
        throw error;
      }
    },

    ...statusQueryResolvers,
    ...instanceConnectionQueryResolvers,
    ...metadataQueryResolvers,
    ...projectSummaryQueryResolvers,
    ...tableCatalogQueryResolvers,
    ...tableDataQueryResolvers,

    dataMatch: async (parent: any, args: any) => {
      const { filters = {} } = args;
      try {
        const client = supabaseDataService.client;
        
        // Sail-keyed completeness matrix, ordered by panel lineage usage
        // (dataLineagePanelTables + overrides). master_sail is the row axis — excluded.
        const tablesToCheck = [
          'inventory_item',
          'reservation',
          'sail_by_cabin_occupancy',
          'reservation_current_state',
          'sail_booking_summary',
          'published_rates_current_state',
          'cabin_availability',
          'published_rates',
          'reservation_changes',
          'competitor_current_state',
        ];

        // Get all unique sail records from master_sail (baseline)
        let masterSailQuery = client
          .from('master_sail')
          .select('sail_code, ship_code, sail_date_from')
          .not('sail_code', 'is', null)
          .not('ship_code', 'is', null)
          .not('sail_date_from', 'is', null);

        // Apply filters (codes stored uppercase — normalize so "cd" matches "CD")
        if (filters.ship_code) {
          masterSailQuery = masterSailQuery.eq(
            'ship_code',
            String(filters.ship_code).trim().toUpperCase()
          );
        }
        if (filters.sail_code) {
          masterSailQuery = masterSailQuery.eq(
            'sail_code',
            String(filters.sail_code).trim().toUpperCase()
          );
        }
        if (filters.date_from) {
          masterSailQuery = masterSailQuery.gte('sail_date_from', filters.date_from);
        }
        if (filters.date_to) {
          masterSailQuery = masterSailQuery.lte('sail_date_from', filters.date_to);
        }

        const { data: masterSailData, error: masterSailError } = await masterSailQuery;

        if (masterSailError) {
          throw new Error(`Error fetching master_sail: ${masterSailError.message}`);
        }

        if (!masterSailData || masterSailData.length === 0) {
          return {
            rows: [],
            tables: tablesToCheck
          };
        }

        // Get unique sail_code values for efficient querying
        const sailCodes = [...new Set(masterSailData.map(s => s.sail_code))];

        // For each table, count records per sail_code
        const tableCountsMap = new Map<string, Map<string, number>>();

        await Promise.all(
          tablesToCheck.map(async (tableName) => {
            try {
              // Get count of records per sail_code for this table
              const countsMap = new Map<string, number>();
              
              // Query in batches to avoid URI length limits
              const batchSize = 100;
              for (let i = 0; i < sailCodes.length; i += batchSize) {
                const batch = sailCodes.slice(i, i + batchSize);
                
                // Determine the sail_code column name for this table
                const sailCodeColumn = 'sail_code'; // Most tables use this
                
                const { data: tableData, error: tableError } = await client
                  .from(tableName)
                  .select('sail_code')
                  .in(sailCodeColumn, batch);

                if (tableError) {
                  console.warn(`[dataMatch] Error querying ${tableName}:`, tableError);
                  continue;
                }

                // Count records per sail_code
                const sailCodeCounts = new Map<string, number>();
                tableData?.forEach((row: any) => {
                  const sailCode = row.sail_code;
                  if (sailCode) {
                    sailCodeCounts.set(sailCode, (sailCodeCounts.get(sailCode) || 0) + 1);
                  }
                });

                // Merge into main counts map
                sailCodeCounts.forEach((count, sailCode) => {
                  countsMap.set(sailCode, (countsMap.get(sailCode) || 0) + count);
                });
              }

              tableCountsMap.set(tableName, countsMap);
            } catch (error) {
              console.error(`[dataMatch] Error processing table ${tableName}:`, error);
              // Set empty map for this table
              tableCountsMap.set(tableName, new Map());
            }
          })
        );

        // Build result rows
        const rows = masterSailData.map((sail: any) => {
          const tableMatches = tablesToCheck.map(tableName => {
            const countsMap = tableCountsMap.get(tableName) || new Map();
            const matchingCount = countsMap.get(sail.sail_code) || 0;
            const missingCount = matchingCount > 0 ? 0 : 1; // 1 if missing, 0 if present

            return {
              tableName,
              matchingCount,
              missingCount
            };
          });

          return {
            ship_code: sail.ship_code,
            departure_date: sail.sail_date_from,
            sail_code: sail.sail_code,
            tableMatches
          };
        });

        console.log(`[dataMatch] Generated ${rows.length} rows for ${tablesToCheck.length} tables`);

        return {
          rows,
          tables: tablesToCheck
        };
      } catch (error: any) {
        console.error('[dataMatch] Error:', error);
        throw error;
      }
    },

    dateRangeConfig: async () => {
      try {
        const configSummary = getDateRangeConfigSummary();
        const envDateRange = getDateRange();
        
        // Get dataset default date range from sync config
        let datasetDefault = null;
        try {
          const defaultDataset = synapseSyncService.getDefaultDataset();
          if (defaultDataset) {
            const datasetConfig = synapseSyncService.getDatasetConfig(defaultDataset);
            // Try to extract date range from first table's filters or replace
            const firstTable = Object.keys(datasetConfig.tables || {})[0];
            if (firstTable) {
              const tableConfig = datasetConfig.tables[firstTable];
              const betweenFilter = tableConfig.filters?.find((f: any) => f.operator === 'between');
              if (betweenFilter) {
                datasetDefault = { from: betweenFilter.from, to: betweenFilter.to };
              } else if (tableConfig.replace?.from && tableConfig.replace?.to) {
                datasetDefault = { from: tableConfig.replace.from, to: tableConfig.replace.to };
              }
            }
          }
        } catch (error) {
          console.warn('Could not get dataset default date range:', error);
        }
        
        return {
          environment: configSummary.environment,
          hasOverride: configSummary.hasOverride,
          dateRange: envDateRange ? { from: envDateRange.from, to: envDateRange.to } : null,
          source: configSummary.source,
          datasetDefault: datasetDefault
        };
      } catch (error: any) {
        console.error('Error getting date range config:', error);
        throw new Error(`Failed to get date range config: ${error.message}`);
      }
    },

    // ============================================================================
    // Talia Configuration Queries (Database-backed)
    // ============================================================================
    
    taliaConfig: async () => {
      try {
        return await configService.getConfigSummary();
      } catch (error: any) {
        console.error('Error getting talia config:', error);
        throw new Error(`Failed to get configuration: ${error.message}`);
      }
    },

    integrationSettings: async () => {
      try {
        const settings = await configService.getSetting(
          INTEGRATIONS_CATEGORY,
          AIS_PROVIDER_SETTING_KEY
        );
        return mapIntegrationSettings(settings);
      } catch (error: any) {
        console.error('Error getting integration settings:', error);
        throw new Error(`Failed to get integration settings: ${error.message}`);
      }
    },

    appearanceSettings: async (parent: any, args: any) => {
      const uid = args.userId || null;
      try {
        if (!uid) {
          const [settings, profiles, activeProfileId] = await Promise.all([
            configService.getSetting(APPEARANCE_SETTINGS_CATEGORY, appearanceKey('current_settings', null)),
            configService.getSetting(APPEARANCE_SETTINGS_CATEGORY, appearanceKey('profiles', null)),
            configService.getSetting(APPEARANCE_SETTINGS_CATEGORY, appearanceKey('active_profile_id', null))
          ]);
          return mapAppearanceSettingsPayload(settings, profiles, activeProfileId);
        }

        const [
          globalSettings,
          globalProfiles,
          globalActive,
          userSettings,
          userProfiles,
          userActive
        ] = await Promise.all([
          configService.getSetting(APPEARANCE_SETTINGS_CATEGORY, appearanceKey('current_settings', null)),
          configService.getSetting(APPEARANCE_SETTINGS_CATEGORY, appearanceKey('profiles', null)),
          configService.getSetting(APPEARANCE_SETTINGS_CATEGORY, appearanceKey('active_profile_id', null)),
          configService.getSetting(APPEARANCE_SETTINGS_CATEGORY, appearanceKey('current_settings', uid)),
          configService.getSetting(APPEARANCE_SETTINGS_CATEGORY, appearanceKey('profiles', uid)),
          configService.getSetting(APPEARANCE_SETTINGS_CATEGORY, appearanceKey('active_profile_id', uid))
        ]);

        const mergedSettings = mergeAppearanceSettingsObjects(globalSettings, userSettings);
        const userProfilesNorm = normalizeAppearanceProfiles(userProfiles);
        const globalProfilesNorm = normalizeAppearanceProfiles(globalProfiles);
        const profiles =
          userProfiles !== undefined && userProfiles !== null
            ? mergeAppearanceProfileLists(globalProfilesNorm, userProfilesNorm)
            : globalProfilesNorm;
        const activeProfileId =
          userActive !== undefined && userActive !== null
            ? typeof userActive === 'string'
              ? userActive
              : null
            : typeof globalActive === 'string'
              ? globalActive
              : null;

        return mapAppearanceSettingsPayload(mergedSettings, profiles, activeProfileId);
      } catch (error: any) {
        console.error('Error getting appearance settings:', error);
        return {
          settings: {},
          profiles: [],
          activeProfileId: null
        };
      }
    },

    appearanceProfileBuckets: async (parent: any, args: any) => {
      const uid = args.userId || null;
      try {
        if (!uid) {
          const [globalProfiles, globalActive] = await Promise.all([
            configService.getSetting(APPEARANCE_SETTINGS_CATEGORY, appearanceKey('profiles', null)),
            configService.getSetting(APPEARANCE_SETTINGS_CATEGORY, appearanceKey('active_profile_id', null))
          ]);
          return {
            globalProfiles: normalizeAppearanceProfiles(globalProfiles),
            userProfiles: [],
            activeProfileId: typeof globalActive === 'string' ? globalActive : null
          };
        }

        const [globalProfiles, globalActive, userProfilesRaw, userActive] = await Promise.all([
          configService.getSetting(APPEARANCE_SETTINGS_CATEGORY, appearanceKey('profiles', null)),
          configService.getSetting(APPEARANCE_SETTINGS_CATEGORY, appearanceKey('active_profile_id', null)),
          configService.getSetting(APPEARANCE_SETTINGS_CATEGORY, appearanceKey('profiles', uid)),
          configService.getSetting(APPEARANCE_SETTINGS_CATEGORY, appearanceKey('active_profile_id', uid))
        ]);

        const userProfilesNorm = normalizeAppearanceProfiles(userProfilesRaw);
        const activeProfileId =
          userActive !== undefined && userActive !== null
            ? typeof userActive === 'string'
              ? userActive
              : null
            : typeof globalActive === 'string'
              ? globalActive
              : null;

        return {
          globalProfiles: normalizeAppearanceProfiles(globalProfiles),
          userProfiles: userProfilesNorm,
          activeProfileId
        };
      } catch (error: any) {
        console.error('Error getting appearance profile buckets:', error);
        return {
          globalProfiles: [],
          userProfiles: [],
          activeProfileId: null
        };
      }
    },

    taliaUiThemeRegistry: async () => {
      try {
        const [themes, assets] = await Promise.all([
          configService.getSetting(APPEARANCE_SETTINGS_CATEGORY, THEME_REGISTRY_SETTING_KEY),
          configService.getSetting(APPEARANCE_SETTINGS_CATEGORY, THEME_ASSET_OVERRIDES_SETTING_KEY)
        ]);
        return {
          themes: themes && typeof themes === 'object' ? themes : {},
          assets: assets && typeof assets === 'object' ? assets : {}
        };
      } catch (error: any) {
        console.error('Error getting UI theme registry:', error);
        return { themes: {}, assets: {} };
      }
    },

    columnTerminologyDefinitions: async () => {
      try {
        const stored = await configService.getSetting(
          APPEARANCE_SETTINGS_CATEGORY,
          COLUMN_TERMINOLOGY_DEFINITIONS_KEY
        );
        return normalizeColumnTerminologyDefinitions(stored);
      } catch (error: any) {
        console.error('Error getting column terminology definitions:', error);
        return [];
      }
    },

    userProfileState: async (parent: any, args: any) => {
      const uid = normalizeUserId(args?.userId);
      try {
        const state = await configService.getSetting(
          USER_PROFILE_CATEGORY,
          userProfileStateKey(uid)
        );
        return normalizeUserProfileState(state);
      } catch (error: any) {
        console.error('Error getting user profile state:', error);
        return {};
      }
    },

    roleCriteria: async (_parent: any, args: any) => {
      const role = normalizeRoleKey(args?.role);
      try {
        return asPlainObject(
          await configService.getSetting(USER_PROFILE_CATEGORY, roleCriteriaKey(role))
        );
      } catch (error: any) {
        console.error('Error getting role criteria:', error);
        return {};
      }
    },

    roleComponentOps: async (_parent: any, args: any) => {
      const role = normalizeRoleKey(args?.role);
      try {
        return asPlainObject(
          await configService.getSetting(USER_PROFILE_CATEGORY, roleComponentOpsKey(role))
        );
      } catch (error: any) {
        console.error('Error getting role component ops:', error);
        return {};
      }
    },

    roleAppearanceThemes: async (_parent: any, args: any) => {
      const role = normalizeRoleKey(args?.role);
      try {
        const stored = asPlainObject(
          await configService.getSetting(USER_PROFILE_CATEGORY, roleAppearanceThemesKey(role))
        );
        const allowedThemeKeys = normalizeAllowedThemeKeys(stored);
        return {
          role,
          allowedThemeKeys,
          // Empty list means “use product default (all built-ins)” on the client.
          updatedAt: stored.updatedAt || null,
        };
      } catch (error: any) {
        console.error('Error getting role appearance themes:', error);
        return { role, allowedThemeKeys: [], updatedAt: null };
      }
    },

    effectiveGlobalCriteria: async (_parent: any, args: any) => {
      const uid = normalizeUserId(args?.userId);
      const role = normalizeRoleKey(args?.role);
      try {
        const [roleCriteria, userState] = await Promise.all([
          configService.getSetting(USER_PROFILE_CATEGORY, roleCriteriaKey(role)),
          configService.getSetting(USER_PROFILE_CATEGORY, userProfileStateKey(uid)),
        ]);
        return mergeEffectiveCriteria(roleCriteria, userState);
      } catch (error: any) {
        console.error('Error getting effective global criteria:', error);
        return {};
      }
    },

    breakoutScore: async (parent: any, args: any) => {
      const uid = normalizeUserId(args.userId);
      try {
        const payload = await getStoredGameScore(DEFAULT_GAME_ID, uid);
        return toBreakoutScorePayload(payload);
      } catch (error: any) {
        console.error('Error getting breakout score:', error);
        return {
          userId: uid,
          highScore: 0,
          lastScore: 0,
          updatedAt: null
        };
      }
    },

    gameScore: async (parent: any, args: any) => {
      const gameId = normalizeGameId(args.gameId);
      const userId = normalizeUserId(args.userId);
      try {
        return await getStoredGameScore(gameId, userId);
      } catch (error: any) {
        console.error('Error getting game score:', error);
        return {
          gameId,
          userId,
          highScore: 0,
          lastScore: 0,
          updatedAt: null
        };
      }
    },

    breakoutLeaderboard: async (parent: any, args: any) => {
      const limitTop = Math.max(1, Math.min(20, Number(args?.limitTop || 5)));
      const limitRecent = Math.max(1, Math.min(20, Number(args?.limitRecent || 5)));
      try {
        const rows = await configService.getSettings(GAME_SETTINGS_CATEGORY);
        const entries = extractBreakoutLeaderboardRows(rows);
        const top = [...entries]
          .sort((left, right) => {
            if (right.highScore !== left.highScore) return right.highScore - left.highScore;
            const leftTime = Date.parse(left.updatedAt || '') || 0;
            const rightTime = Date.parse(right.updatedAt || '') || 0;
            return rightTime - leftTime;
          })
          .slice(0, limitTop);
        const recent = [...entries]
          .sort((left, right) => {
            const leftTime = Date.parse(left.updatedAt || '') || 0;
            const rightTime = Date.parse(right.updatedAt || '') || 0;
            return rightTime - leftTime;
          })
          .slice(0, limitRecent);
        return { top, recent };
      } catch (error: any) {
        console.error('Error getting breakout leaderboard:', error);
        return {
          top: [],
          recent: []
        };
      }
    },

    gameLeaderboard: async (parent: any, args: any) => {
      const gameId = normalizeGameId(args?.gameId);
      const limitTop = Math.max(1, Math.min(20, Number(args?.limitTop || 5)));
      const limitRecent = Math.max(1, Math.min(20, Number(args?.limitRecent || 5)));
      try {
        const rows = await configService.getSettings(GAME_SETTINGS_CATEGORY);
        const entries = extractGameLeaderboardRows(rows, gameId);
        const top = [...entries]
          .sort((left, right) => {
            if (right.highScore !== left.highScore) return right.highScore - left.highScore;
            const leftTime = Date.parse(left.updatedAt || '') || 0;
            const rightTime = Date.parse(right.updatedAt || '') || 0;
            return rightTime - leftTime;
          })
          .slice(0, limitTop);
        const recent = [...entries]
          .sort((left, right) => {
            const leftTime = Date.parse(left.updatedAt || '') || 0;
            const rightTime = Date.parse(right.updatedAt || '') || 0;
            return rightTime - leftTime;
          })
          .slice(0, limitRecent);
        return { gameId, top, recent };
      } catch (error: any) {
        console.error('Error getting game leaderboard:', error);
        return {
          gameId,
          top: [],
          recent: []
        };
      }
    },

    gameScoreBoard: async (parent: any, args: any) => {
      const gameId = args?.gameId ? normalizeGameId(args.gameId) : null;
      const limitTop = Math.max(1, Math.min(20, Number(args?.limitTop || 5)));
      const limitRecent = Math.max(1, Math.min(20, Number(args?.limitRecent || 5)));
      try {
        const rows = await configService.getSettings(GAME_SETTINGS_CATEGORY);
        const entries = extractAllGameRows(rows, gameId);
        const top = [...entries]
          .sort((left, right) => {
            if (right.highScore !== left.highScore) return right.highScore - left.highScore;
            const leftTime = Date.parse(left.updatedAt || '') || 0;
            const rightTime = Date.parse(right.updatedAt || '') || 0;
            return rightTime - leftTime;
          })
          .slice(0, limitTop);
        const recent = [...entries]
          .sort((left, right) => {
            const leftTime = Date.parse(left.updatedAt || '') || 0;
            const rightTime = Date.parse(right.updatedAt || '') || 0;
            return rightTime - leftTime;
          })
          .slice(0, limitRecent);
        return { top, recent };
      } catch (error: any) {
        console.error('Error getting game score board:', error);
        return {
          top: [],
          recent: []
        };
      }
    },

    integrationDateRanges: async () => {
      try {
        const ranges = await configService.getIntegrationDateRanges();
        return ranges.map((r: any) => ({
          id: r.id,
          integrationName: r.integration_name,
          displayName: r.display_name,
          description: r.description,
          dateFrom: r.date_from,
          dateTo: r.date_to,
          dateColumn: r.date_column,
          isActive: r.is_active,
          isDefault: r.is_default,
          createdAt: r.created_at,
          updatedAt: r.updated_at
        }));
      } catch (error: any) {
        console.error('Error getting date ranges:', error);
        throw new Error(`Failed to get date ranges: ${error.message}`);
      }
    },

    integrationDateRange: async (parent: any, args: any) => {
      const { id } = args;
      try {
        const { data, error } = await supabaseDataService.client
          .from('integration_date_range')
          .select('*')
          .eq('id', id)
          .single();

        if (error) throw error;
        if (!data) return null;

        return {
          id: data.id,
          integrationName: data.integration_name,
          displayName: data.display_name,
          description: data.description,
          dateFrom: data.date_from,
          dateTo: data.date_to,
          dateColumn: data.date_column,
          isActive: data.is_active,
          isDefault: data.is_default,
          createdAt: data.created_at,
          updatedAt: data.updated_at
        };
      } catch (error: any) {
        console.error('Error getting date range:', error);
        throw new Error(`Failed to get date range: ${error.message}`);
      }
    },

    dataSources: async () => {
      try {
        const sources = await configService.getDataSources();
        return sources.map(mapDataSourceToGraphQL);
      } catch (error: any) {
        console.error('Error getting data sources:', error);
        throw new Error(`Failed to get data sources: ${error.message}`);
      }
    },

    backupMetadata: async () => {
      try {
        const { data, error } = await supabaseDataService.client
          .from('operation_metadata')
          .select('*')
          .eq('operation_type', 'backup')
          .eq('operation_name', 'database_backup')
          .single();
        
        if (error && error.code !== 'PGRST116') {
          console.error('Error fetching backup metadata:', error);
          // Return default if error
          return {
            lastBackupAt: null,
            backupStatus: 'idle',
            backupFilePath: null,
            backupSizeBytes: null,
            backupSizeHuman: null,
            error: error.message
          };
        }
        
        if (!data) {
          // No backup record yet
          return {
            lastBackupAt: null,
            backupStatus: 'idle',
            backupFilePath: null,
            backupSizeBytes: null,
            backupSizeHuman: null,
            error: null
          };
        }
        
        return {
          lastBackupAt: data.last_run_at,
          backupStatus: data.backup_status || data.status || 'idle',
          backupFilePath: data.backup_file_path,
          backupSizeBytes: data.backup_size_bytes,
          backupSizeHuman: data.backup_size_human,
          error: data.error
        };
      } catch (error: any) {
        console.error('Error in backupMetadata resolver:', error);
        return {
          lastBackupAt: null,
          backupStatus: 'idle',
          backupFilePath: null,
          backupSizeBytes: null,
          backupSizeHuman: null,
          error: error.message
        };
      }
    },

    bookingProfileYearOverYear: async (parent: any, args: any) => {
      const { sailCode, previousYearSailCode } = args;
      try {
        const currentYear = await supabaseDataService.getBookingProfile(sailCode);
        let previousYear = null;
        let comparison = null;
        let resolvedPrev = previousYearSailCode;
        if (!resolvedPrev) {
          resolvedPrev = await supabaseDataService.findPriorYearPeerSail(sailCode);
        }

        if (resolvedPrev) {
          try {
            previousYear = await supabaseDataService.getBookingProfile(resolvedPrev);
            
            // Calculate comparison metrics
            comparison = {
              bookingsDifference: currentYear.currentBookings - previousYear.currentBookings,
              bookingsPercentageChange: previousYear.currentBookings > 0 
                ? ((currentYear.currentBookings - previousYear.currentBookings) / previousYear.currentBookings) * 100 
                : 0,
              guestsDifference: currentYear.currentGuests - previousYear.currentGuests,
              guestsPercentageChange: previousYear.currentGuests > 0
                ? ((currentYear.currentGuests - previousYear.currentGuests) / previousYear.currentGuests) * 100
                : 0,
              velocityDifference: currentYear.bookingVelocity - previousYear.bookingVelocity,
              velocityPercentageChange: previousYear.bookingVelocity > 0
                ? ((currentYear.bookingVelocity - previousYear.bookingVelocity) / previousYear.bookingVelocity) * 100
                : 0
            };
          } catch (error) {
            console.warn('Could not fetch previous year data:', error);
            // Continue without previous year data
          }
        }

        return {
          currentYear,
          previousYear,
          comparison
        };
      } catch (error) {
        console.error('Error fetching year-over-year comparison:', error);
        throw error;
      }
    },

    bookingProfileWithCurves: async (parent: any, args: any) => {
      const { sailCode } = args;
      try {
        const profile = await supabaseDataService.getBookingProfileWithCurves(sailCode);
        console.log(`[resolver] bookingProfileWithCurves for ${sailCode}: ${profile?.buildCurves?.length || 0} curve points`);
        return profile;
      } catch (error) {
        console.error('Error fetching booking profile with curves:', error);
        throw error;
      }
    },

    bookingProfileDimensional: async (_parent: any, args: any) => {
      const { sailCode, breakdown = 'none' } = args;
      try {
        return await supabaseDataService.getBookingProfileDimensional(sailCode, { breakdown });
      } catch (error) {
        console.error('Error fetching dimensional booking profile:', error);
        throw error;
      }
    },

    bookingProfileDimensionalYoY: async (_parent: any, args: any) => {
      const { sailCode, breakdown = 'none', previousYearSailCode } = args;
      try {
        return await supabaseDataService.getBookingProfileDimensionalYoY(sailCode, {
          breakdown,
          previousYearSailCode,
        });
      } catch (error) {
        console.error('Error fetching dimensional YoY booking profile:', error);
        throw error;
      }
    },

    budgetEndStateComparison: async (_parent: any, args: any) => {
      const { sailCode, breakdown = 'market_group' } = args;
      try {
        return await supabaseDataService.getBudgetEndStateComparison(sailCode, { breakdown });
      } catch (error) {
        console.error('Error fetching budget end-state comparison:', error);
        throw error;
      }
    },

    reservationBookingCurve: async (_parent: any, args: any) => {
      const {
        sailCode,
        marketBreakdown = 'market_group',
        seriesMode = 'market',
        includeCompetitor = false,
      } = args;
      try {
        return await supabaseDataService.getReservationBookingCurve(sailCode, {
          marketBreakdown,
          seriesMode,
          includeCompetitor,
        });
      } catch (error) {
        console.error('Error fetching reservation booking curve:', error);
        throw error;
      }
    },

    seasonalTradingPack: async (_parent: any, args: any) => {
      const filters = args?.filters || {};
      try {
        return await supabaseDataService.getSeasonalTradingPack(filters);
      } catch (error) {
        console.error('Error fetching seasonal trading pack:', error);
        throw error;
      }
    },

    inventoryTargetProfiles: async (_parent: any, args: any) => {
      const { inventoryItemId } = args;
      try {
        return await supabaseDataService.listInventoryTargetProfiles(inventoryItemId);
      } catch (error) {
        console.error('Error listing inventory target profiles:', error);
        throw error;
      }
    },

    inventoryTargetProfileLibrary: async () => {
      try {
        return await supabaseDataService.listInventoryTargetProfileLibrary();
      } catch (error) {
        console.error('Error listing target profile library:', error);
        throw error;
      }
    },

    inventoryTargetProfile: async (_parent: any, args: any) => {
      const { id } = args;
      try {
        return await supabaseDataService.getInventoryTargetProfile(id);
      } catch (error) {
        console.error('Error fetching inventory target profile:', error);
        throw error;
      }
    },

    profileModelMap: async (_parent: any, args: any) => {
      try {
        return await supabaseDataService.getProfileModelMap(args?.inventoryItemId);
      } catch (error) {
        console.error('Error fetching profile model map:', error);
        throw error;
      }
    },

    profileCompare: async (_parent: any, args: any) => {
      const { sailCode, includeBudget, includeTarget } = args;
      try {
        return await supabaseDataService.getProfileCompare(sailCode, {
          includeBudget: includeBudget !== false,
          includeTarget: includeTarget !== false,
        });
      } catch (error) {
        console.error('Error fetching profile compare:', error);
        throw error;
      }
    },

    profileModelCandidates: async (_parent: any, args: any) => {
      try {
        return await supabaseDataService.listModelCandidates(args?.sailCode);
      } catch (error) {
        console.error('Error listing profile model candidates:', error);
        return [];
      }
    },

    profileTargetReviewStatuses: async (_parent: any, args: any) => {
      try {
        return await supabaseDataService.getProfileTargetReviewStatuses(args?.sailCodes || [], {
          behindPp: args?.behindPp,
          aheadPp: args?.aheadPp,
        });
      } catch (error) {
        console.error('Error fetching profile target review statuses:', error);
        throw error;
      }
    },

    profileAggregations: async (_parent: any, args: any) => {
      try {
        return await supabaseDataService.getProfileAggregations(args?.filters || {});
      } catch (error) {
        console.error('Error fetching profile aggregations:', error);
        throw error;
      }
    },

    targetProfiles: async (parent: any, args: any) => {
      const { filters = {} } = args;
      try {
        const profiles = await supabaseDataService.getTargetProfiles(filters);
        return profiles;
      } catch (error) {
        console.error('Error fetching target profiles:', error);
        throw error;
      }
    },

    targetProfile: async (parent: any, args: any) => {
      const { id } = args;
      try {
        const profile = await supabaseDataService.getTargetProfile(id);
        return profile;
      } catch (error) {
        console.error('Error fetching target profile:', error);
        throw error;
      }
    },

    bookingTargetsSupplied: async (parent: any, args: any) => {
      const { sailCode } = args || {};
      try {
        return await supabaseDataService.getBookingTargetsSupplied(sailCode || null);
      } catch (error) {
        console.error('Error fetching booking targets supplied:', error);
        throw error;
      }
    },

    targetMappingConfigs: async () => {
      try {
        return await supabaseDataService.getTargetMappingConfigs();
      } catch (error) {
        console.error('Error fetching target mapping configs:', error);
        throw error;
      }
    },

    currentVsTarget: async (parent: any, args: any) => {
      const { sailCode, representativePriorYearSailCode } = args || {};
      try {
        return await buildCurrentVsTarget(supabaseDataService, sailCode, {
          representativeSailCode: representativePriorYearSailCode || null
        });
      } catch (error) {
        console.error('Error building current vs target payload:', error);
        throw error;
      }
    },

    bookingRecommendations: async (parent: any, args: any) => {
      const { sailCode, representativePriorYearSailCode } = args || {};
      try {
        const currentVsTarget = await buildCurrentVsTarget(supabaseDataService, sailCode, {
          representativeSailCode: representativePriorYearSailCode || null
        });
        return await buildPricingInventoryRecommendations(
          supabaseDataService,
          sailCode,
          currentVsTarget
        );
      } catch (error) {
        console.error('Error building booking recommendations:', error);
        throw error;
      }
    },

    stgDomainSourceCatalog: async () => getStgDomainCatalog(),
    stgQualityBaselineQueries: async () => getStgQualityBaselineQueries(),
    canonicalDataContracts: async () => getCanonicalDataContracts(),
    externalFeedContracts: async () => getExternalFeedContracts(),
    externalFeedStatus: async () => buildExternalFeedStatuses(supabaseDataService),

    competitorPricing: async (parent: any, args: any) => {
      const { filters = {} } = args;
      try {
        const pricing = await supabaseDataService.getCompetitorPricing(filters);
        console.log(`[resolver] competitorPricing: ${pricing?.length || 0} records`);
        return pricing;
      } catch (error) {
        console.error('Error fetching competitor pricing:', error);
        throw error;
      }
    },

    // Legacy queries (for backward compatibility)
    books: () => {
      return [
        { title: 'The Awakening', author: 'Kate Chopin' },
        { title: 'City of Glass', author: 'Paul Auster' },
        { title: 'The Art of War', author: 'Sun Tzu' },
      ];
    },

    dataDebugInfo: async () => {
      try {
        const client = supabaseDataService.client;
        
        // Get all unique ship codes from reservations
        const { data: shipCodesData } = await client
          .from('reservation')
          .select('ship')
          .not('ship', 'is', null);
        const shipCodes = [...new Set(shipCodesData?.map(r => r.ship).filter(Boolean) || [])];

        // Aggregate sailing days from reservations
        const { data: reservationData } = await client
          .from('reservation')
          .select('sail_from_date, ship, sail_code, guest_count')
          .not('sail_from_date', 'is', null)
          .not('ship', 'is', null);

        // Aggregate capacity from cabin_availability (latest snapshot per sail_code)
        const { data: cabinData } = await client
          .from('cabin_availability')
          .select('snapshot_date, sail_code, total_cabins')
          .not('sail_code', 'is', null)
          .order('snapshot_date', { ascending: false });

        // Create a map of latest capacity per sail_code
        const capacityMap = new Map();
        cabinData?.forEach(cabin => {
          if (!capacityMap.has(cabin.sail_code)) {
            capacityMap.set(cabin.sail_code, cabin.total_cabins || 0);
          }
        });

        // Aggregate by sailing day
        const sailingDaysMap = new Map();
        let totalBooked = 0;
        
        reservationData?.forEach(res => {
          const date = res.sail_from_date;
          if (!date) return;
          
          const dateStr = date;
          const key = `${dateStr}_${res.ship}_${res.sail_code || 'unknown'}`;
          const guestCount = parseFloat(res.guest_count) || 0;
          totalBooked += guestCount;
          
          const existing = sailingDaysMap.get(key) || {
            date: dateStr,
            shipCode: res.ship,
            sailCode: res.sail_code,
            capacity: capacityMap.get(res.sail_code) || 0,
            booked: 0,
            year: new Date(dateStr).getFullYear(),
            month: new Date(dateStr).getMonth() + 1
          };
          existing.booked += guestCount;
          sailingDaysMap.set(key, existing);
        });

        const sailingDays = Array.from(sailingDaysMap.values()).map(day => ({
          date: day.date,
          shipCode: day.shipCode,
          sailCode: day.sailCode,
          capacity: day.capacity,
          booked: day.booked,
          available: day.capacity - day.booked,
          year: day.year,
          month: day.month
        }));

        // Aggregate by year/month
        const yearMonthMap = new Map();
        sailingDays.forEach(day => {
          const key = `${day.year}_${day.month}`;
          const existing = yearMonthMap.get(key) || {
            year: day.year,
            month: day.month,
            capacity: 0,
            booked: 0,
            sailingDays: 0
          };
          existing.capacity += day.capacity;
          existing.booked += day.booked;
          existing.sailingDays += 1;
          yearMonthMap.set(key, existing);
        });

        const yearMonthBreakdown = Array.from(yearMonthMap.values()).map(ym => ({
          year: ym.year,
          month: ym.month,
          capacity: ym.capacity,
          booked: ym.booked,
          available: ym.capacity - ym.booked,
          sailingDays: ym.sailingDays
        }));

        const totalCapacity = sailingDays.reduce((sum, day) => sum + day.capacity, 0);

        // Get table debug info for all synced tables
        const tablesToCheck = [
          'reservation',
          'reservation_changes',
          'reservation_current_state',
          'cabin_availability',
          'master_sail',
          'inventory_status_by_day',
          'published_rates',
          'sail_by_cabin_occupancy',
          'ship',
          'competitor_current_state',
          'published_rates_current_state',
          'reservation_promotion'
        ];

        const tableDebugInfos = await Promise.all(
          tablesToCheck.map(async (tableName) => {
            try {
              // Get row count
              const { count } = await client
                .from(tableName)
                .select('*', { count: 'exact', head: true });

              // Get last snapshot date (try snapshot_date, created_at, or updated_at)
              let lastSnapshotDate = null;
              const { data: snapshotData } = await client
                .from(tableName)
                .select('snapshot_date, created_at, updated_at')
                .order('snapshot_date', { ascending: false, nullsFirst: false })
                .limit(1);
              
              if (snapshotData && snapshotData.length > 0) {
                lastSnapshotDate = snapshotData[0].snapshot_date || 
                                 snapshotData[0].updated_at || 
                                 snapshotData[0].created_at;
              }

              // Get changes in last 24 hours (check created_at or updated_at)
              const twentyFourHoursAgo = new Date();
              twentyFourHoursAgo.setHours(twentyFourHoursAgo.getHours() - 24);
              const iso24h = twentyFourHoursAgo.toISOString();
              
              // Try to query with created_at first, fallback to updated_at
              let count24h = 0;
              try {
                const { count: countCreated } = await client
                  .from(tableName)
                  .select('*', { count: 'exact', head: true })
                  .gte('created_at', iso24h);
                count24h = countCreated || 0;
              } catch (e) {
                // If created_at doesn't work, try updated_at
                try {
                  const { count: countUpdated } = await client
                    .from(tableName)
                    .select('*', { count: 'exact', head: true })
                    .gte('updated_at', iso24h);
                  count24h = countUpdated || 0;
                } catch (e2) {
                  count24h = 0;
                }
              }

              // Get changes in last month
              const oneMonthAgo = new Date();
              oneMonthAgo.setMonth(oneMonthAgo.getMonth() - 1);
              const isoMonth = oneMonthAgo.toISOString();
              
              let countMonth = 0;
              try {
                const { count: countCreated } = await client
                  .from(tableName)
                  .select('*', { count: 'exact', head: true })
                  .gte('created_at', isoMonth);
                countMonth = countCreated || 0;
              } catch (e) {
                try {
                  const { count: countUpdated } = await client
                    .from(tableName)
                    .select('*', { count: 'exact', head: true })
                    .gte('updated_at', isoMonth);
                  countMonth = countUpdated || 0;
                } catch (e2) {
                  countMonth = 0;
                }
              }

              // Get changes from last sync (from sync_metadata)
              let changesLastSync = null;
              const syncTypeMap: { [key: string]: string } = {
                'reservation': 'reservations',
                'reservation_changes': 'reservation_changes',
                'reservation_current_state': 'reservation_changes',
                'cabin_availability': 'cabinAvailability',
                'master_sail': 'masterSail',
                'published_rates': 'publishedRates',
                'sail_by_cabin_occupancy': 'sailByCabinOccupancy',
                'competitor_current_state': 'competitor'
              };
              
              const syncType = syncTypeMap[tableName];
              if (syncType) {
                const { data: syncMeta } = await client
                  .from('sync_metadata')
                  .select('changes_detected')
                  .eq('sync_type', syncType)
                  .single();
                if (syncMeta) {
                  changesLastSync = syncMeta.changes_detected;
                }
              }

              return {
                tableName,
                rowCount: count || 0,
                lastSnapshotDate,
                changesLastSync,
                changes24Hours: count24h || 0,
                changesLastMonth: countMonth || 0
              };
            } catch (error: any) {
              // Table might not exist, return default values
              console.warn(`Error querying table ${tableName}:`, error.message);
              return {
                tableName,
                rowCount: 0,
                lastSnapshotDate: null,
                changesLastSync: null,
                changes24Hours: 0,
                changesLastMonth: 0
              };
            }
          })
        );

        return {
          overview: {
            shipCodes,
            sailingDays,
            yearMonthBreakdown,
            totalCapacity,
            totalBooked
          },
          tables: tableDebugInfos
        };
      } catch (error: any) {
        console.error('Error fetching data debug info:', error);
        throw new Error(`Failed to fetch data debug info: ${error.message}`);
      }
    }
  },

  Mutation: {
    // Focus Management
    createFocus: async (parent: any, args: any, context: any) => {
      const { input } = args;
      try {
        // In a real app, get current user from context
        // For now, use null if user ID is not a valid UUID
        const userId = context?.user?.id || null;
        
        // Map GraphQL input to database format
        const dbFocusData = mapGraphQLFocusToDb(input, userId);
        
        // Create focus in Supabase
        const dbFocus = await supabaseDataService.createFocus(dbFocusData);
        
        if (!dbFocus) {
          throw new Error('Failed to create focus - no data returned from database');
        }
        
        // Map back to GraphQL format
        const graphQLFocus = mapDbFocusToGraphQL(dbFocus);
        
        if (!graphQLFocus) {
          throw new Error('Failed to map created focus to GraphQL format');
        }
        
        console.log('[createFocus] Successfully created focus:', {
          id: graphQLFocus.id,
          name: graphQLFocus.name,
          type: graphQLFocus.type,
          role: graphQLFocus.role
        });
        
        return graphQLFocus;
      } catch (error: any) {
        console.error('Error creating focus:', error);
        throw new Error(`Failed to create focus: ${error.message}`);
      }
    },

    updateFocus: async (parent: any, args: any) => {
      const { id, input } = args;
      try {
        // Get current focus to preserve existing layoutData.dockviewLayout if not being updated
        const currentFocus = await supabaseDataService.getFocusById(id);
        
        // Map GraphQL input to database format
        const updateData: any = {};
        
        if (input.name !== undefined) updateData.name = input.name;
        if (input.description !== undefined) updateData.description = input.description;
        if (input.type !== undefined) updateData.type = input.type.toLowerCase();
        if (input.isPublic !== undefined) updateData.isStandard = input.isPublic;
        if (input.isDefault !== undefined) updateData.isDefault = input.isDefault;
        if (input.isActive !== undefined) updateData.isActive = input.isActive;
        if (input.assignedRoles !== undefined) {
          updateData.assignedRoles = input.assignedRoles.map((r: string) => r.toUpperCase());
        } else if (input.role !== undefined) {
          updateData.assignedRoles = [input.role.toUpperCase()];
        }
        if (input.assignedUserId !== undefined) {
          updateData.assignedUserId = input.assignedUserId || null;
        }
        if (input.components !== undefined) {
          // Preserve existing layoutData completely
          const existingLayoutData = currentFocus?.layout_data || {};
          
          // Extract dockviewLayout from first component's settings if present (new save)
          let dockviewLayout = null;
          let hasNewDockviewLayout = false;
          
          if (input.components.length > 0 && input.components[0]?.settings?._dockviewLayout) {
            dockviewLayout = input.components[0].settings._dockviewLayout;
            hasNewDockviewLayout = true;
            // Remove it from settings
            delete input.components[0].settings._dockviewLayout;
            // If this was a dummy component created just to store layout, remove it
            // Check by checking if it's the first component with only _dockviewLayout in settings
            const firstCompSettings = input.components[0].settings || {};
            const settingsKeys = Object.keys(firstCompSettings);
            if (settingsKeys.length === 1 && settingsKeys[0] === '_dockviewLayout') {
              input.components = input.components.slice(1); // Remove the dummy component
            } else if (Object.keys(firstCompSettings).length === 0) {
              input.components[0].settings = null;
            }
          } else {
            // If no new dockviewLayout provided, preserve existing one
            dockviewLayout = existingLayoutData.dockviewLayout || null;
          }
          
          // CRITICAL: Preserve ALL existing layoutData properties (grid, etc.)
          // Update components and dockviewLayout
          updateData.layoutData = {
            ...existingLayoutData, // Preserve grid and any other properties
            components: input.components, // Update components
            dockviewLayout: dockviewLayout // Always set dockviewLayout (even if null)
          };
          
          console.log('[updateFocus] Saving layoutData:', {
            componentsCount: input.components.length,
            hasDockviewLayout: !!dockviewLayout,
            hasNewDockviewLayout: hasNewDockviewLayout,
            existingHasDockviewLayout: !!existingLayoutData.dockviewLayout,
            preservedKeys: Object.keys(existingLayoutData),
            dockviewLayoutKeys: dockviewLayout ? Object.keys(dockviewLayout) : [],
            dockviewLayoutPanels: dockviewLayout?.panels ? Object.keys(dockviewLayout.panels).length : 0
          });
        }
        
        // Update focus in Supabase
        const dbFocus = await supabaseDataService.updateFocus(id, updateData);
        
        if (!dbFocus) {
          throw new Error(`Focus with ID ${id} was not found or could not be updated`);
        }
        
        // Map back to GraphQL format
        const graphQLFocus = mapDbFocusToGraphQL(dbFocus);
        
        if (!graphQLFocus) {
          throw new Error(`Failed to map updated focus to GraphQL format`);
        }
        
        console.log('[updateFocus] Successfully updated focus:', {
          id: graphQLFocus.id,
          name: graphQLFocus.name,
          hasLayoutData: !!graphQLFocus.layoutData,
          hasDockviewLayout: !!graphQLFocus.layoutData?.dockviewLayout
        });
        
        return graphQLFocus;
      } catch (error) {
        console.error('Error updating focus:', error);
        throw new Error(`Failed to update focus: ${error.message}`);
      }
    },

    reorderFocuses: async (_parent: any, args: any) => {
      try {
        await supabaseDataService.reorderFocuses(args?.updates || []);
        return true;
      } catch (error) {
        console.error('Error reordering focuses:', error);
        throw new Error(`Failed to reorder focuses: ${error.message}`);
      }
    },

    setFocusLegacy: async (_parent: any, args: any) => {
      try {
        await supabaseDataService.setFocusLegacy(args?.id, args?.isLegacy === true);
        return true;
      } catch (error) {
        console.error('Error setting focus legacy flag:', error);
        throw new Error(`Failed to set focus legacy: ${error.message}`);
      }
    },

    deleteFocus: async (parent: any, args: any) => {
      const { id } = args;
      try {
        await supabaseDataService.deleteFocus(id);
        return true;
      } catch (error) {
        console.error('Error deleting focus:', error);
        throw new Error(`Failed to delete focus: ${error.message}`);
      }
    },

    shareFocus: async (parent: any, args: any) => {
      const { id, isPublic } = args;
      try {
        // Update is_standard field to reflect public/private status
        const dbFocus = await supabaseDataService.updateFocus(id, { isStandard: isPublic });
        return mapDbFocusToGraphQL(dbFocus);
      } catch (error) {
        console.error('Error sharing focus:', error);
        throw new Error(`Failed to share focus: ${error.message}`);
      }
    },

    // User Management
    ...userMutationResolvers,
    ...uiActivityMutationResolvers,
    ...panelLineageMutationResolvers,
    ...engineMutationResolvers,
    ...requirementMutationResolvers,
    ...functionalityMatrixMutationResolvers,
    ...riskRegisterMutationResolvers,
    ...projectDocumentMutationResolvers,
    ...projectPlanMutationResolvers,

    // Focus Preferences
    updateFocusPreference: async (parent: any, args: any, context: any) => {
      try {
        const { focusId, preferences } = args;
        const userId = context.user?.id;
        if (!userId) throw new Error('Authentication required to update focus preferences.');
        
        const updated = await supabaseDataService.updateUserFocusPreference(
          userId,
          focusId,
          {
            isFavorite: preferences.isFavorite,
            lastUsed: preferences.lastUsed,
            customLayout: preferences.customLayout
          }
        );
        
        return {
          id: updated.id,
          userId: updated.user_id,
          focusId: updated.focus_id,
          isFavorite: updated.is_favorite,
          lastUsed: updated.last_used,
          customLayout: updated.custom_layout,
          createdAt: updated.created_at,
          updatedAt: updated.updated_at
        };
      } catch (error) {
        console.error('Error updating focus preference:', error);
        throw new Error(`Failed to update focus preference: ${error.message}`);
      }
    },

    toggleFavorite: async (parent: any, args: any, context: any) => {
      try {
        const { focusId } = args;
        const userId = context.user?.id;
        if (!userId) throw new Error('Authentication required to toggle favorite.');
        
        const updated = await supabaseDataService.toggleFavorite(userId, focusId);
        
        return {
          id: updated.id,
          userId: updated.user_id,
          focusId: updated.focus_id,
          isFavorite: updated.is_favorite,
          lastUsed: updated.last_used,
          customLayout: updated.custom_layout,
          createdAt: updated.created_at,
          updatedAt: updated.updated_at
        };
      } catch (error) {
        console.error('Error toggling favorite:', error);
        throw new Error(`Failed to toggle favorite: ${error.message}`);
      }
    },

    // Focus Groups (Admin)
    createFocusGroup: async (parent: any, args: any, context: any) => {
      try {
        const { groupData } = args;
        const userId = context.user?.id;
        if (!userId) throw new Error('Authentication required to create focus group.');
        
        // TODO: Check if user is admin
        const group = await supabaseDataService.createFocusGroup({
          name: groupData.name,
          description: groupData.description,
          isActive: groupData.isActive !== undefined ? groupData.isActive : true,
          createdBy: userId
        });
        
        return {
          id: group.id,
          name: group.name,
          description: group.description,
          isActive: group.is_active,
          createdBy: group.created_by,
          createdAt: group.created_at,
          updatedAt: group.updated_at
        };
      } catch (error) {
        console.error('Error creating focus group:', error);
        throw new Error(`Failed to create focus group: ${error.message}`);
      }
    },

    updateFocusGroup: async (parent: any, args: any, context: any) => {
      try {
        const { groupId, updateData } = args;
        const userId = context.user?.id;
        if (!userId) throw new Error('Authentication required to update focus group.');
        
        // TODO: Check if user is admin
        const group = await supabaseDataService.updateFocusGroup(groupId, {
          name: updateData.name,
          description: updateData.description,
          isActive: updateData.isActive
        });
        
        return {
          id: group.id,
          name: group.name,
          description: group.description,
          isActive: group.is_active,
          createdBy: group.created_by,
          createdAt: group.created_at,
          updatedAt: group.updated_at
        };
      } catch (error) {
        console.error('Error updating focus group:', error);
        throw new Error(`Failed to update focus group: ${error.message}`);
      }
    },

    deleteFocusGroup: async (parent: any, args: any, context: any) => {
      try {
        const { groupId } = args;
        const userId = context.user?.id;
        if (!userId) throw new Error('Authentication required to delete focus group.');
        
        // TODO: Check if user is admin
        await supabaseDataService.deleteFocusGroup(groupId);
        return true;
      } catch (error) {
        console.error('Error deleting focus group:', error);
        throw new Error(`Failed to delete focus group: ${error.message}`);
      }
    },

    syncTable: async (parent: any, args: any) => {
      const { tableName, dataset, forceFullSync } = args;
      
      try {
        // Validate required parameter
        if (!tableName || typeof tableName !== 'string') {
          return {
            success: false,
            tableName: tableName || 'unknown',
            message: 'Invalid table name provided',
            recordsProcessed: null,
            duration: null,
            error: 'tableName parameter is required and must be a string',
            detailedLogs: []
          };
        }
        
        // Check if table has a sync configuration BEFORE using it
        if (!hasSyncConfigForTable(tableName)) {
          return {
            success: false,
            tableName,
            message: `Table "${tableName}" does not have a sync configuration`,
            recordsProcessed: null,
            duration: null,
            error: `No sync configuration found for table: ${tableName}. Available tables: ${getAvailableSyncConfigTableNames().join(', ')}`,
            detailedLogs: []
          };
        }

        const syncTableName = getSyncConfigNameForTable(tableName);
        
        // Check for concurrent sync
        const existingSync = synapseSyncService.getSyncStatus(syncTableName);
        if (existingSync && existingSync.status === 'running') {
          return {
            success: false,
            tableName,
            message: `Sync already in progress for "${tableName}"`,
            recordsProcessed: null,
            duration: null,
            error: `A sync is already running for ${tableName}. Please wait for it to complete.`,
            detailedLogs: []
          };
        }

        // Handle dataset parameter - use undefined instead of null
        const datasetName = dataset && dataset !== 'null' ? dataset : undefined;

        // Apply configured UI date range override if available
        let dateRangeOverride = null;
        try {
          const activeDateRange = await configService.getActiveDateRange('synapse_default');
          if (activeDateRange?.date_from && activeDateRange?.date_to) {
            const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
            const from = activeDateRange.date_from;
            const to = activeDateRange.date_to;
            if (dateRegex.test(from) && dateRegex.test(to) && from <= to) {
              dateRangeOverride = { from, to };
            } else {
              console.warn(`Invalid active date range in config: ${from} to ${to}. Ignoring override.`);
            }
          }
        } catch (rangeError) {
          console.warn('Failed to load active date range. Using dataset defaults.', rangeError?.message || rangeError);
        }
        
        // CRITICAL: Pass original tableName for event emission (UI listens to this)
        // syncTableName is used for sync config lookup, but tableName is used for logger/events
        const result = await synapseSyncService.syncTable(syncTableName, datasetName, { 
          forceFullSync: forceFullSync || false,
          uiTableName: tableName, // Pass original tableName for event emission
          ...(dateRangeOverride ? { dateRangeOverride } : {})
        });

        return {
          success: result.success,
          tableName,
          message: result.message || 'Sync completed',
          recordsProcessed: result.recordsProcessed || null,
          duration: result.duration || null,
          error: result.error || null,
          cancelled: result.cancelled === true,
          detailedLogs: result.detailedLogs || []
        };
      } catch (error: any) {
        console.error('Error syncing table:', error);
        return {
          success: false,
          tableName,
          message: `Sync failed: ${error.message}`,
          recordsProcessed: null,
          duration: null,
          error: error.message,
          cancelled: false,
        };
      }
    },

    cancelSync: async (_parent: any, args: any) => {
      const tableName = typeof args?.tableName === 'string' && args.tableName.trim()
        ? args.tableName.trim()
        : null;
      const result = synapseSyncService.requestSyncCancel(tableName);
      return {
        success: result.success,
        tableName: result.tableName,
        cancelledCount: result.cancelledCount,
        runningTables: result.runningTables || [],
        message: result.message,
      };
    },

    syncInventoryStatus: async (parent: any, args: any) => {
      const { dateFrom, dateTo } = args;
      const tableName = 'inventory_status_by_day';
      
      try {
        // Validate date format
        const dateRegex = /^\d{4}-\d{2}-\d{2}$/;
        if (!dateRegex.test(dateFrom) || !dateRegex.test(dateTo)) {
          return {
            success: false,
            tableName,
            message: 'Invalid date format. Expected YYYY-MM-DD',
            recordsProcessed: null,
            duration: null,
            error: 'Invalid date format',
            detailedLogs: []
          };
        }
        
        if (dateFrom > dateTo) {
          return {
            success: false,
            tableName,
            message: 'dateFrom must be before or equal to dateTo',
            recordsProcessed: null,
            duration: null,
            error: 'Invalid date range',
            detailedLogs: []
          };
        }

        if (isSynapseSyncDisabled()) {
          return {
            success: false,
            tableName,
            message: 'Synapse sync is disabled (TALIA_SYNAPSE_SYNC_DISABLED).',
            recordsProcessed: null,
            duration: null,
            error: 'Synapse sync disabled (TALIA_SYNAPSE_SYNC_DISABLED)',
            detailedLogs: []
          };
        }
        
        // Create logger for sync operation
        const logger = new SyncLogger(tableName, syncEventEmitter);
        const syncOp = new SyncOperation(syncInventoryStatusByDay, logger, {
          tableName,
          syncType: 'inventory_status'
        });
        
        const result = await syncOp.execute({
          dateFrom,
          dateTo,
          logger
        });
        
        return {
          success: result.success,
          tableName,
          message: result.message || 'Inventory status sync completed',
          recordsProcessed: result.recordsProcessed || null,
          duration: result.duration || null,
          error: result.error || null,
          detailedLogs: result.detailedLogs || []
        };
      } catch (error: any) {
        console.error('Error syncing inventory status:', error);
        return {
          success: false,
          tableName,
          message: `Inventory status sync failed: ${error.message}`,
          recordsProcessed: null,
          duration: null,
          error: error.message,
          detailedLogs: []
        };
      }
    },

    // ============================================================================
    // Configuration Management Mutations
    // ============================================================================

    updateIntegrationDateRange: async (parent: any, args: any) => {
      const { id, input } = args;
      try {
        const result = await configService.updateDateRange(id, {
          dateFrom: input.dateFrom,
          dateTo: input.dateTo,
          displayName: input.displayName,
          description: input.description,
          isActive: input.isActive,
          isDefault: input.isDefault
        });

        return {
          id: result.id,
          integrationName: result.integration_name,
          displayName: result.display_name,
          description: result.description,
          dateFrom: result.date_from,
          dateTo: result.date_to,
          dateColumn: result.date_column,
          isActive: result.is_active,
          isDefault: result.is_default,
          createdAt: result.created_at,
          updatedAt: result.updated_at
        };
      } catch (error: any) {
        console.error('Error updating date range:', error);
        throw new Error(`Failed to update date range: ${error.message}`);
      }
    },

    createIntegrationDateRange: async (parent: any, args: any) => {
      const { input } = args;
      try {
        const result = await configService.createDateRange({
          integrationName: input.integrationName,
          displayName: input.displayName,
          description: input.description,
          dateFrom: input.dateFrom,
          dateTo: input.dateTo,
          dateColumn: input.dateColumn,
          isActive: input.isActive,
          isDefault: input.isDefault
        });

        return {
          id: result.id,
          integrationName: result.integration_name,
          displayName: result.display_name,
          description: result.description,
          dateFrom: result.date_from,
          dateTo: result.date_to,
          dateColumn: result.date_column,
          isActive: result.is_active,
          isDefault: result.is_default,
          createdAt: result.created_at,
          updatedAt: result.updated_at
        };
      } catch (error: any) {
        console.error('Error creating date range:', error);
        throw new Error(`Failed to create date range: ${error.message}`);
      }
    },

    setDefaultDateRange: async (parent: any, args: any) => {
      const { id } = args;
      try {
        const result = await configService.setDefaultDateRange(id);

        return {
          id: result.id,
          integrationName: result.integration_name,
          displayName: result.display_name,
          description: result.description,
          dateFrom: result.date_from,
          dateTo: result.date_to,
          dateColumn: result.date_column,
          isActive: result.is_active,
          isDefault: result.is_default,
          createdAt: result.created_at,
          updatedAt: result.updated_at
        };
      } catch (error: any) {
        console.error('Error setting default date range:', error);
        throw new Error(`Failed to set default date range: ${error.message}`);
      }
    },

    saveIntegrationSettings: async (parent: any, args: any, context: any) => {
      const { input } = args;
      try {
        if (!canManageInstanceConfig(context)) {
          throw new Error('Only ADMIN may update integration settings');
        }
        const currentRaw = await configService.getSetting(
          INTEGRATIONS_CATEGORY,
          AIS_PROVIDER_SETTING_KEY
        );
        const current = currentRaw && typeof currentRaw === 'object' ? currentRaw : {};
        const next = {
          ...current,
        };

        const aisstreamApiKey = normalizeIntegrationValue(input?.aisstreamApiKey);
        const aishubUsername = normalizeIntegrationValue(input?.aishubUsername);
        const vesselfinderApiKey = normalizeIntegrationValue(input?.vesselfinderApiKey);
        const marinetrafficApiKey = normalizeIntegrationValue(input?.marinetrafficApiKey);

        if (aisstreamApiKey !== undefined) next.aisstreamApiKey = aisstreamApiKey;
        if (aishubUsername !== undefined) next.aishubUsername = aishubUsername;
        if (vesselfinderApiKey !== undefined) next.vesselfinderApiKey = vesselfinderApiKey;
        if (marinetrafficApiKey !== undefined) next.marinetrafficApiKey = marinetrafficApiKey;

        await configService.upsertSetting(
          INTEGRATIONS_CATEGORY,
          AIS_PROVIDER_SETTING_KEY,
          next,
          {
            displayName: 'AIS Provider Keys',
            description: 'API keys and usernames for AIS providers (instance-scoped)',
            isEditable: true,
          }
        );

        shipPositionService.invalidateCache();

        return mapIntegrationSettings(next);
      } catch (error: any) {
        console.error('Error saving integration settings:', error);
        throw new Error(`Failed to save integration settings: ${error.message}`);
      }
    },

    updateDataSourceConnection: async (parent: any, args: any, context: any) => {
      const { sourceName, connectionConfig } = args;
      try {
        if (!canManageInstanceConfig(context)) {
          throw new Error('Only ADMIN may update data source connections');
        }
        const sources = await configService.getDataSources();
        const existing = sources.find((source: any) => source.source_name === sourceName);
        const nextConnectionConfig = mergeConnectionConfigUpdate(
          existing?.connection_config || {},
          connectionConfig || {}
        );

        // Guardrail: writes must not target business UAT unless explicitly allowed.
        const isWriteSource =
          sourceName === SEAWARE_WRITE_SOURCE ||
          (sourceName === SEAWARE_LEGACY_SOURCE &&
            String(nextConnectionConfig?.mode || '').toLowerCase() === 'write');
        if (isWriteSource && isUatEndpoint(nextConnectionConfig?.endpoint)) {
          const allowUatWrite = Boolean(nextConnectionConfig?.allowUatWrite);
          if (!allowUatWrite) {
            throw new Error(
              'Write endpoint cannot target UAT. Use Dedicated Talia Seaware endpoint or set allowUatWrite=true explicitly.'
            );
          }
        }

        const result = await configService.updateDataSourceConnection(
          sourceName,
          nextConnectionConfig
        );
        return mapDataSourceToGraphQL(result);
      } catch (error: any) {
        console.error('Error updating data source connection:', error);
        throw new Error(`Failed to update data source connection: ${error.message}`);
      }
    },

    saveAppearanceSettings: async (parent: any, args: any) => {
      const { settings, activeProfileId, userId } = args;
      const uid = userId || null;
      try {
        await configService.upsertSetting(
          APPEARANCE_SETTINGS_CATEGORY,
          appearanceKey('current_settings', uid),
          settings || {},
          {
            displayName: `UI Appearance Settings${uid ? ` (${uid})` : ''}`,
            description: 'Current appearance settings applied in Talia UI'
          }
        );
        if (activeProfileId !== undefined) {
          await configService.upsertSetting(
            APPEARANCE_SETTINGS_CATEGORY,
            appearanceKey('active_profile_id', uid),
            activeProfileId || null,
            {
              displayName: `Active Appearance Profile${uid ? ` (${uid})` : ''}`,
              description: 'Currently selected named appearance profile'
            }
          );
        }
        const [savedSettings, savedProfiles, savedActiveProfile] = await Promise.all([
          configService.getSetting(APPEARANCE_SETTINGS_CATEGORY, appearanceKey('current_settings', uid)),
          configService.getSetting(APPEARANCE_SETTINGS_CATEGORY, appearanceKey('profiles', uid)),
          configService.getSetting(APPEARANCE_SETTINGS_CATEGORY, appearanceKey('active_profile_id', uid))
        ]);
        return mapAppearanceSettingsPayload(savedSettings, savedProfiles, savedActiveProfile);
      } catch (error: any) {
        console.error('Error saving appearance settings:', error);
        throw new Error(`Failed to save appearance settings: ${error.message}`);
      }
    },

    saveAppearanceProfiles: async (parent: any, args: any) => {
      const { profiles, userId } = args;
      const uid = userId || null;
      try {
        const normalized = normalizeAppearanceProfiles(profiles);
        await configService.upsertSetting(
          APPEARANCE_SETTINGS_CATEGORY,
          appearanceKey('profiles', uid),
          normalized,
          {
            displayName: `Appearance Profiles${uid ? ` (${uid})` : ''}`,
            description: 'Named appearance presets for Talia UI'
          }
        );
        return normalized;
      } catch (error: any) {
        console.error('Error saving appearance profiles:', error);
        throw new Error(`Failed to save appearance profiles: ${error.message}`);
      }
    },

    saveTaliaUiThemeRegistry: async (parent: any, args: any) => {
      const { themes, assets } = args;
      try {
        if (themes !== undefined && themes !== null) {
          if (typeof themes !== 'object' || Array.isArray(themes)) {
            throw new Error('themes must be a JSON object');
          }
          await configService.upsertSetting(
            APPEARANCE_SETTINGS_CATEGORY,
            THEME_REGISTRY_SETTING_KEY,
            themes,
            {
              displayName: 'Talia UI theme registry',
              description: 'Named UI themes (gradients, palettes, default header logo references)'
            }
          );
        }
        if (assets !== undefined && assets !== null) {
          if (typeof assets !== 'object' || Array.isArray(assets)) {
            throw new Error('assets must be a JSON object');
          }
          await configService.upsertSetting(
            APPEARANCE_SETTINGS_CATEGORY,
            THEME_ASSET_OVERRIDES_SETTING_KEY,
            assets,
            {
              displayName: 'Talia UI theme assets',
              description: 'Inline SVG or other small asset payloads keyed by filename'
            }
          );
        }
        const [savedThemes, savedAssets] = await Promise.all([
          configService.getSetting(APPEARANCE_SETTINGS_CATEGORY, THEME_REGISTRY_SETTING_KEY),
          configService.getSetting(APPEARANCE_SETTINGS_CATEGORY, THEME_ASSET_OVERRIDES_SETTING_KEY)
        ]);
        return {
          themes: savedThemes && typeof savedThemes === 'object' ? savedThemes : {},
          assets: savedAssets && typeof savedAssets === 'object' ? savedAssets : {}
        };
      } catch (error: any) {
        console.error('Error saving UI theme registry:', error);
        throw new Error(`Failed to save UI theme registry: ${error.message}`);
      }
    },

    saveColumnTerminologyDefinitions: async (parent: any, args: any, context: any) => {
      if (!canManageInstanceConfig(context)) {
        throw new Error('Not authorized to save column terminology definitions.');
      }
      try {
        const existing = await configService.getSetting(
          APPEARANCE_SETTINGS_CATEGORY,
          COLUMN_TERMINOLOGY_DEFINITIONS_KEY
        );
        const stamped = mergeColumnTerminologyDefinitions(
          existing,
          args?.definitions,
          intelAuditStamp(context)
        );
        await configService.upsertSetting(
          APPEARANCE_SETTINGS_CATEGORY,
          COLUMN_TERMINOLOGY_DEFINITIONS_KEY,
          stamped,
          {
            displayName: 'Column terminology definitions',
            description: 'Shared user and admin/dev definitions for compact table column terminology',
          }
        );
        const saved = await configService.getSetting(
          APPEARANCE_SETTINGS_CATEGORY,
          COLUMN_TERMINOLOGY_DEFINITIONS_KEY
        );
        return normalizeColumnTerminologyDefinitions(saved);
      } catch (error: any) {
        console.error('Error saving column terminology definitions:', error);
        throw new Error(`Failed to save column terminology definitions: ${error.message}`);
      }
    },

    saveUserProfileState: async (parent: any, args: any) => {
      const uid = normalizeUserId(args?.userId);
      const patch = normalizeUserProfileState(args?.patch);
      try {
        const current = normalizeUserProfileState(
          await configService.getSetting(USER_PROFILE_CATEGORY, userProfileStateKey(uid))
        );
        const merged = {
          ...current,
          ...patch,
          userId: uid,
          updatedAt: new Date().toISOString()
        };
        // Deep-merge nested maps when present so componentOptions patches do not wipe siblings.
        if (patch.componentOptions && typeof patch.componentOptions === 'object') {
          merged.componentOptions = mergeUserComponentOptions(
            current.componentOptions,
            patch.componentOptions
          );
        }
        if (patch.globalCriteria && typeof patch.globalCriteria === 'object') {
          merged.globalCriteria = {
            ...asPlainObject(current.globalCriteria),
            ...asPlainObject(patch.globalCriteria),
          };
        }
        await configService.upsertSetting(
          USER_PROFILE_CATEGORY,
          userProfileStateKey(uid),
          merged,
          {
            displayName: `UI User Profile State (${uid})`,
            description: 'User-scoped UI state (focus, criteria, component options, high-score snapshot)'
          }
        );
        return merged;
      } catch (error: any) {
        console.error('Error saving user profile state:', error);
        throw new Error(`Failed to save user profile state: ${error.message}`);
      }
    },

    saveRoleCriteria: async (_parent: any, args: any, context: any) => {
      const requesterRole = normalizeRoleKey(context?.user?.role || context?.role);
      if (requesterRole !== 'ADMIN' && requesterRole !== 'SUPER_USER') {
        throw new Error('Only Admin can save role criteria');
      }
      const role = normalizeRoleKey(args?.role);
      const criteria = asPlainObject(args?.criteria);
      const stamped = {
        ...criteria,
        role,
        updatedAt: new Date().toISOString(),
      };
      await configService.upsertSetting(
        USER_PROFILE_CATEGORY,
        roleCriteriaKey(role),
        stamped,
        {
          displayName: `Role global criteria (${role})`,
          description: 'Baseline global criteria always applied for users with this role',
        }
      );
      return stamped;
    },

    saveRoleComponentOps: async (_parent: any, args: any, context: any) => {
      const requesterRole = normalizeRoleKey(context?.user?.role || context?.role);
      if (requesterRole !== 'ADMIN' && requesterRole !== 'SUPER_USER') {
        throw new Error('Only Admin can save role component operations');
      }
      const role = normalizeRoleKey(args?.role);
      const ops = asPlainObject(args?.ops);
      const stamped = {
        ...ops,
        role,
        updatedAt: new Date().toISOString(),
      };
      await configService.upsertSetting(
        USER_PROFILE_CATEGORY,
        roleComponentOpsKey(role),
        stamped,
        {
          displayName: `Role component operations (${role})`,
          description: 'Which Operations capabilities are allowed for this role per component',
        }
      );
      return stamped;
    },

    saveRoleAppearanceThemes: async (_parent: any, args: any, context: any) => {
      const requesterRole = normalizeRoleKey(context?.user?.role || context?.role);
      if (requesterRole !== 'ADMIN' && requesterRole !== 'SUPER_USER') {
        throw new Error('Only Admin can save role appearance themes');
      }
      const role = normalizeRoleKey(args?.role);
      const allowedThemeKeys = normalizeAllowedThemeKeys(args?.themes);
      const stamped = {
        role,
        allowedThemeKeys,
        updatedAt: new Date().toISOString(),
      };
      await configService.upsertSetting(
        USER_PROFILE_CATEGORY,
        roleAppearanceThemesKey(role),
        stamped,
        {
          displayName: `Role appearance themes (${role})`,
          description: 'Palette theme keys allowed in the Style menu for this role',
        }
      );
      return stamped;
    },

    saveUserCriteriaOverride: async (_parent: any, args: any, context: any) => {
      const requesterRole = normalizeRoleKey(context?.user?.role || context?.role);
      if (requesterRole !== 'ADMIN' && requesterRole !== 'SUPER_USER') {
        throw new Error('Only Admin can override user criteria');
      }
      const uid = normalizeUserId(args?.userId);
      const criteria = asPlainObject(args?.criteria);
      const locked = args?.locked === true;
      const current = normalizeUserProfileState(
        await configService.getSetting(USER_PROFILE_CATEGORY, userProfileStateKey(uid))
      );
      const merged = {
        ...current,
        userId: uid,
        adminCriteriaOverride: criteria,
        adminCriteriaLocked: locked,
        updatedAt: new Date().toISOString(),
      };
      await configService.upsertSetting(
        USER_PROFILE_CATEGORY,
        userProfileStateKey(uid),
        merged,
        {
          displayName: `UI User Profile State (${uid})`,
          description: 'User-scoped UI state including admin criteria override',
        }
      );
      return merged;
    },

    saveBreakoutScore: async (parent: any, args: any) => {
      const uid = normalizeUserId(args.userId);
      const nextScore = Math.max(0, Math.floor(Number(args.score) || 0));
      try {
        const payload = await saveStoredGameScore(DEFAULT_GAME_ID, uid, nextScore);
        return toBreakoutScorePayload(payload);
      } catch (error: any) {
        console.error('Error saving breakout score:', error);
        throw new Error(`Failed to save breakout score: ${error.message}`);
      }
    },

    saveGameScore: async (parent: any, args: any) => {
      const gameId = normalizeGameId(args.gameId);
      const userId = normalizeUserId(args.userId);
      const nextScore = Math.max(0, Math.floor(Number(args.score) || 0));
      try {
        return await saveStoredGameScore(gameId, userId, nextScore);
      } catch (error: any) {
        console.error('Error saving game score:', error);
        throw new Error(`Failed to save game score: ${error.message}`);
      }
    },

    createTargetProfile: async (parent: any, args: any, context: any) => {
      const { input } = args;
      try {
        if (!canEditTaliaIntel(context)) {
          throw new Error('Only MANAGER or ADMIN may create Talia-owned target profiles (viewers are read-only)');
        }
        const profile = await supabaseDataService.createTargetProfile(input, intelAuditStamp(context));
        return profile;
      } catch (error) {
        console.error('Error creating target profile:', error);
        throw error;
      }
    },

    updateTargetProfile: async (parent: any, args: any, context: any) => {
      const { id, input } = args;
      try {
        if (!canEditTaliaIntel(context)) {
          throw new Error('Only MANAGER or ADMIN may update Talia-owned target profiles');
        }
        const existing = await supabaseDataService.getTargetProfile(id);
        if (!existing) {
          throw new Error('Target profile not found');
        }
        const profile = await supabaseDataService.updateTargetProfile(id, input, intelAuditStamp(context));
        return profile;
      } catch (error) {
        console.error('Error updating target profile:', error);
        throw error;
      }
    },

    deleteTargetProfile: async (parent: any, args: any, context: any) => {
      const { id } = args;
      try {
        if (!canEditTaliaIntel(context)) {
          throw new Error('Only MANAGER or ADMIN may delete Talia-owned target profiles');
        }
        const existing = await supabaseDataService.getTargetProfile(id);
        if (!existing) return false;
        const success = await supabaseDataService.deleteTargetProfile(id);
        return success;
      } catch (error) {
        console.error('Error deleting target profile:', error);
        throw error;
      }
    },

    importTargetData: async (parent: any, args: any, context: any) => {
      const { rows } = args;
      const userId = context?.user?.id || null;
      try {
        const { rowsImported, batchId } = await supabaseDataService.importBookingTargetsSupplied(
          rows,
          null,
          userId
        );
        return { success: true, rowsImported, batchId, errors: [] };
      } catch (error: any) {
        console.error('Error importing target data:', error);
        return {
          success: false,
          rowsImported: 0,
          batchId: '',
          errors: [error?.message || 'Import failed'],
        };
      }
    },

    upsertInventoryItem: async (parent: any, args: any) => {
      try {
        const input = args?.input || {};
        const row = await supabaseDataService.upsertInventoryItem({
          id: input.id ? Number(input.id) : null,
          sailCode: input.sailCode,
          referenceSailCode: input.referenceSailCode,
          mmsi: input.mmsi,
          imoNumber: input.imoNumber,
          shipCode: input.shipCode,
          shipName: input.shipName,
          masterSailId: input.masterSailId,
          packageId: input.packageId,
          sourceTable: input.sourceTable,
          sourceRowId: input.sourceRowId,
          metadata: input.metadata || {}
        });
        return mapDbInventoryItemToGraphQL(row);
      } catch (error) {
        console.error('Error upserting inventory item:', error);
        throw error;
      }
    },

    upsertInventoryProfileSeries: async (parent: any, args: any, context: any) => {
      try {
        if (!canEditTaliaIntel(context)) {
          throw new Error(
            'Only MANAGER or ADMIN may update Talia intelligence (REAL/TARGET/BUDGET/MODEL curves are system-owned)'
          );
        }
        const input = args?.input || {};
        const inventoryItemId = Number(input.inventoryItemId);
        const kind = String(input.kind || '').toUpperCase();
        const modelKey = input.modelKey || null;
        const modelLabel = input.modelLabel || null;
        const points = Array.isArray(input.points) ? input.points : [];
        const rows = await supabaseDataService.upsertInventoryProfileSeries({
          inventoryItemId,
          kind,
          modelKey,
          modelLabel,
          points,
          profileScope: TALIA_INTEL_PROFILE_SCOPE,
          ownerKey: TALIA_SYSTEM_OWNER_KEY,
          lastEditedBy: intelAuditStamp(context)
        });
        const grouped = groupProfileSeriesRows(inventoryItemId, rows || []);
        return grouped[0] || {
          inventoryItemId,
          kind,
          modelKey,
          modelLabel,
          profileScope: 'SYSTEM',
          ownerKey: TALIA_SYSTEM_OWNER_KEY,
          lastEditedBy: intelAuditStamp(context),
          points: []
        };
      } catch (error) {
        console.error('Error upserting inventory profile series:', error);
        throw error;
      }
    },

    deleteInventoryProfileSeries: async (parent: any, args: any, context: any) => {
      try {
        if (!canEditTaliaIntel(context)) {
          throw new Error('Only MANAGER or ADMIN may delete Talia intelligence curves');
        }
        const inventoryItemId = Number(args?.inventoryItemId);
        const kind = String(args?.kind || '').toUpperCase();
        const modelKey = args?.modelKey || null;
        return await supabaseDataService.deleteInventoryProfileSeries(
          inventoryItemId,
          kind,
          modelKey
        );
      } catch (error) {
        console.error('Error deleting inventory profile series:', error);
        throw error;
      }
    },

    upsertInventoryTargetProfile: async (_parent: any, args: any, context: any) => {
      try {
        if (!canEditTaliaIntel(context)) {
          throw new Error(
            'Only MANAGER or ADMIN may update nested load-factor target profiles (system-owned)'
          );
        }
        return await supabaseDataService.upsertInventoryTargetProfile(
          args?.input || {},
          intelAuditStamp(context)
        );
      } catch (error) {
        console.error('Error upserting inventory target profile:', error);
        throw error;
      }
    },

    deleteInventoryTargetProfile: async (_parent: any, args: any, context: any) => {
      try {
        if (!canEditTaliaIntel(context)) {
          throw new Error('Only MANAGER or ADMIN may delete nested load-factor target profiles');
        }
        return await supabaseDataService.deleteInventoryTargetProfile(args?.id);
      } catch (error) {
        console.error('Error deleting inventory target profile:', error);
        throw error;
      }
    },

    setActiveInventoryTargetProfile: async (_parent: any, args: any, context: any) => {
      try {
        if (!canEditTaliaIntel(context)) {
          throw new Error('Only MANAGER or ADMIN may activate target profiles');
        }
        return await supabaseDataService.setActiveInventoryTargetProfile(
          args?.id,
          intelAuditStamp(context)
        );
      } catch (error) {
        console.error('Error activating inventory target profile:', error);
        throw error;
      }
    },

    upsertProfileModelMap: async (_parent: any, args: any, context: any) => {
      try {
        if (!canEditTaliaIntel(context)) {
          throw new Error('Only MANAGER or ADMIN may update profile model maps');
        }
        return await supabaseDataService.upsertProfileModelMap(
          args?.input || {},
          intelAuditStamp(context)
        );
      } catch (error) {
        console.error('Error upserting profile model map:', error);
        throw error instanceof Error ? error : new Error(error?.message || 'Failed to save model map');
      }
    },

    clearProfileModelMap: async (_parent: any, args: any, context: any) => {
      try {
        if (!canEditTaliaIntel(context)) {
          throw new Error('Only MANAGER or ADMIN may clear profile model maps');
        }
        return await supabaseDataService.clearProfileModelMap(args?.inventoryItemId);
      } catch (error) {
        console.error('Error clearing profile model map:', error);
        throw error instanceof Error ? error : new Error(error?.message || 'Failed to clear model map');
      }
    },

    backfillTargetProfiles: async (_parent: any, args: any, context: any) => {
      try {
        if (!canEditTaliaIntel(context)) {
          throw new Error('Only MANAGER or ADMIN may backfill target profiles');
        }
        return await supabaseDataService.backfillTargetProfiles(
          {
            fromDate: args?.fromDate,
            toDate: args?.toDate,
            dryRun: args?.dryRun === true,
            limit: args?.limit,
            templateProfileId: args?.templateProfileId,
          },
          intelAuditStamp(context)
        );
      } catch (error) {
        console.error('Error backfilling target profiles:', error);
        throw error;
      }
    },

    addInventoryMemo: async (parent: any, args: any, context: any) => {
      try {
        const input = args?.input || {};
        if (!input.memoText || !String(input.memoText).trim()) {
          throw new Error('memoText is required');
        }

        let inventoryItemId = input.inventoryItemId ? Number(input.inventoryItemId) : null;
        if (!inventoryItemId) {
          const inventoryItemInput = input.inventoryItem || {};
          const itemRow = await supabaseDataService.upsertInventoryItem({
            id: inventoryItemInput.id ? Number(inventoryItemInput.id) : null,
            sailCode: inventoryItemInput.sailCode,
            referenceSailCode: inventoryItemInput.referenceSailCode,
            mmsi: inventoryItemInput.mmsi,
            imoNumber: inventoryItemInput.imoNumber,
            shipCode: inventoryItemInput.shipCode,
            shipName: inventoryItemInput.shipName,
            masterSailId: inventoryItemInput.masterSailId,
            packageId: inventoryItemInput.packageId,
            sourceTable: inventoryItemInput.sourceTable || 'memo',
            sourceRowId: inventoryItemInput.sourceRowId,
            metadata: inventoryItemInput.metadata || {}
          });
          inventoryItemId = Number(itemRow?.id);
        }

        if (!inventoryItemId || !Number.isFinite(inventoryItemId)) {
          throw new Error('Unable to resolve inventoryItemId for memo');
        }

        const createdBy = context?.user?.email || context?.user?.id || null;
        const memoRow = await supabaseDataService.createInventoryMemo({
          inventoryItemId,
          memoText: String(input.memoText).trim(),
          memoType: input.memoType || 'note'
        }, createdBy);

        return mapDbInventoryMemoToGraphQL(memoRow);
      } catch (error) {
        console.error('Error adding inventory memo:', error);
        throw error;
      }
    },

    trackGoogleSearch: async (parent: any, args: any) => {
      const { query, trackTrend = true } = args;
      try {
        if (!query || query.trim() === '') {
          throw new Error('Search query is required');
        }

        // Perform the search
        const searchOptions = {
          query: query.trim(),
          num: 10,
          start: 1
        };

        const results = await googleSearchService.searchPublic(searchOptions);

        // Store trend data if tracking is enabled
        if (trackTrend) {
          try {
            const trendData = await supabaseDataService.storeSearchTrend({
              query: query.trim(),
              total_results: results.totalResults,
              search_time: results.searchTime,
              search_date: new Date().toISOString().split('T')[0],
              search_timestamp: new Date().toISOString()
            });

            return {
              success: true,
              trendId: trendData.id,
              message: `Search tracked successfully. Found ${results.totalResults.toLocaleString()} results.`
            };
          } catch (error) {
            console.error('Error storing search trend:', error);
            return {
              success: false,
              trendId: null,
              message: `Search completed but failed to track: ${error.message}`
            };
          }
        }

        return {
          success: true,
          trendId: null,
          message: `Search completed. Found ${results.totalResults.toLocaleString()} results.`
        };
      } catch (error) {
        console.error('Error tracking Google search:', error);
        throw error;
      }
    },

    backfillHistoricalTrends: async (parent: any, args: any) => {
      const { query, monthsBack = 6 } = args;
      try {
        if (!query || query.trim() === '') {
          throw new Error('Search query is required');
        }

        const result = await googleTrendsService.backfillHistoricalTrends(
          query.trim(),
          { monthsBack },
          supabaseDataService
        );

        return result;
      } catch (error) {
        console.error('Error backfilling historical trends:', error);
        throw error;
      }
    },

    // Google Trends Mutations
    fetchGoogleTrends: async (parent: any, args: any) => {
      const { queries, startDate, endDate, region = '', storeResults = true } = args;
      try {
        if (!queries || queries.length === 0) {
          throw new Error('At least one query is required');
        }

        const results = [];
        
        for (const query of queries) {
          const trends = await googleTrendsApiService.getHistoricalTrends(query, {
            startDate: startDate || new Date(Date.now() - 5 * 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
            endDate: endDate || new Date().toISOString().split('T')[0],
            region
          });

          // Store in database if requested
          if (storeResults && trends && trends.length > 0) {
            const trendsToStore = trends.map(point => ({
              search_query: query,
              date: point.date,
              interest_score: point.interestScore,
              region: region || ''
            }));

            await supabaseDataService.storeGoogleTrendsDataBatch(trendsToStore);
          }

          results.push(...trends.map(point => ({
            searchQuery: query,
            date: point.date,
            interestScore: point.interestScore,
            region: region || ''
          })));
        }

        // Group by query for series
        const seriesMap = new Map();
        results.forEach(point => {
          if (!seriesMap.has(point.searchQuery)) {
            seriesMap.set(point.searchQuery, []);
          }
          seriesMap.get(point.searchQuery).push(point);
        });

        const series = queries.map(query => {
          const dataPoints = seriesMap.get(query) || [];
          const scores = dataPoints.map(p => p.interestScore).filter(s => s !== null && s !== undefined);
          
          return {
            query,
            dataPoints: dataPoints.sort((a, b) => a.date.localeCompare(b.date)).map(p => ({
              id: null,
              searchQuery: p.searchQuery,
              date: p.date,
              interestScore: p.interestScore,
              region: p.region,
              category: null,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString()
            })),
            minScore: scores.length > 0 ? Math.min(...scores) : 0,
            maxScore: scores.length > 0 ? Math.max(...scores) : 0,
            avgScore: scores.length > 0 ? (scores.reduce((a, b) => a + b, 0) / scores.length) : 0
          };
        });

        const allDates = results.map(r => r.date).sort();
        const dateRange = {
          from: allDates[0] || (startDate || new Date(Date.now() - 5 * 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]),
          to: allDates[allDates.length - 1] || (endDate || new Date().toISOString().split('T')[0])
        };

        return {
          queries,
          series,
          dateRange,
          region: region || '',
          totalDataPoints: results.length
        };
      } catch (error) {
        console.error('Error fetching Google Trends:', error);
        throw error;
      }
    },

    backfillGoogleTrends: async (parent: any, args: any) => {
      const { queries, startDate, endDate, region = '' } = args;
      try {
        if (!queries || queries.length === 0) {
          throw new Error('At least one query is required');
        }

        let totalStored = 0;
        
        for (const query of queries) {
          const trends = await googleTrendsApiService.getHistoricalTrends(query, {
            startDate: startDate || new Date(Date.now() - 5 * 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
            endDate: endDate || new Date().toISOString().split('T')[0],
            region
          });

          if (trends && trends.length > 0) {
            const trendsToStore = trends.map(point => ({
              search_query: query,
              date: point.date,
              interest_score: point.interestScore,
              region: region || ''
            }));

            await supabaseDataService.storeGoogleTrendsDataBatch(trendsToStore);
            totalStored += trends.length;
          }

          // Rate limiting - wait between queries
          await new Promise(resolve => setTimeout(resolve, 1000));
        }

        return {
          query: queries.join(', '),
          dataPointsStored: totalStored,
          dateRange: {
            from: startDate || new Date(Date.now() - 5 * 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
            to: endDate || new Date().toISOString().split('T')[0]
          }
        };
      } catch (error) {
        console.error('Error backfilling Google Trends:', error);
        throw error;
      }
    },

    fetchTrendsForCategory: async (parent: any, args: any) => {
      const { category, startDate, endDate, region = '' } = args;
      try {
        if (!category) {
          throw new Error('Category is required');
        }

        const queries = getQueriesByCategory(category);
        if (!queries || queries.length === 0) {
          throw new Error(`No queries found for category: ${category}`);
        }

        let totalStored = 0;
        
        for (const query of queries) {
          try {
            const trends = await googleTrendsApiService.getHistoricalTrends(query, {
              startDate: startDate || new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
              endDate: endDate || new Date().toISOString().split('T')[0],
              region
            });

            if (trends && trends.length > 0) {
              const trendsToStore = trends.map(point => ({
                search_query: query,
                date: point.date,
                interest_score: point.interestScore,
                region: region || ''
              }));

              await supabaseDataService.storeGoogleTrendsDataBatch(trendsToStore);
              totalStored += trends.length;
            }

            // Rate limiting - wait between queries
            await new Promise(resolve => setTimeout(resolve, 2000));
          } catch (error) {
            console.error(`Error fetching trends for "${query}":`, error.message);
            // Continue with next query
          }
        }

        return {
          query: `${category} (${queries.length} queries)`,
          dataPointsStored: totalStored,
          dateRange: {
            from: startDate || new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
            to: endDate || new Date().toISOString().split('T')[0]
          }
        };
      } catch (error) {
        console.error('Error fetching trends for category:', error);
        throw error;
      }
    },

    fetchTrendsForAllQueries: async (parent: any, args: any) => {
      const { startDate, endDate, region = '' } = args;
      try {
        const queries = ALL_QUERIES;
        
        console.log(`[GoogleTrends] Fetching trends for all ${queries.length} queries...`);

        let totalStored = 0;
        let successCount = 0;
        let errorCount = 0;
        
        for (const query of queries) {
          try {
            // Check if data already exists
            const existing = await supabaseDataService.getGoogleTrendsData({
              queries: [query],
              startDate: startDate || new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
              endDate: endDate || new Date().toISOString().split('T')[0],
              region
            });

            if (existing && existing.length > 0) {
              console.log(`[GoogleTrends] Skipping "${query}" - already has ${existing.length} data points`);
              continue;
            }

            const trends = await googleTrendsApiService.getHistoricalTrends(query, {
              startDate: startDate || new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
              endDate: endDate || new Date().toISOString().split('T')[0],
              region
            });

            if (trends && trends.length > 0) {
              const trendsToStore = trends.map(point => ({
                search_query: query,
                date: point.date,
                interest_score: point.interestScore,
                region: region || ''
              }));

              await supabaseDataService.storeGoogleTrendsDataBatch(trendsToStore);
              totalStored += trends.length;
              successCount++;
            }

            // Rate limiting - wait between queries
            await new Promise(resolve => setTimeout(resolve, 2000));
          } catch (error) {
            console.error(`[GoogleTrends] Error fetching trends for "${query}":`, error.message);
            errorCount++;
            // Continue with next query
          }
        }

        return {
          query: `All queries (${queries.length} total)`,
          dataPointsStored: totalStored,
          dateRange: {
            from: startDate || new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
            to: endDate || new Date().toISOString().split('T')[0]
          }
        };
      } catch (error) {
        console.error('Error fetching trends for all queries:', error);
        throw error;
      }
    },

    refreshGoogleTrends: async (parent: any, args: any) => {
      const { queries = [], startDate, endDate, region = '' } = args;
      const dataSource = 'google_trends';
      
      try {
        // Set refresh status to in_progress
        await supabaseDataService.setRefreshInProgress(dataSource);
        
        // Get queries to refresh - use provided queries or all active search terms from database
        let queriesToRefresh = queries;
        if (!queriesToRefresh || queriesToRefresh.length === 0) {
          const searchTerms = await supabaseDataService.getGoogleTrendsSearchTerms();
          queriesToRefresh = searchTerms
            .filter(term => term.isActive)
            .map(term => term.searchTerm);
        }
        
        if (!queriesToRefresh || queriesToRefresh.length === 0) {
          queriesToRefresh = ['cruise holidays']; // Default fallback
        }
        
        const defaultStartDate = startDate || new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
        const defaultEndDate = endDate || new Date().toISOString().split('T')[0];
        
        let totalStored = 0;
        let successCount = 0;
        let errorCount = 0;
        const errors: string[] = [];
        
        for (const query of queriesToRefresh) {
          try {
            // Fetch fresh data from Google Trends API
            const trends = await googleTrendsApiService.getHistoricalTrends(query, {
              startDate: defaultStartDate,
              endDate: defaultEndDate,
              region,
              granularity: 'monthly'
            });

            if (trends && trends.length > 0) {
              const trendsToStore = trends.map(point => ({
                search_query: query,
                date: point.date,
                interest_score: point.interestScore,
                region: region || ''
              }));

              // Store/update in database (upsert via unique constraint)
              await supabaseDataService.storeGoogleTrendsDataBatch(trendsToStore);
              totalStored += trends.length;
              successCount++;
            }

            // Rate limiting
            await new Promise(resolve => setTimeout(resolve, 1000));
          } catch (error: any) {
            errorCount++;
            const errorMsg = `Error refreshing "${query}": ${error.message}`;
            errors.push(errorMsg);
            console.error(`[refreshGoogleTrends] ${errorMsg}`, error);
            // Continue with other queries
          }
        }
        
        const refreshTime = new Date().toISOString();
        
        // Update refresh metadata
        await supabaseDataService.updateRefreshMetadata(dataSource, {
          lastRefreshedAt: refreshTime,
          refreshStatus: errorCount > 0 && successCount === 0 ? 'error' : 'success',
          refreshError: errors.length > 0 ? errors.join('; ') : null,
          recordsUpdated: totalStored
        });
        
        return {
          success: successCount > 0,
          message: `Refreshed ${successCount} queries. ${totalStored} data points updated.${errors.length > 0 ? ` ${errorCount} errors.` : ''}`,
          lastRefreshedAt: refreshTime,
          recordsUpdated: totalStored,
          error: errors.length > 0 ? errors.slice(0, 3).join('; ') : null
        };
      } catch (error: any) {
        const refreshTime = new Date().toISOString();
        
        // Update refresh metadata with error
        await supabaseDataService.updateRefreshMetadata(dataSource, {
          lastRefreshedAt: refreshTime,
          refreshStatus: 'error',
          refreshError: error.message,
          recordsUpdated: 0
        });
        
        console.error('Error refreshing Google Trends:', error);
        throw new Error(`Failed to refresh Google Trends: ${error.message}`);
      }
    },

    restartServer: async () => {
      try {
        console.log('🔄 Restart request received from UI...');
        console.log('⏳ Server will restart in 2 seconds...');
        
        // Give time for the response to be sent, then execute restart script
        setTimeout(async () => {
          try {
            console.log('🔄 Executing restart script...');
            
            // Import child_process dynamically (ES modules)
            const { spawn } = await import('child_process');
            const { fileURLToPath } = await import('url');
            const { dirname } = await import('path');
            const { resolve } = await import('path');
            
            const serverDir = process.cwd();
            const restartScriptPath = resolve(serverDir, 'restart-server-now.sh');
            
            // Execute the restart script
            const restartProcess = spawn('sh', [restartScriptPath], {
              detached: true,
              stdio: 'ignore',
              cwd: serverDir
            });
            
            // Unref the restart process so it can run independently
            restartProcess.unref();
            
            // Exit this process immediately - the script will handle killing and restarting
            console.log('✅ Restart script executed, exiting current process...');
            process.exit(0);
          } catch (spawnError: any) {
            console.error('❌ Error executing restart script:', spawnError);
            console.log('⚠️  Falling back to simple exit - please restart server manually');
            process.exit(0);
          }
        }, 2000);
        
        return true;
      } catch (error: any) {
        console.error('Error restarting server:', error);
        throw new Error(`Failed to restart server: ${error.message}`);
      }
    },

    createGoogleTrendsSearchTerm: async (parent: any, args: any) => {
      const { input } = args;
      try {
        return await supabaseDataService.createGoogleTrendsSearchTerm(input);
      } catch (error) {
        console.error('Error creating search term:', error);
        throw error;
      }
    },

    updateGoogleTrendsSearchTerm: async (parent: any, args: any) => {
      const { id, input } = args;
      try {
        return await supabaseDataService.updateGoogleTrendsSearchTerm(id, input);
      } catch (error) {
        console.error('Error updating search term:', error);
        throw error;
      }
    },

    deleteGoogleTrendsSearchTerm: async (parent: any, args: any) => {
      const { id } = args;
      try {
        return await supabaseDataService.deleteGoogleTrendsSearchTerm(id);
      } catch (error) {
        console.error('Error deleting search term:', error);
        throw error;
      }
    }
  },

  // Custom scalar for JSON
  JSON: {
    serialize: (value: any) => value,
    parseValue: (value: any) => value,
    parseLiteral: (ast: any) => {
      switch (ast.kind) {
        case 'StringValue':
        case 'BooleanValue':
          return ast.value;
        case 'IntValue':
        case 'FloatValue':
          return parseFloat(ast.value);
        case 'ObjectValue':
          return ast.fields.reduce((obj: any, field: any) => {
            obj[field.name.value] = field.value.value;
            return obj;
          }, {});
        case 'ListValue':
          return ast.values.map((value: any) => value.value);
        default:
          return null;
      }
    }
  }
};
