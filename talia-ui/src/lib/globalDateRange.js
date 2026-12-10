export const GLOBAL_DATE_RANGE_OPTIONS = [
  { key: 'all_available', label: 'All available' },
  { key: '+/-30d', label: '+/-30d' },
  { key: '+/-60d', label: '+/-60d' },
  { key: '+/-120d', label: '+/-120d' },
  { key: '+/-6m', label: '+/-6m' },
  { key: '+30d', label: '+30d' },
  { key: '+60d', label: '+60d' },
  { key: '+120d', label: '+120d' },
  { key: '+6m', label: '+6m' },
  { key: 'all_future', label: 'All future' },
  { key: '-30d', label: '-30d' },
  { key: '-60d', label: '-60d' },
  { key: '-120d', label: '-120d' },
  { key: '-6m', label: '-6m' },
  { key: 'all_past', label: 'All past' },
];

const LEGACY_RANGE_KEY_MAP = {
  all: 'all_available',
  '30d': '-30d',
  '60d': '-60d',
  '120d': '-120d',
  '6m': '-6m',
  '±30d': '+/-30d',
  '±60d': '+/-60d',
  '±120d': '+/-120d',
  '±6m': '+/-6m',
  '+-30d': '+/-30d',
  '+-60d': '+/-60d',
  '+-120d': '+/-120d',
  '+-6m': '+/-6m',
};

const toIsoDate = (value) => {
  const date = value instanceof Date ? value : new Date(value);
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
};

/** One-sided window: +30d (future) or -60d (past). */
const parseSignedRangeKey = (rangeKey) => {
  const raw = String(rangeKey || '').trim().toLowerCase();
  const match = raw.match(/^([+-])(\d+)([dm])$/);
  if (!match) return null;
  const amount = Number.parseInt(match[2], 10);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return {
    kind: 'signed',
    sign: match[1],
    amount,
    unit: match[3],
  };
};

/** Symmetric window around today: +/-30d, +/-6m (history + future). */
const parseAroundRangeKey = (rangeKey) => {
  const raw = String(rangeKey || '').trim().toLowerCase();
  const match = raw.match(/^(?:\+\/-|\+-|±)(\d+)([dm])$/);
  if (!match) return null;
  const amount = Number.parseInt(match[1], 10);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  return {
    kind: 'around',
    amount,
    unit: match[2],
  };
};

const shiftDate = (date, amount, unit, direction) => {
  const next = new Date(date);
  const delta = direction < 0 ? -amount : amount;
  if (unit === 'm') next.setMonth(next.getMonth() + delta);
  else next.setDate(next.getDate() + delta);
  return next;
};

export const normalizeGlobalDateRangeKey = (rangeKey) => {
  const raw = String(rangeKey || '').trim();
  const legacyMapped = LEGACY_RANGE_KEY_MAP[raw] || LEGACY_RANGE_KEY_MAP[raw.toLowerCase()];
  const normalized = legacyMapped || raw;
  if (GLOBAL_DATE_RANGE_OPTIONS.some((option) => option.key === normalized)) {
    return normalized;
  }
  return 'all_available';
};

export const resolveGlobalDateRange = (rangeKey, nowInput = new Date()) => {
  const normalizedRangeKey = normalizeGlobalDateRangeKey(rangeKey);
  const now = nowInput instanceof Date ? new Date(nowInput) : new Date();

  if (normalizedRangeKey === 'all_available') {
    return {
      rangeKey: normalizedRangeKey,
      rangeMode: 'all',
      includeInProgress: false,
      dateFrom: '',
      dateTo: '',
    };
  }

  if (normalizedRangeKey === 'all_future') {
    return {
      rangeKey: normalizedRangeKey,
      rangeMode: 'future',
      includeInProgress: true,
      dateFrom: toIsoDate(now),
      dateTo: '',
    };
  }

  if (normalizedRangeKey === 'all_past') {
    return {
      rangeKey: normalizedRangeKey,
      rangeMode: 'past',
      includeInProgress: false,
      dateFrom: '',
      dateTo: toIsoDate(now),
    };
  }

  const around = parseAroundRangeKey(normalizedRangeKey);
  if (around) {
    const dateFrom = shiftDate(now, around.amount, around.unit, -1);
    const dateTo = shiftDate(now, around.amount, around.unit, 1);
    return {
      rangeKey: normalizedRangeKey,
      rangeMode: 'around',
      includeInProgress: true,
      dateFrom: toIsoDate(dateFrom),
      dateTo: toIsoDate(dateTo),
    };
  }

  const parsed = parseSignedRangeKey(normalizedRangeKey) || parseSignedRangeKey('+30d');
  const dateFrom = new Date(now);
  const dateTo = new Date(now);

  if (parsed.sign === '+') {
    if (parsed.unit === 'm') dateTo.setMonth(dateTo.getMonth() + parsed.amount);
    else dateTo.setDate(dateTo.getDate() + parsed.amount);
  } else if (parsed.unit === 'm') {
    dateFrom.setMonth(dateFrom.getMonth() - parsed.amount);
  } else {
    dateFrom.setDate(dateFrom.getDate() - parsed.amount);
  }

  return {
    rangeKey: normalizedRangeKey,
    rangeMode: parsed.sign === '+' ? 'future' : 'past',
    includeInProgress: parsed.sign === '+',
    dateFrom: toIsoDate(dateFrom),
    dateTo: toIsoDate(dateTo),
  };
};

const normalizeIsoDateKey = (value) => {
  if (value == null || value === '') return null;
  const text = String(value).trim();
  if (!text) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  const parsed = value instanceof Date ? value : new Date(text);
  if (!(parsed instanceof Date) || Number.isNaN(parsed.getTime())) return null;
  return toIsoDate(parsed);
};

/** True when dateKey sits inside an open-ended { dateFrom, dateTo } window. */
export const isIsoDateInGlobalRange = (dateKey, { dateFrom = '', dateTo = '' } = {}) => {
  const day = normalizeIsoDateKey(dateKey);
  if (!day) return true;
  const from = normalizeIsoDateKey(dateFrom);
  const to = normalizeIsoDateKey(dateTo);
  if (from && day < from) return false;
  if (to && day > to) return false;
  return true;
};

const FUTURE_WIDEN_KEYS = ['+30d', '+60d', '+120d', '+6m', 'all_future', 'all_available'];
const PAST_WIDEN_KEYS = ['-30d', '-60d', '-120d', '-6m', 'all_past', 'all_available'];
const AROUND_WIDEN_KEYS = ['+/-30d', '+/-60d', '+/-120d', '+/-6m', 'all_available'];

/**
 * Smallest StatusBar rangeKey that includes sailDate, widening from preferredKey
 * when possible. Cross-direction targets (future window + past sail) → all_available.
 */
export const pickRangeKeyIncludingDate = (sailDate, preferredKey = 'all_available', nowInput = new Date()) => {
  const day = normalizeIsoDateKey(sailDate);
  const preferred = normalizeGlobalDateRangeKey(preferredKey);
  if (!day) return preferred;

  const now = nowInput instanceof Date ? new Date(nowInput) : new Date();
  const preferredResolved = resolveGlobalDateRange(preferred, now);
  if (isIsoDateInGlobalRange(day, preferredResolved)) return preferred;

  const today = toIsoDate(now);
  const targetIsFutureOrToday = day >= today;
  const mode = preferredResolved.rangeMode;

  if (mode === 'around') {
    const preferredIdx = AROUND_WIDEN_KEYS.indexOf(preferred);
    const startIdx = preferredIdx >= 0 ? preferredIdx : 0;
    for (let i = startIdx; i < AROUND_WIDEN_KEYS.length; i += 1) {
      const key = AROUND_WIDEN_KEYS[i];
      if (isIsoDateInGlobalRange(day, resolveGlobalDateRange(key, now))) return key;
    }
    return 'all_available';
  }

  if (mode === 'future' && !targetIsFutureOrToday) return 'all_available';
  if (mode === 'past' && targetIsFutureOrToday) return 'all_available';
  if (mode === 'all') return preferred;

  const widenOrder = targetIsFutureOrToday ? FUTURE_WIDEN_KEYS : PAST_WIDEN_KEYS;
  const preferredIdx = widenOrder.indexOf(preferred);
  const startIdx = preferredIdx >= 0 ? preferredIdx : 0;
  for (let i = startIdx; i < widenOrder.length; i += 1) {
    const key = widenOrder[i];
    if (isIsoDateInGlobalRange(day, resolveGlobalDateRange(key, now))) return key;
  }
  return 'all_available';
};
