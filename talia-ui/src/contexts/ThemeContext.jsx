/**
 * ThemeProvider / useTheme — presentation (CSS tokens) only: fonts, colours, palette, named appearance profiles.
 * Themes are appearance only and must not leak knobs across Style picks or touch business filters.
 * See `docs/APPEARANCE-THEME-METHODOLOGY.md`. Global criteria stay on the dashboard config bus.
 * Persistence: GraphQL `appearanceSettings` → Supabase `config_setting`.
 */

/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import theme from '../config/themes';
import { initChartDefaults } from '../lib/chartConfig';
import { trackedFetchGraphql } from '../services/data/trackedGraphql';
import {
  APPEARANCE_SETTINGS_QUERY,
  SAVE_APPEARANCE_PROFILES_MUTATION,
  SAVE_APPEARANCE_SETTINGS_MUTATION,
  TALIA_APPEARANCE_SETTINGS_UPDATED_EVENT,
} from '../graphql/taliaAppearanceOperations';
import {
  TALIA_UI_THEME_REGISTRY_QUERY,
  TALIA_UI_THEME_REGISTRY_UPDATED_EVENT,
} from '../graphql/taliaUiThemeRegistryOperations';
import { resolveTaliaAppearanceUserId } from '../lib/resolveTaliaAppearanceUserId';
import { useSupabaseAuth } from './SupabaseAuthContext.jsx';
import {
  TALIA_UI_THEME_KEYS,
  TALIA_UI_THEMES,
  mergeTaliaUiThemesFromDb,
  resolveThemeDefaultHeaderLogoUrl,
} from '../themes/taliaUiThemes';
import {
  buildPaletteStyleAppearance,
  getDefaultAppearanceSettings,
  mergeAppearanceSettings,
} from '../themes/appearanceDefaults';
import { publishDashboardGlobalConfig } from '../services/dashboardUiState';
import { loadRoleAppearanceThemes } from '../services/data/roleCriteriaService';
import { isAdmin, isSuperUser, normalizeRole } from '../utils/roleUtils';

const ThemeContext = createContext();
const LEGACY_APPEARANCE_MIGRATE_PREFIX = 'taliaAppearanceMigrated:';

/** Old App.jsx sidebar used `fontSettings.theme` with default/dark/light — not Talia bg ids. */
const LEGACY_APP_THEME_TO_BG = Object.freeze({
  default: 'midnight',
  dark: 'midnight',
  light: 'porcelain',
});

const inferLocaleDefaultCurrency = () => {
  try {
    const region = Intl.DateTimeFormat().resolvedOptions().region;
    if (!region || typeof region !== 'string') return 'USD';
    const map = {
      AU: 'AUD',
      GB: 'GBP',
      NZ: 'NZD',
      CA: 'CAD',
      JP: 'JPY',
      CH: 'CHF',
      US: 'USD',
    };
    if (map[region]) return map[region];
    const euro = new Set([
      'AT', 'BE', 'CY', 'EE', 'FI', 'FR', 'DE', 'GR', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL',
      'PT', 'SK', 'SI', 'ES',
    ]);
    if (euro.has(region)) return 'EUR';
  } catch {
    // ignore
  }
  return 'USD';
};

const normalizeDefaultDisplayCurrency = (raw, fallback = 'USD') => {
  const fb = typeof fallback === 'string' && /^[A-Z]{3}$/i.test(fallback)
    ? fallback.toUpperCase()
    : 'USD';
  const s = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (s === 'ALL') return 'ALL';
  if (!/^[A-Z]{3}$/.test(s)) return fb;
  try {
    Intl.NumberFormat('en-US', { style: 'currency', currency: s, maximumFractionDigits: 0 }).format(1);
    return s;
  } catch {
    return fb;
  }
};

const hexToRgb = (hex) => {
  if (typeof hex !== 'string') return null;
  const value = hex.trim().replace('#', '');
  const normalized = value.length === 3
    ? value.split('').map((c) => `${c}${c}`).join('')
    : value;
  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) return null;
  return [
    parseInt(normalized.slice(0, 2), 16),
    parseInt(normalized.slice(2, 4), 16),
    parseInt(normalized.slice(4, 6), 16),
  ];
};

const normalizeCustomBackgroundHex = (value) => {
  if (value == null) return '';
  const rgb = hexToRgb(String(value));
  if (!rgb) return '';
  const h = (n) => n.toString(16).padStart(2, '0');
  return `#${h(rgb[0])}${h(rgb[1])}${h(rgb[2])}`.toLowerCase();
};

const mixRgb = (fromRgb, toRgb, t) => ([
  Math.round(fromRgb[0] + (toRgb[0] - fromRgb[0]) * t),
  Math.round(fromRgb[1] + (toRgb[1] - fromRgb[1]) * t),
  Math.round(fromRgb[2] + (toRgb[2] - fromRgb[2]) * t),
]);

const normalizeMenuDisappearMs = (value, fallback = 5000) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(30000, Math.max(1000, Math.round(parsed)));
};

const normalizeSidebarAutoCloseMs = (value, fallback = 8000) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(60000, Math.max(1000, Math.round(parsed)));
};

/** Delay before dense HoverPreview cards appear (ms). */
const normalizeHoverPreviewDelayMs = (value, fallback = 10) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(1000, Math.max(0, Math.round(parsed)));
};

/** Opacity of dense HoverPreview cards (0–100). */
const normalizeHoverPreviewOpacity = (value, fallback = 88) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(100, Math.max(20, Math.round(parsed)));
};

const normalizeSidebarDisplayMode = (value, fallback = 'panel') => (
  value === 'overlay' ? 'overlay' : fallback
);

const normalizeTableLayoutMode = (value, fallback = 'best') => (
  value === 'data' || value === 'width' || value === 'best' ? value : fallback
);

/** @deprecated Import from `../themes/taliaUiThemes` */
export { TALIA_BG_PRESETS, TALIA_UI_THEME_KEYS as TALIA_BG_COLOR_KEYS } from '../themes/taliaUiThemes';

/**
 * Font families available in the application
 */
const FONT_FAMILIES = {
  Inter: {
    name: 'Inter',
    value: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    description: 'Modern, clean, highly readable'
  },
  'Work Sans': {
    name: 'Work Sans',
    value: '"Work Sans", Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    description: 'Geometric modern sans — clear at small UI sizes'
  },
  'IBM Plex Sans': {
    name: 'IBM Plex Sans',
    value: '"IBM Plex Sans", "Source Sans 3", Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    description: 'Dense UI font with excellent legibility'
  },
  'Source Sans 3': {
    name: 'Source Sans 3',
    value: '"Source Sans 3", Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    description: 'Clean, modern, and compact'
  },
  'Roboto': {
    name: 'Roboto',
    value: 'Roboto, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    description: 'Google\'s data-friendly font'
  },
  'Source Sans Pro': {
    name: 'Source Sans Pro',
    value: '"Source Sans Pro", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    description: 'Adobe\'s professional font'
  },
  'Arial': {
    name: 'Arial',
    value: 'Arial, Helvetica, sans-serif',
    description: 'Classic, widely supported'
  },
  'Verdana': {
    name: 'Verdana',
    value: 'Verdana, Geneva, sans-serif',
    description: 'High readability, screen-optimized'
  },
  'Georgia': {
    name: 'Georgia',
    value: 'Georgia, "Times New Roman", serif',
    description: 'Elegant serif, print-friendly'
  },
  'Pacifico (Script)': {
    name: 'Pacifico (Script)',
    value: '"Pacifico", "Brush Script MT", "Segoe Script", cursive',
    description: 'Flowing script style with playful personality'
  },
  'Bangers (Funny)': {
    name: 'Bangers (Funny)',
    value: '"Bangers", "Comic Sans MS", "Marker Felt", cursive',
    description: 'Bold comic-style lettering for fun presentations'
  },
  'Press Start 2P (Retro)': {
    name: 'Press Start 2P (Retro)',
    value: '"Press Start 2P", "Courier New", monospace',
    description: 'Classic pixel arcade look with retro vibes'
  }
};

/**
 * Hook to access theme values
 */
export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};

/**
 * Theme Provider Component
 * Provides theme values and font settings to the application
 */
export const ThemeProvider = ({ children }) => {
  const { user, loading: authLoading } = useSupabaseAuth();
  const appearanceUserId = resolveTaliaAppearanceUserId(user);
  const userRole = normalizeRole(user?.role);
  const canAuthorAppearanceProfiles = isAdmin(userRole) || isSuperUser(userRole);

  const [fontSize, setFontSize] = useState(10);
  const [fontFamily, setFontFamily] = useState('Inter');
  const [textIntensity, setTextIntensity] = useState(45);
  const [groupColorIntensity, setGroupColorIntensity] = useState(60);
  const [rowColorIntensity, setRowColorIntensity] = useState(40);
  const [oddRowIntensity, setOddRowIntensity] = useState(40);
  const [cardColorIntensity, setCardColorIntensity] = useState(40);
  const [evenRowIntensity, setEvenRowIntensity] = useState(20);
  const [componentPadding, setComponentPadding] = useState(50);
  const [accentColor, setAccentColor] = useState('blue');
  const [rowAccentColor, setRowAccentColor] = useState('slate');
  const [cardAccentColor, setCardAccentColor] = useState('slate');
  const [groupColorHex, setGroupColorHex] = useState('#385c94');
  const [rowHoverColorHex, setRowHoverColorHex] = useState('#7890a8');
  const [oddRowColorHex, setOddRowColorHex] = useState('#c8cdd7');
  const [evenRowColorHex, setEvenRowColorHex] = useState('#ffffff');
  const [tableHeaderColorHex, setTableHeaderColorHex] = useState('#3f5784');
  const [cardColorHex, setCardColorHex] = useState('#252a37');
  const [tableHeaderIntensity, setTableHeaderIntensity] = useState(60);
  /** Dock tab-strip + in-panel `.talia-report__header` chrome */
  const [panelHeaderColorHex, setPanelHeaderColorHex] = useState('#1a1d33');
  const [panelHeaderIntensity, setPanelHeaderIntensity] = useState(72);
  const [tabContrastIntensity, setTabContrastIntensity] = useState(55);
  /** Active dock-tab tint (default warm amber — the previous helpful “orange” cue). */
  const [tabColorHex, setTabColorHex] = useState('#b08d57');
  /** Tab title size as % of Appearance font size (100 = same as general font). */
  const [tabFontScalePercent, setTabFontScalePercent] = useState(100);
  /** How strongly inactive tabs show a dim wash of the active tab color. */
  const [tabInactiveIntensity, setTabInactiveIntensity] = useState(35);
  const [panelTitlesVisible, setPanelTitlesVisible] = useState(true);
  const [actionsVisible, setActionsVisible] = useState(true);
  /** Panel operation controls (`talia-report__controls`) — opt-in; Views live in tab Options. */
  const [controlsVisible, setControlsVisible] = useState(false);
  const [menuDisappearMs, setMenuDisappearMs] = useState(
    normalizeMenuDisappearMs(undefined, 5000)
  );
  const [hoverPreviewDelayMs, setHoverPreviewDelayMs] = useState(
    normalizeHoverPreviewDelayMs(undefined, 10)
  );
  const [hoverPreviewOpacity, setHoverPreviewOpacity] = useState(
    normalizeHoverPreviewOpacity(undefined, 88)
  );
  const [sidebarAutoCloseEnabled, setSidebarAutoCloseEnabled] = useState(false);
  const [sidebarAutoCloseMs, setSidebarAutoCloseMs] = useState(
    normalizeSidebarAutoCloseMs(undefined, 8000)
  );
  const [sidebarDisplayMode, setSidebarDisplayMode] = useState(
    normalizeSidebarDisplayMode(undefined, 'panel')
  );
  const [calloutsVisible, setCalloutsVisible] = useState(false);
  const [chartLegendsVisible, setChartLegendsVisible] = useState(true);
  /** true = departure (DTD 0) on the left — global for all DTD charts */
  const [dtdDepartureLeft, setDtdDepartureLeft] = useState(true);
  const [gameSoundEnabled, setGameSoundEnabled] = useState(true);
  const [defaultDisplayCurrency, setDefaultDisplayCurrencyState] = useState(() =>
    normalizeDefaultDisplayCurrency(undefined, inferLocaleDefaultCurrency())
  );
  const [tableLayoutMode, setTableLayoutModeState] = useState(() => {
    try {
      const inMemory = window?.__taliaTableLayoutMode;
      if (inMemory === 'data' || inMemory === 'width' || inMemory === 'best') return inMemory;
      const saved = window?.localStorage?.getItem?.('taliaTableLayoutMode');
      return normalizeTableLayoutMode(saved, 'best');
    } catch {
      return 'best';
    }
  });
  const setTableLayoutMode = useCallback((next) => {
    setTableLayoutModeState(normalizeTableLayoutMode(next, 'best'));
  }, []);

  const setDefaultDisplayCurrency = useCallback((next) => {
    setDefaultDisplayCurrencyState(
      normalizeDefaultDisplayCurrency(
        typeof next === 'string' ? next : String(next ?? ''),
        inferLocaleDefaultCurrency()
      )
    );
  }, []);

  const [appearanceProfiles, setAppearanceProfiles] = useState([]);
  const [activeAppearanceProfileId, setActiveAppearanceProfileId] = useState('');
  const [appearanceDbLoaded, setAppearanceDbLoaded] = useState(false);
  const [themeRegistryFromDb, setThemeRegistryFromDb] = useState({ themes: {}, assets: {} });
  /** Role allow-list for Style palettes; empty = product default (all built-in keys). */
  const [roleAllowedThemeKeys, setRoleAllowedThemeKeys] = useState([]);
  const saveSettingsTimerRef = useRef(null);
  const saveProfilesTimerRef = useRef(null);
  /** Bumped when profiles are (re)loaded from the server so stale debounced saves cannot overwrite admin import / API writes. */
  const appearanceProfilesServerEpochRef = useRef(0);
  /** After a server hydrate, skip the next debounced persist so we do not echo load → wipe. */
  const skipNextSettingsPersistRef = useRef(false);
  const skipNextProfilesPersistRef = useRef(false);
  /** True only after appearanceSettings has been applied from the server for this session/user. */
  const appearanceHydratedRef = useRef(false);

  const mergedTaliaUiThemes = useMemo(
    () => mergeTaliaUiThemesFromDb(TALIA_UI_THEMES, themeRegistryFromDb.themes),
    [themeRegistryFromDb.themes]
  );

  const taliaUiThemeKeysOrdered = useMemo(() => {
    const keys = Object.keys(mergedTaliaUiThemes);
    const ordered = [...TALIA_UI_THEME_KEYS];
    for (const k of keys) {
      if (!ordered.includes(k)) ordered.push(k);
    }
    return ordered;
  }, [mergedTaliaUiThemes]);

  const styleAllowedPaletteKeys = useMemo(() => {
    const allow = roleAllowedThemeKeys.length > 0
      ? roleAllowedThemeKeys
      : [...TALIA_UI_THEME_KEYS];
    const allowSet = new Set(allow);
    return taliaUiThemeKeysOrdered.filter((key) => allowSet.has(key));
  }, [roleAllowedThemeKeys, taliaUiThemeKeysOrdered]);

  const normalizeBgColorKey = useCallback((value, fallback = 'midnight') => {
    if (typeof value !== 'string') return fallback;
    const k = value.trim();
    if (!k) return fallback;
    if (Object.prototype.hasOwnProperty.call(mergedTaliaUiThemes, k)) return k;
    const lower = k.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(mergedTaliaUiThemes, lower)) return lower;
    if (Object.prototype.hasOwnProperty.call(LEGACY_APP_THEME_TO_BG, lower)) {
      return LEGACY_APP_THEME_TO_BG[lower];
    }
    return fallback;
  }, [mergedTaliaUiThemes]);

  const [bgColor, setBgColorState] = useState('midnight');
  const setBgColor = useCallback((next) => {
    setBgColorState(normalizeBgColorKey(typeof next === 'string' ? next : String(next), 'midnight'));
  }, [normalizeBgColorKey]);

  const resolveThemeDefaultHeaderLogoForTheme = useCallback(
    (themeKey) => {
      const meta = mergedTaliaUiThemes[themeKey];
      if (!meta) return '';
      return resolveThemeDefaultHeaderLogoUrl(meta, themeRegistryFromDb.assets) || '';
    },
    [mergedTaliaUiThemes, themeRegistryFromDb.assets]
  );

  const [headerLogoUrl, setHeaderLogoUrl] = useState('');
  const [headerLogoVisible, setHeaderLogoVisible] = useState(true);

  const [customBackgroundHex, setCustomBackgroundHexState] = useState('');
  const setCustomBackgroundHex = useCallback((next) => {
    if (next == null || next === '') {
      setCustomBackgroundHexState('');
      return;
    }
    const n = normalizeCustomBackgroundHex(next);
    setCustomBackgroundHexState(n || '');
  }, []);

  const selectedFont = FONT_FAMILIES[fontFamily] || FONT_FAMILIES['Inter'];

  const buildCurrentAppearanceSettings = useCallback(() => ({
    fontFamily,
    fontSize,
    textIntensity,
    groupColorIntensity,
    rowColorIntensity,
    oddRowIntensity,
    evenRowIntensity,
    cardColorIntensity,
    componentPadding,
    bgColor,
    groupColorHex,
    rowHoverColorHex,
    oddRowColorHex,
    evenRowColorHex,
    tableHeaderColorHex,
    cardColorHex,
    tableHeaderIntensity,
    panelHeaderColorHex,
    panelHeaderIntensity,
    tabContrastIntensity,
    tabColorHex,
    tabFontScalePercent,
    tabInactiveIntensity,
    panelTitlesVisible,
    actionsVisible,
    controlsVisible,
    menuDisappearMs,
    hoverPreviewDelayMs,
    hoverPreviewOpacity,
    sidebarAutoCloseEnabled,
    sidebarAutoCloseMs,
    sidebarDisplayMode,
    calloutsVisible,
    chartLegendsVisible,
    dtdDepartureLeft,
    gameSoundEnabled,
    defaultDisplayCurrency,
    tableLayoutMode,
    headerLogoUrl,
    headerLogoVisible,
    customBackgroundHex,
  }), [fontFamily, fontSize, textIntensity, groupColorIntensity, rowColorIntensity, oddRowIntensity, evenRowIntensity, cardColorIntensity, componentPadding, bgColor, groupColorHex, rowHoverColorHex, oddRowColorHex, evenRowColorHex,     tableHeaderColorHex, cardColorHex, tableHeaderIntensity, panelHeaderColorHex, panelHeaderIntensity, tabContrastIntensity, tabColorHex, tabFontScalePercent, tabInactiveIntensity, panelTitlesVisible, actionsVisible, controlsVisible, menuDisappearMs, hoverPreviewDelayMs, hoverPreviewOpacity, sidebarAutoCloseEnabled, sidebarAutoCloseMs, sidebarDisplayMode, calloutsVisible, chartLegendsVisible, dtdDepartureLeft, gameSoundEnabled, defaultDisplayCurrency, tableLayoutMode, headerLogoUrl, headerLogoVisible, customBackgroundHex]);

  /**
   * Apply a full working-appearance object (defaults already merged at call sites).
   * Style profile/palette picks and DB load must not partially merge leftovers.
   */
  const applyAppearanceSettings = (settings) => {
    if (!settings || typeof settings !== 'object') return false;
    if (settings.fontFamily) setFontFamily(settings.fontFamily);
    if (Number.isFinite(settings.fontSize)) setFontSize(settings.fontSize);
    if (Number.isFinite(settings.textIntensity)) setTextIntensity(settings.textIntensity);
    if (Number.isFinite(settings.groupColorIntensity)) setGroupColorIntensity(settings.groupColorIntensity);
    if (Number.isFinite(settings.rowColorIntensity)) setRowColorIntensity(settings.rowColorIntensity);
    if (Number.isFinite(settings.oddRowIntensity)) setOddRowIntensity(settings.oddRowIntensity);
    if (Number.isFinite(settings.evenRowIntensity)) setEvenRowIntensity(settings.evenRowIntensity);
    if (Number.isFinite(settings.cardColorIntensity)) setCardColorIntensity(settings.cardColorIntensity);
    if (Number.isFinite(settings.componentPadding)) setComponentPadding(settings.componentPadding);
    if (settings.accentColor) setAccentColor(settings.accentColor);
    if (settings.rowAccentColor) setRowAccentColor(settings.rowAccentColor);
    if (settings.cardAccentColor) setCardAccentColor(settings.cardAccentColor);
    const rawBg =
      (Object.prototype.hasOwnProperty.call(settings, 'bgColor') && settings.bgColor != null && String(settings.bgColor).trim() !== '')
        ? String(settings.bgColor).trim()
        : (Object.prototype.hasOwnProperty.call(settings, 'currentTheme') && settings.currentTheme != null && String(settings.currentTheme).trim() !== '')
          ? String(settings.currentTheme).trim()
          : (Object.prototype.hasOwnProperty.call(settings, 'theme') && settings.theme != null && String(settings.theme).trim() !== '')
            ? String(settings.theme).trim()
            : null;
    if (rawBg) {
      setBgColor(rawBg);
    }
    if (Object.prototype.hasOwnProperty.call(settings, 'customBackgroundHex')) {
      const raw = settings.customBackgroundHex;
      if (raw == null || raw === '') {
        setCustomBackgroundHex('');
      } else {
        setCustomBackgroundHex(String(raw));
      }
    }
    if (Object.prototype.hasOwnProperty.call(settings, 'headerLogoUrl')) {
      setHeaderLogoUrl(typeof settings.headerLogoUrl === 'string' ? settings.headerLogoUrl : '');
    }
    if (Object.prototype.hasOwnProperty.call(settings, 'headerLogoVisible')) {
      setHeaderLogoVisible(settings.headerLogoVisible !== false);
    }
    if (settings.groupColorHex) setGroupColorHex(settings.groupColorHex);
    if (settings.rowHoverColorHex) setRowHoverColorHex(settings.rowHoverColorHex);
    if (settings.oddRowColorHex) setOddRowColorHex(settings.oddRowColorHex);
    if (settings.evenRowColorHex) setEvenRowColorHex(settings.evenRowColorHex);
    if (settings.tableHeaderColorHex) setTableHeaderColorHex(settings.tableHeaderColorHex);
    if (settings.cardColorHex) setCardColorHex(settings.cardColorHex);
    if (Number.isFinite(settings.tableHeaderIntensity)) setTableHeaderIntensity(settings.tableHeaderIntensity);
    if (settings.panelHeaderColorHex) setPanelHeaderColorHex(settings.panelHeaderColorHex);
    if (Number.isFinite(settings.panelHeaderIntensity)) setPanelHeaderIntensity(settings.panelHeaderIntensity);
    if (Number.isFinite(settings.tabContrastIntensity)) setTabContrastIntensity(settings.tabContrastIntensity);
    if (settings.tabColorHex) setTabColorHex(settings.tabColorHex);
    if (Number.isFinite(settings.tabFontScalePercent)) setTabFontScalePercent(settings.tabFontScalePercent);
    if (Number.isFinite(settings.tabInactiveIntensity)) setTabInactiveIntensity(settings.tabInactiveIntensity);
    if (Object.prototype.hasOwnProperty.call(settings, 'panelTitlesVisible')) {
      setPanelTitlesVisible(settings.panelTitlesVisible !== false);
    }
    const hasActionsSetting = Object.prototype.hasOwnProperty.call(settings, 'actionsVisible');
    const hasControlsSetting = Object.prototype.hasOwnProperty.call(settings, 'controlsVisible');
    if (hasActionsSetting) {
      const next = settings.actionsVisible !== false;
      setActionsVisible(next);
      setControlsVisible(next);
    } else if (hasControlsSetting) {
      const next = settings.controlsVisible === true;
      setActionsVisible(next);
      setControlsVisible(next);
    }
    if (Object.prototype.hasOwnProperty.call(settings, 'menuDisappearMs')) {
      setMenuDisappearMs(normalizeMenuDisappearMs(settings.menuDisappearMs, 5000));
    }
    if (Object.prototype.hasOwnProperty.call(settings, 'hoverPreviewDelayMs')) {
      setHoverPreviewDelayMs(normalizeHoverPreviewDelayMs(settings.hoverPreviewDelayMs, 10));
    }
    if (Object.prototype.hasOwnProperty.call(settings, 'hoverPreviewOpacity')) {
      setHoverPreviewOpacity(normalizeHoverPreviewOpacity(settings.hoverPreviewOpacity, 88));
    }
    if (Object.prototype.hasOwnProperty.call(settings, 'sidebarAutoCloseEnabled')) {
      setSidebarAutoCloseEnabled(settings.sidebarAutoCloseEnabled === true);
    }
    if (Object.prototype.hasOwnProperty.call(settings, 'sidebarAutoCloseMs')) {
      setSidebarAutoCloseMs(normalizeSidebarAutoCloseMs(settings.sidebarAutoCloseMs, 8000));
    }
    if (Object.prototype.hasOwnProperty.call(settings, 'sidebarDisplayMode')) {
      setSidebarDisplayMode(normalizeSidebarDisplayMode(settings.sidebarDisplayMode, 'panel'));
    }
    if (Object.prototype.hasOwnProperty.call(settings, 'calloutsVisible')) {
      setCalloutsVisible(settings.calloutsVisible === true);
    }
    if (Object.prototype.hasOwnProperty.call(settings, 'chartLegendsVisible')) {
      setChartLegendsVisible(settings.chartLegendsVisible !== false);
    }
    if (Object.prototype.hasOwnProperty.call(settings, 'dtdDepartureLeft')) {
      setDtdDepartureLeft(settings.dtdDepartureLeft !== false);
    }
    if (Object.prototype.hasOwnProperty.call(settings, 'gameSoundEnabled')) {
      setGameSoundEnabled(settings.gameSoundEnabled !== false);
    }
    if (Object.prototype.hasOwnProperty.call(settings, 'defaultDisplayCurrency')) {
      setDefaultDisplayCurrencyState(
        normalizeDefaultDisplayCurrency(settings.defaultDisplayCurrency, inferLocaleDefaultCurrency())
      );
    }
    if (Object.prototype.hasOwnProperty.call(settings, 'tableLayoutMode')) {
      setTableLayoutModeState(normalizeTableLayoutMode(settings.tableLayoutMode, 'best'));
    }
    return true;
  };

  /** Full replace: defaults ⊕ settings so sparse blobs cannot leak prior knobs. */
  const applyAppearanceSettingsReplace = (settings) => (
    applyAppearanceSettings(mergeAppearanceSettings(settings))
  );

  const applyAppearanceProfile = (profileId, profilesList = appearanceProfiles) => {
    const profile = profilesList.find((entry) => entry.id === profileId);
    if (!profile) return false;
    const s = profile.settings && typeof profile.settings === 'object' ? profile.settings : {};
    applyAppearanceSettingsReplace(s);
    setActiveAppearanceProfileId(profile.id);
    return true;
  };

  const saveAppearanceProfile = (name, options = {}) => {
    const trimmed = String(name || '').trim();
    if (!trimmed) return null;
    const targetId = options.profileId && appearanceProfiles.some((entry) => entry.id === options.profileId)
      ? options.profileId
      : null;
    const settings = buildCurrentAppearanceSettings();
    const now = new Date().toISOString();
    if (targetId) {
      setAppearanceProfiles((prev) =>
        prev.map((entry) =>
          entry.id === targetId
            ? { ...entry, name: trimmed, settings, updatedAt: now }
            : entry
        )
      );
      setActiveAppearanceProfileId(targetId);
      return targetId;
    }
    const profileId = `ap-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setAppearanceProfiles((prev) => [...prev, { id: profileId, name: trimmed, settings, updatedAt: now }]);
    setActiveAppearanceProfileId(profileId);
    return profileId;
  };

  /**
   * Header/sidebar Style menu: role-allowed palettes only.
   * Named profiles appear only for ADMIN/SUPER_USER (authoring); end users see palettes alone.
   */
  const appearanceStyleSelectOptions = useMemo(() => {
    const paletteKeys = styleAllowedPaletteKeys.length > 0
      ? styleAllowedPaletteKeys
      : [...TALIA_UI_THEME_KEYS];
    const keySet = new Set(paletteKeys);
    // Always keep the working palette visible even if role allow-list is narrow.
    if (bgColor && !keySet.has(bgColor) && (
      Object.prototype.hasOwnProperty.call(mergedTaliaUiThemes, bgColor)
      || taliaUiThemeKeysOrdered.includes(bgColor)
    )) {
      keySet.add(bgColor);
    }
    const paletteOpts = [...keySet].map((key) => ({
      key,
      label: mergedTaliaUiThemes[key]?.label || key,
    }));
    if (!canAuthorAppearanceProfiles || appearanceProfiles.length === 0) return paletteOpts;
    return [...appearanceProfiles.map((p) => ({ key: p.id, label: p.name })), ...paletteOpts];
  }, [
    appearanceProfiles,
    bgColor,
    canAuthorAppearanceProfiles,
    mergedTaliaUiThemes,
    styleAllowedPaletteKeys,
    taliaUiThemeKeysOrdered,
  ]);

  const appearanceStyleSelectValue = useMemo(() => {
    if (activeAppearanceProfileId && appearanceProfiles.some((p) => p.id === activeAppearanceProfileId)) {
      return activeAppearanceProfileId;
    }
    if (
      bgColor
      && (Object.prototype.hasOwnProperty.call(mergedTaliaUiThemes, bgColor)
        || taliaUiThemeKeysOrdered.includes(bgColor))
    ) {
      return bgColor;
    }
    return appearanceStyleSelectOptions[0]?.key || '';
  }, [activeAppearanceProfileId, appearanceProfiles, bgColor, mergedTaliaUiThemes, taliaUiThemeKeysOrdered, appearanceStyleSelectOptions]);

  useEffect(() => {
    if (authLoading) return undefined;
    appearanceHydratedRef.current = false;
    skipNextSettingsPersistRef.current = true;
    skipNextProfilesPersistRef.current = true;
    applyAppearanceSettings({
      ...getDefaultAppearanceSettings(),
      defaultDisplayCurrency: normalizeDefaultDisplayCurrency(undefined, inferLocaleDefaultCurrency()),
    });
    setAppearanceProfiles([]);
    setActiveAppearanceProfileId('');
    setAppearanceDbLoaded(false);
    setRoleAllowedThemeKeys([]);
    return undefined;
  }, [authLoading, appearanceUserId]);

  useEffect(() => {
    let cancelled = false;
    if (authLoading) return undefined;

    const loadRoleThemes = async () => {
      const result = await loadRoleAppearanceThemes(userRole, {
        component: 'ThemeContext',
      });
      if (cancelled) return;
      setRoleAllowedThemeKeys(
        Array.isArray(result?.allowedThemeKeys) ? result.allowedThemeKeys : []
      );
    };

    loadRoleThemes();
    return () => {
      cancelled = true;
    };
  }, [authLoading, userRole]);

  useEffect(() => {
    let cancelled = false;
    if (authLoading) return undefined;

    const loadAppearanceSettings = async () => {
      appearanceProfilesServerEpochRef.current += 1;
      if (saveProfilesTimerRef.current) {
        clearTimeout(saveProfilesTimerRef.current);
        saveProfilesTimerRef.current = null;
      }
      const userId = appearanceUserId;
      const appearanceVariables =
        userId != null && String(userId).trim() !== '' ? { userId: String(userId) } : {};
      const loadPurpose =
        userId != null && String(userId).trim() !== ''
          ? `Load appearance settings for Talia user ${userId}`
          : 'Load global appearance settings (no Talia user id on session yet)';
      try {
        const [appearanceData, registryData] = await Promise.all([
          trackedFetchGraphql({
            query: APPEARANCE_SETTINGS_QUERY,
            variables: appearanceVariables,
            component: 'ThemeContext',
            purpose: loadPurpose,
            tableName: 'config_setting'
          }),
          trackedFetchGraphql({
            query: TALIA_UI_THEME_REGISTRY_QUERY,
            component: 'ThemeContext',
            purpose: 'Load UI theme registry from database',
            tableName: 'config_setting'
          })
        ]);
        if (cancelled) return;
        const reg = registryData?.taliaUiThemeRegistry;
        setThemeRegistryFromDb({
          themes: reg?.themes && typeof reg.themes === 'object' ? reg.themes : {},
          assets: reg?.assets && typeof reg.assets === 'object' ? reg.assets : {}
        });
        const payload = appearanceData?.appearanceSettings;
        const dbHasSettings = payload?.settings && typeof payload.settings === 'object'
          && Object.keys(payload.settings).length > 0;

        const loadedProfiles = Array.isArray(payload?.profiles)
          ? payload.profiles
            .filter((entry) => entry?.id)
            .map((entry) => ({
              id: entry.id,
              name: String(entry.name || '').trim() || `Profile ${String(entry.id).slice(-6)}`,
              settings: entry.settings && typeof entry.settings === 'object' ? entry.settings : {},
              updatedAt: entry.updatedAt || new Date().toISOString()
            }))
          : [];
        if (Array.isArray(payload?.profiles)) {
          setAppearanceProfiles(loadedProfiles);
        }

        const activeId =
          typeof payload?.activeProfileId === 'string' && payload.activeProfileId
            ? payload.activeProfileId
            : '';
        const activeProfile = activeId
          ? loadedProfiles.find((entry) => entry.id === activeId)
          : null;

        // Hydrate must not immediately re-persist (empty profiles would wipe the DB).
        skipNextSettingsPersistRef.current = true;
        skipNextProfilesPersistRef.current = true;

        // Active profile wins (full replace). Orphan active id → clear and use flat settings.
        if (activeProfile) {
          applyAppearanceProfile(activeId, loadedProfiles);
        } else {
          if (dbHasSettings) {
            applyAppearanceSettingsReplace(payload.settings);
          }
          setActiveAppearanceProfileId('');
        }

        const migrateKey =
          userId != null && String(userId).trim() !== ''
            ? `${LEGACY_APPEARANCE_MIGRATE_PREFIX}${userId}`
            : null;
        const dbHasProfiles = Array.isArray(payload?.profiles) && payload.profiles.length > 0;
        if (migrateKey && !sessionStorage.getItem(migrateKey)) {
          try {
            const layoutRaw = localStorage.getItem('taliaLayout');
            const parsedLayout = layoutRaw ? JSON.parse(layoutRaw) : {};
            const legacyFs = parsedLayout?.fontSettings && typeof parsedLayout.fontSettings === 'object'
              ? parsedLayout.fontSettings
              : null;
            const profilesRaw = localStorage.getItem('taliaAppearanceProfiles');
            let legacyProfiles = [];
            if (profilesRaw) {
              const pr = JSON.parse(profilesRaw);
              legacyProfiles = Array.isArray(pr) ? pr.filter((e) => e?.id && e?.name && e?.settings) : [];
            }
            const legacyActive = localStorage.getItem('taliaActiveAppearanceProfileId') || '';
            const hasLegacyFs = legacyFs && Object.keys(legacyFs).length > 0;
            const migrateSettings = !dbHasSettings && hasLegacyFs;
            const migrateProfiles = !dbHasProfiles && legacyProfiles.length > 0;
            const migrateActiveOnly = legacyActive && !migrateSettings && !migrateProfiles;
            const hasLegacy = hasLegacyFs || legacyProfiles.length > 0 || legacyActive;
            const shouldMigrate = hasLegacy && (migrateSettings || migrateProfiles || migrateActiveOnly);

            if (shouldMigrate) {
              if (migrateSettings) {
                await trackedFetchGraphql({
                  query: SAVE_APPEARANCE_SETTINGS_MUTATION,
                  variables: {
                    settings: legacyFs,
                    activeProfileId: legacyActive || null,
                    userId
                  },
                  component: 'ThemeContext',
                  purpose: `One-time legacy appearance migration for Talia user ${userId}`,
                  tableName: 'config_setting'
                });
                applyAppearanceSettingsReplace(legacyFs);
              } else if (migrateActiveOnly) {
                await trackedFetchGraphql({
                  query: SAVE_APPEARANCE_SETTINGS_MUTATION,
                  variables: {
                    settings: {},
                    activeProfileId: legacyActive,
                    userId
                  },
                  component: 'ThemeContext',
                  purpose: `One-time legacy active profile id for Talia user ${userId}`,
                  tableName: 'config_setting'
                });
              }
              if (migrateProfiles) {
                await trackedFetchGraphql({
                  query: SAVE_APPEARANCE_PROFILES_MUTATION,
                  variables: { profiles: legacyProfiles, userId },
                  component: 'ThemeContext',
                  purpose: `One-time legacy profiles migration for Talia user ${userId}`,
                  tableName: 'config_setting'
                });
                setAppearanceProfiles(legacyProfiles);
              }
              if (legacyActive && (migrateSettings || migrateProfiles || migrateActiveOnly)) {
                setActiveAppearanceProfileId(legacyActive);
              }
              localStorage.removeItem('taliaAppearanceProfiles');
              localStorage.removeItem('taliaActiveAppearanceProfileId');
              if (layoutRaw) {
                const next = { ...parsedLayout };
                delete next.fontSettings;
                localStorage.setItem('taliaLayout', JSON.stringify(next));
              }
              sessionStorage.setItem(migrateKey, '1');
              console.log(`[ThemeContext] Migrated legacy browser appearance to DB for Talia user ${userId}`);
            }
          } catch (migrateErr) {
            console.warn('[ThemeContext] Legacy appearance migration skipped:', migrateErr);
          }
        }
      } catch (error) {
        console.warn('[ThemeContext] Failed to load appearance settings from DB:', error);
      } finally {
        if (!cancelled) {
          // Mark hydrated even on failure so the user can still change & save;
          // skip one persist cycle so we do not write the pre-load defaults.
          skipNextSettingsPersistRef.current = true;
          skipNextProfilesPersistRef.current = true;
          appearanceHydratedRef.current = true;
          setAppearanceDbLoaded(true);
        }
      }
    };
    loadAppearanceSettings();
    return () => {
      cancelled = true;
    };
  }, [authLoading, appearanceUserId]);

  useEffect(() => {
    const refreshRegistry = async () => {
      try {
        const registryData = await trackedFetchGraphql({
          query: TALIA_UI_THEME_REGISTRY_QUERY,
          component: 'ThemeContext',
          purpose: 'Refresh UI theme registry after admin update',
          tableName: 'config_setting',
        });
        const reg = registryData?.taliaUiThemeRegistry;
        setThemeRegistryFromDb({
          themes: reg?.themes && typeof reg.themes === 'object' ? reg.themes : {},
          assets: reg?.assets && typeof reg.assets === 'object' ? reg.assets : {},
        });
      } catch (err) {
        console.warn('[ThemeContext] Theme registry refresh failed:', err);
      }
    };
    window.addEventListener(TALIA_UI_THEME_REGISTRY_UPDATED_EVENT, refreshRegistry);
    return () => {
      window.removeEventListener(TALIA_UI_THEME_REGISTRY_UPDATED_EVENT, refreshRegistry);
    };
  }, []);

  useEffect(() => {
    const normalizeProfilesFromPayload = (raw) => {
      if (!Array.isArray(raw) || raw.length === 0) return [];
      return raw
        .filter((entry) => entry?.id)
        .map((entry) => ({
          id: entry.id,
          name: String(entry.name || '').trim() || `Profile ${String(entry.id).slice(-6)}`,
          settings: entry.settings && typeof entry.settings === 'object' ? entry.settings : {},
          updatedAt: entry.updatedAt || new Date().toISOString(),
        }));
    };

    const refreshAppearanceProfiles = async () => {
      appearanceProfilesServerEpochRef.current += 1;
      if (saveProfilesTimerRef.current) {
        clearTimeout(saveProfilesTimerRef.current);
        saveProfilesTimerRef.current = null;
      }
      try {
        const userId = appearanceUserId;
        const appearanceVariables =
          userId != null && String(userId).trim() !== '' ? { userId: String(userId) } : {};
        const appearanceData = await trackedFetchGraphql({
          query: APPEARANCE_SETTINGS_QUERY,
          variables: appearanceVariables,
          component: 'ThemeContext',
          purpose: 'Refresh appearance profiles after admin update',
          tableName: 'config_setting',
        });
        const payload = appearanceData?.appearanceSettings;
        setAppearanceProfiles(normalizeProfilesFromPayload(payload?.profiles || []));
        const aid = payload?.activeProfileId;
        if (typeof aid === 'string' && aid) {
          setActiveAppearanceProfileId(aid);
        } else if (aid === null || aid === '') {
          setActiveAppearanceProfileId('');
        }
      } catch (err) {
        console.warn('[ThemeContext] Appearance profiles refresh failed:', err);
      }
    };

    window.addEventListener(TALIA_APPEARANCE_SETTINGS_UPDATED_EVENT, refreshAppearanceProfiles);
    return () => {
      window.removeEventListener(TALIA_APPEARANCE_SETTINGS_UPDATED_EVENT, refreshAppearanceProfiles);
    };
  }, [appearanceUserId]);

  useEffect(() => {
    if (!appearanceDbLoaded) return undefined;
    if (!Object.prototype.hasOwnProperty.call(mergedTaliaUiThemes, bgColor)) {
      setBgColorState('midnight');
    }
    return undefined;
  }, [appearanceDbLoaded, mergedTaliaUiThemes, bgColor]);

  useEffect(() => {
    if (!appearanceDbLoaded || !appearanceHydratedRef.current) return undefined;
    if (skipNextSettingsPersistRef.current) {
      skipNextSettingsPersistRef.current = false;
      return undefined;
    }
    if (saveSettingsTimerRef.current) {
      clearTimeout(saveSettingsTimerRef.current);
    }
    // Only persist an active profile id that still exists in the loaded list.
    const safeActiveProfileId =
      activeAppearanceProfileId
      && appearanceProfiles.some((p) => p.id === activeAppearanceProfileId)
        ? activeAppearanceProfileId
        : null;
    saveSettingsTimerRef.current = setTimeout(async () => {
      try {
        await trackedFetchGraphql({
          query: SAVE_APPEARANCE_SETTINGS_MUTATION,
          variables: {
            settings: buildCurrentAppearanceSettings(),
            activeProfileId: safeActiveProfileId,
            userId: appearanceUserId ?? null,
          },
          component: 'ThemeContext',
          purpose: appearanceUserId
            ? `Persist appearance settings for Talia user ${appearanceUserId}`
            : 'Persist global appearance settings (no Talia user id)',
          tableName: 'config_setting'
        });
      } catch (error) {
        console.warn('[ThemeContext] Failed to save appearance settings:', error);
      }
    }, 450);
    return () => {
      if (saveSettingsTimerRef.current) {
        clearTimeout(saveSettingsTimerRef.current);
      }
    };
  }, [appearanceDbLoaded, appearanceUserId, appearanceProfiles, fontFamily, fontSize, textIntensity, groupColorIntensity, rowColorIntensity, oddRowIntensity, evenRowIntensity, cardColorIntensity, componentPadding, bgColor, customBackgroundHex, headerLogoUrl, headerLogoVisible, groupColorHex, rowHoverColorHex, oddRowColorHex, evenRowColorHex, tableHeaderColorHex, cardColorHex, tableHeaderIntensity, panelHeaderColorHex, panelHeaderIntensity, tabContrastIntensity, tabColorHex, tabFontScalePercent, tabInactiveIntensity, panelTitlesVisible, actionsVisible, controlsVisible, menuDisappearMs, hoverPreviewDelayMs, hoverPreviewOpacity, sidebarAutoCloseEnabled, sidebarAutoCloseMs, sidebarDisplayMode, calloutsVisible, chartLegendsVisible, dtdDepartureLeft, gameSoundEnabled, defaultDisplayCurrency, tableLayoutMode, activeAppearanceProfileId]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const nextMode = normalizeTableLayoutMode(tableLayoutMode, 'best');
    window.__taliaTableLayoutMode = nextMode;
    try {
      window.localStorage?.setItem?.('taliaTableLayoutMode', nextMode);
    } catch {
      // ignore storage failures
    }
    publishDashboardGlobalConfig({ tableLayoutMode: nextMode });
  }, [tableLayoutMode]);

  useEffect(() => {
    if (!appearanceDbLoaded || !appearanceHydratedRef.current) return undefined;
    if (skipNextProfilesPersistRef.current) {
      skipNextProfilesPersistRef.current = false;
      return undefined;
    }
    if (saveProfilesTimerRef.current) {
      clearTimeout(saveProfilesTimerRef.current);
    }
    const epochAtArm = appearanceProfilesServerEpochRef.current;
    const snapshot = appearanceProfiles;
    saveProfilesTimerRef.current = setTimeout(async () => {
      try {
        if (appearanceProfilesServerEpochRef.current !== epochAtArm) return;
        // Refuse to persist an empty list unless we hydrated empty (user truly has none).
        // Accidental [] after reset/load must never wipe named profiles in config_setting.
        if (!Array.isArray(snapshot)) return;
        await trackedFetchGraphql({
          query: SAVE_APPEARANCE_PROFILES_MUTATION,
          variables: {
            profiles: snapshot,
            userId: appearanceUserId ?? null,
          },
          component: 'ThemeContext',
          purpose: appearanceUserId
            ? `Persist appearance profiles for Talia user ${appearanceUserId}`
            : 'Persist global appearance profiles (no Talia user id)',
          tableName: 'config_setting'
        });
      } catch (error) {
        console.warn('[ThemeContext] Failed to save appearance profiles:', error);
      }
    }, 450);
    return () => {
      if (saveProfilesTimerRef.current) {
        clearTimeout(saveProfilesTimerRef.current);
      }
    };
  }, [appearanceDbLoaded, appearanceUserId, appearanceProfiles]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('talia-panel-titles-hidden', panelTitlesVisible === false);
    window.__taliaPanelTitlesVisible = panelTitlesVisible !== false;
    publishDashboardGlobalConfig({ titlesVisible: panelTitlesVisible !== false }, { dispatchLegacy: false });
  }, [panelTitlesVisible]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('talia-actions-hidden', actionsVisible === false);
    window.__taliaActionsVisible = actionsVisible !== false;
    publishDashboardGlobalConfig({ actionsVisible: actionsVisible !== false }, { dispatchLegacy: false });
  }, [actionsVisible]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('talia-controls-hidden', controlsVisible !== true);
    window.__taliaControlsVisible = controlsVisible === true;
    publishDashboardGlobalConfig({ controlsVisible: controlsVisible === true }, { dispatchLegacy: false });
  }, [controlsVisible]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('talia-callouts-hidden', calloutsVisible === false);
    window.__taliaCalloutsVisible = calloutsVisible !== false;
    publishDashboardGlobalConfig({ calloutsVisible: calloutsVisible === true }, { dispatchLegacy: false });
  }, [calloutsVisible]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('talia-chart-legends-hidden', chartLegendsVisible === false);
    window.__taliaChartLegendsVisible = chartLegendsVisible !== false;
    publishDashboardGlobalConfig({ chartLegendsVisible: chartLegendsVisible !== false }, { dispatchLegacy: false });
  }, [chartLegendsVisible]);

  useEffect(() => {
    const left = dtdDepartureLeft !== false;
    window.__taliaDtdDepartureLeft = left;
    publishDashboardGlobalConfig({ dtdDepartureLeft: left }, { dispatchLegacy: false });
  }, [dtdDepartureLeft]);

  // Update CSS variables when font/appearance settings change
  useEffect(() => {
    const root = document.documentElement;
    
    // Base font settings
    root.style.setProperty('--theme-font-size', `${fontSize}px`);
    root.style.setProperty('--theme-font-family', selectedFont.value);
    root.style.setProperty('--theme-font-size-sm', `${Math.max(8, fontSize - 1)}px`);
    root.style.setProperty('--theme-font-size-xs', `${Math.max(7, fontSize - 2)}px`);
    root.style.setProperty('--theme-font-size-lg', `${Math.max(9, fontSize + 1)}px`);
    root.style.setProperty('--theme-font-size-xl', `${Math.max(10, fontSize + 2)}px`);
    
    // Table font settings (scaled proportionally)
    const tableFontSize = Math.max(8, fontSize);
    root.style.setProperty('--theme-table-font-size', `${tableFontSize}px`);
    root.style.setProperty('--theme-table-font-family', selectedFont.value);
    root.style.setProperty('--theme-table-header-font-size', `${tableFontSize}px`);

    // Dock tab font (proportional to Appearance font size)
    const tabScale = Math.max(70, Math.min(140, Number(tabFontScalePercent) || 100)) / 100;
    const tabFontPx = Math.max(8, Math.round(fontSize * tabScale));
    root.style.setProperty('--theme-tab-header-font-size', `${tabFontPx}px`);
    // Row height = action controls + vertical padding so the title stays centered
    // when active-tab chrome appears (no vertical jump).
    const tabActionSize = Math.max(18, tabFontPx + 8);
    const tabRowHeight = tabActionSize + 14;
    root.style.setProperty('--theme-tab-action-size', `${tabActionSize}px`);
    root.style.setProperty('--theme-tab-row-height', `${tabRowHeight}px`);

    // Table sizing - keep rows/headers proportional to font size
    const tableRowHeight = Math.max(18, Math.round(fontSize * 2));
    const tableHeaderHeight = Math.max(20, Math.round(fontSize * 2.2));
    const cellPadY = Math.max(2, Math.round(fontSize * 0.25));
    const cellPadX = Math.max(4, Math.round(fontSize * 0.55));
    const filterHeight = Math.max(18, Math.round(fontSize * 1.6));
    root.style.setProperty('--theme-table-row-height', `${tableRowHeight}px`);
    root.style.setProperty('--theme-table-header-height', `${tableHeaderHeight}px`);
    root.style.setProperty('--theme-table-cell-padding-y', `${cellPadY}px`);
    root.style.setProperty('--theme-table-cell-padding-x', `${cellPadX}px`);
    root.style.setProperty('--theme-table-filter-height', `${filterHeight}px`);

    // Shared interpolation helpers
    const lerp = (lo, hi, t) => (lo + (hi - lo) * t).toFixed(2);
    const lerpInt = (lo, hi, t) => Math.round(lo + (hi - lo) * t);

    // Global component/card padding density
    const tp = componentPadding / 100;
    const paddingScale = 0.6 + (tp * 1.0); // 0.6x .. 1.6x
    const scaledPx = (base, min = 1) => `${Math.max(min, Math.round(base * paddingScale))}px`;
    root.style.setProperty('--theme-padding-xs', scaledPx(3));
    root.style.setProperty('--theme-padding-sm', scaledPx(6));
    root.style.setProperty('--theme-padding-md', scaledPx(10));
    root.style.setProperty('--theme-padding-lg', scaledPx(14));
    root.style.setProperty('--theme-padding-xl', scaledPx(20));
    root.style.setProperty('--theme-component-padding-xs', scaledPx(4));
    root.style.setProperty('--theme-component-padding-sm', scaledPx(6));
    root.style.setProperty('--theme-component-padding-md', scaledPx(10));
    root.style.setProperty('--theme-component-padding-lg', scaledPx(12));
    root.style.setProperty('--theme-component-gap-xs', scaledPx(4));
    root.style.setProperty('--theme-component-gap-sm', scaledPx(6));
    root.style.setProperty('--theme-component-gap-md', scaledPx(10));
    root.style.setProperty('--theme-card-padding', scaledPx(10));
    root.style.setProperty('--theme-component-control-height', scaledPx(28, 20));
    // Status / risk pills (GE, PE, shared .talia-pill) — scale with font + component padding
    root.style.setProperty('--theme-status-pill-font-size', `${Math.max(10, Math.round(fontSize * 0.88))}px`);
    root.style.setProperty('--theme-status-pill-padding-y', scaledPx(3));
    root.style.setProperty('--theme-status-pill-padding-x', scaledPx(8));
    root.style.setProperty('--theme-status-pill-min-height', scaledPx(20, 16));
    // Shared panel-fit sizing tokens used by card/chart/map/table surfaces.
    root.style.setProperty('--theme-card-min-height', scaledPx(160, 110));
    root.style.setProperty('--theme-table-min-height', scaledPx(220, 140));
    root.style.setProperty('--theme-chart-min-height', scaledPx(180, 130));
    root.style.setProperty('--theme-chart-height', scaledPx(280, 180));
    root.style.setProperty('--theme-map-min-height', scaledPx(200, 150));
    root.style.setProperty('--theme-map-height', scaledPx(260, 180));
    root.style.setProperty('--theme-side-panel-width', scaledPx(300, 220));
    root.style.setProperty('--theme-report-card-min-track', scaledPx(240, 160));
    root.style.setProperty('--theme-auto-disappear-ms', `${normalizeMenuDisappearMs(menuDisappearMs, 5000)}ms`);
    root.style.setProperty(
      '--theme-hover-preview-opacity',
      String(normalizeHoverPreviewOpacity(hoverPreviewOpacity, 88) / 100)
    );
    root.style.setProperty(
      '--theme-hover-preview-delay-ms',
      `${normalizeHoverPreviewDelayMs(hoverPreviewDelayMs, 10)}ms`
    );

    const uiTheme = mergedTaliaUiThemes[bgColor] || mergedTaliaUiThemes.midnight;
    const customBgRgb = (() => {
      const h = typeof customBackgroundHex === 'string' ? customBackgroundHex.trim() : '';
      return h ? hexToRgb(h) : null;
    })();

    // Palette owns panel surfaces + text/accents. Shell background is separate
    // (gaps behind Dockview only) and must not rewrite --theme-bg-solid.
    const warmMed = uiTheme.palette === 'warmMediterranean';
    const lightPalette = uiTheme.palette === 'light';
    const bg = uiTheme.bg || { solid: [26, 29, 51], g1: [17, 19, 37], g2: [32, 36, 59] };
    const s = bg.solid;
    const g1 = bg.g1;
    const g2 = bg.g2;
    const shellRgb = customBgRgb || s;
    const shellG1 = customBgRgb ? mixRgb(customBgRgb, [0, 0, 0], 0.18) : g1;
    const shellG2 = customBgRgb ? mixRgb(customBgRgb, [255, 255, 255], 0.14) : g2;

    // Global text intensity — dark text on light themes, light text on dark
    const tt = textIntensity / 100;
    if (lightPalette) {
      const dr = lerpInt(42, 24, tt);
      const dg = lerpInt(48, 28, tt);
      const db = lerpInt(58, 32, tt);
      const fgA = lerp(0.88, 0.98, tt);
      root.style.setProperty('--theme-fg', `rgba(${dr}, ${dg}, ${db}, ${fgA})`);
      root.style.setProperty('--theme-text-secondary', `rgba(${dr}, ${dg}, ${db}, ${lerp(0.62, 0.82, tt)})`);
      root.style.setProperty('--theme-text-muted', `rgba(${dr}, ${dg}, ${db}, ${lerp(0.45, 0.68, tt)})`);
    } else {
      const fgR = lerpInt(150, 236, tt);
      const fgG = lerpInt(160, 244, tt);
      const fgB = lerpInt(178, 252, tt);
      const fgA = lerp(0.72, 0.98, tt);
      root.style.setProperty('--theme-fg', `rgba(${fgR}, ${fgG}, ${fgB}, ${fgA})`);
      root.style.setProperty('--theme-text-secondary', `rgba(${fgR}, ${fgG}, ${fgB}, ${lerp(0.58, 0.90, tt)})`);
      root.style.setProperty('--theme-text-muted', `rgba(${fgR}, ${fgG}, ${fgB}, ${lerp(0.42, 0.76, tt)})`);
    }

    // Panel / content surface (Style palette) — never replaced by Shell background picker.
    root.style.setProperty('--theme-bg-solid', `rgb(${s.join(',')})`);
    // Canvas behind/between panels only.
    root.style.setProperty('--theme-shell-bg', `rgb(${shellRgb.join(',')})`);
    root.style.setProperty(
      '--theme-bg',
      `linear-gradient(135deg, rgb(${shellG1.join(',')}) 0%, rgb(${shellRgb.join(',')}) 50%, rgb(${shellG2.join(',')}) 100%)`
    );

    root.dataset.taliaBgColor = customBgRgb ? 'custom' : bgColor;
    root.dataset.taliaUiTheme = customBgRgb ? 'custom' : bgColor;

    root.classList.toggle('talia-theme-palette-warmMediterranean', warmMed);
    root.classList.toggle('talia-theme-palette-light', lightPalette);

    if (warmMed) {
      root.style.setProperty('--theme-accent', '#0d9488');
      root.style.setProperty('--theme-accent-hover', '#0f766e');
      root.style.setProperty('--theme-accent-light', 'rgba(13, 148, 136, 0.18)');
      root.style.setProperty('--theme-hover', 'rgba(13, 148, 136, 0.24)');
      root.style.setProperty('--theme-selected', 'rgba(13, 148, 136, 0.14)');
      root.style.setProperty('--theme-selected-hover', 'rgba(13, 148, 136, 0.22)');
      root.style.setProperty('--theme-focus', 'rgba(45, 212, 191, 0.35)');
      root.style.setProperty('--theme-border', 'rgba(232, 213, 184, 0.14)');
      root.style.setProperty('--theme-border-light', 'rgba(232, 213, 184, 0.07)');
      root.style.setProperty('--theme-glass', 'rgba(255, 250, 240, 0.06)');
      root.style.setProperty('--theme-glass-border', 'rgba(232, 213, 184, 0.12)');
      root.style.setProperty('--theme-sidebar-border', 'rgba(232, 213, 184, 0.1)');
      root.style.setProperty('--theme-tabulator-sort-active', '#5eead4');
    } else if (lightPalette) {
      root.style.setProperty('--theme-accent', '#2563eb');
      root.style.setProperty('--theme-accent-hover', '#1d4ed8');
      root.style.setProperty('--theme-accent-light', 'rgba(37, 99, 235, 0.12)');
      root.style.setProperty('--theme-hover', 'rgba(37, 99, 235, 0.08)');
      root.style.setProperty('--theme-selected', 'rgba(37, 99, 235, 0.1)');
      root.style.setProperty('--theme-selected-hover', 'rgba(37, 99, 235, 0.16)');
      root.style.setProperty('--theme-focus', 'rgba(37, 99, 235, 0.35)');
      root.style.setProperty('--theme-border', 'rgba(15, 23, 42, 0.12)');
      root.style.setProperty('--theme-border-light', 'rgba(15, 23, 42, 0.06)');
      root.style.setProperty('--theme-glass', 'rgba(255, 255, 255, 0.72)');
      root.style.setProperty('--theme-glass-border', 'rgba(15, 23, 42, 0.1)');
      root.style.setProperty('--theme-sidebar-border', 'rgba(15, 23, 42, 0.08)');
      root.style.setProperty('--theme-tabulator-sort-active', '#2563eb');
    } else {
      root.style.setProperty('--theme-accent', '#5b9bd5');
      root.style.setProperty('--theme-accent-hover', '#4a8bc2');
      root.style.setProperty('--theme-accent-light', 'rgba(91, 155, 213, 0.15)');
      root.style.setProperty('--theme-hover', 'rgba(91, 155, 213, 0.25)');
      root.style.setProperty('--theme-selected', 'rgba(91, 155, 213, 0.15)');
      root.style.setProperty('--theme-selected-hover', 'rgba(91, 155, 213, 0.25)');
      root.style.setProperty('--theme-focus', 'rgba(91, 155, 213, 0.4)');
      root.style.setProperty('--theme-border', 'rgba(255, 255, 255, 0.15)');
      root.style.setProperty('--theme-border-light', 'rgba(255, 255, 255, 0.08)');
      root.style.setProperty('--theme-glass', 'rgba(255, 255, 255, 0.08)');
      root.style.setProperty('--theme-glass-border', 'rgba(255, 255, 255, 0.15)');
      root.style.setProperty('--theme-sidebar-border', 'rgba(255, 255, 255, 0.12)');
      root.style.setProperty('--theme-tabulator-sort-active', '#7db3ea');
    }

    // Group row color can be any color selected via color input
    const fallbackAccent = [56, 92, 148];
    const accent = hexToRgb(groupColorHex) || fallbackAccent;
    const accentL1 = mixRgb(accent, [255, 255, 255], 0.28);
    const borderL0 = mixRgb(accent, [255, 255, 255], 0.52);
    const borderL1 = mixRgb(accent, [255, 255, 255], 0.66);

    // Group row colors - linear interpolation between min and max alpha
    const tg = groupColorIntensity / 100;

    root.style.setProperty('--theme-group-level-0-bg', `rgba(${accent.join(',')}, ${lerp(0.04, 0.82, tg)})`);
    root.style.setProperty('--theme-group-level-0-border', `rgba(${borderL0.join(',')}, ${lerp(0.02, 0.45, tg)})`);
    root.style.setProperty('--theme-group-level-1-bg', `rgba(${accentL1.join(',')}, ${lerp(0.03, 0.68, tg)})`);
    root.style.setProperty('--theme-group-level-1-border', `rgba(${borderL1.join(',')}, ${lerp(0.02, 0.38, tg)})`);

    // Text: inversely proportional -- brighter when background is darker
    const textR0 = lerpInt(180, 255, tg);
    const textG0 = lerpInt(190, 255, tg);
    const textB0 = lerpInt(205, 255, tg);
    const textA0 = lerp(0.55, 1.00, tg);
    root.style.setProperty('--theme-group-level-0-text', `rgba(${textR0}, ${textG0}, ${textB0}, ${textA0})`);

    const textR1 = lerpInt(185, 255, tg);
    const textG1 = lerpInt(192, 255, tg);
    const textB1 = lerpInt(208, 255, tg);
    const textA1 = lerp(0.55, 1.00, tg);
    root.style.setProperty('--theme-group-level-1-text', `rgba(${textR1}, ${textG1}, ${textB1}, ${textA1})`);

    // Row striping/hover and card/elevated surface intensity
    const tr = rowColorIntensity / 100;
    const to = oddRowIntensity / 100;
    const tc = cardColorIntensity / 100;
    const te = evenRowIntensity / 100;
    const rowHoverRgb = hexToRgb(rowHoverColorHex) || [120, 135, 160];
    const oddRowRgb = hexToRgb(oddRowColorHex) || [200, 205, 215];
    const evenRowRgb = hexToRgb(evenRowColorHex) || [255, 255, 255];
    const headerRgb = hexToRgb(tableHeaderColorHex) || [63, 87, 132];
    const cardRgb = hexToRgb(cardColorHex) || [37, 42, 55];
    const th = tableHeaderIntensity / 100;
    const headerLuma = ((headerRgb[0] * 0.2126) + (headerRgb[1] * 0.7152) + (headerRgb[2] * 0.0722)) / 255;
    const headerIsLight = headerLuma > 0.56;
    const headerTextLo = headerIsLight ? 18 : 176;
    const headerTextHi = headerIsLight ? 72 : 252;
    const headerTextR = lerpInt(headerTextLo, headerTextHi, tt);
    const headerTextG = lerpInt(headerIsLight ? 22 : 184, headerIsLight ? 78 : 255, tt);
    const headerTextB = lerpInt(headerIsLight ? 28 : 200, headerIsLight ? 84 : 255, tt);
    const headerTextAlpha = headerIsLight ? lerp(0.84, 0.98, tt) : lerp(0.72, 0.98, tt);
    root.style.setProperty('--theme-table-row-even', `rgba(${evenRowRgb.join(',')}, ${lerp(0.00, 0.16, te)})`);
    root.style.setProperty('--theme-table-row-odd', `rgba(${oddRowRgb.join(',')}, ${lerp(0.00, 0.22, to)})`);
    root.style.setProperty('--theme-table-row-hover', `rgba(${rowHoverRgb.join(',')}, ${lerp(0.04, 0.35, tr)})`);
    if (warmMed) {
      root.style.setProperty('--theme-table-row-hover', 'rgba(13, 148, 136, 0.16)');
      root.style.setProperty('--theme-table-row-selected', 'rgba(13, 148, 136, 0.28)');
      root.style.setProperty('--theme-table-row-selected-hover', 'rgba(13, 148, 136, 0.38)');
      root.style.setProperty('--theme-table-row-selected-accent', 'rgba(13, 148, 136, 0.95)');
    } else if (lightPalette) {
      root.style.setProperty('--theme-table-row-hover', 'rgba(37, 99, 235, 0.07)');
      root.style.setProperty('--theme-table-row-selected', 'rgba(37, 99, 235, 0.12)');
      root.style.setProperty('--theme-table-row-selected-hover', 'rgba(37, 99, 235, 0.18)');
      root.style.setProperty('--theme-table-row-selected-accent', 'rgba(37, 99, 235, 0.95)');
    } else {
      // Clear palette-specific overrides so theme.css defaults apply (no leak).
      root.style.removeProperty('--theme-table-row-selected');
      root.style.removeProperty('--theme-table-row-selected-hover');
      root.style.removeProperty('--theme-table-row-selected-accent');
    }
    root.style.setProperty('--theme-tabulator-header-bg', `rgba(${headerRgb.join(',')}, ${lerp(0.20, 0.74, th)})`);
    root.style.setProperty('--theme-tabulator-header-border', `rgba(${headerRgb.join(',')}, ${lerp(0.30, 0.88, th)})`);
    root.style.setProperty('--theme-tabulator-header-text', `rgba(${headerTextR}, ${headerTextG}, ${headerTextB}, ${headerTextAlpha})`);
    root.style.setProperty('--theme-card-bg', `rgba(${cardRgb.join(',')}, ${lerp(0.40, 1.00, tc)})`);

    // Panel headers: report title bar + dock tab strip chrome
    const tPanelHeader = panelHeaderIntensity / 100;
    const panelHeaderRgb = hexToRgb(panelHeaderColorHex) || [26, 29, 51];
    const panelHeaderLuma = (
      (panelHeaderRgb[0] * 0.2126) + (panelHeaderRgb[1] * 0.7152) + (panelHeaderRgb[2] * 0.0722)
    ) / 255;
    const panelHeaderIsLight = panelHeaderLuma > 0.56;
    root.style.setProperty(
      '--theme-header-bg',
      `rgba(${panelHeaderRgb.join(',')}, ${lerp(0.35, 1.00, tPanelHeader)})`
    );
    root.style.setProperty(
      '--theme-header-border',
      `rgba(${panelHeaderRgb.join(',')}, ${lerp(0.20, 0.55, tPanelHeader)})`
    );
    if (panelHeaderIsLight) {
      root.style.setProperty(
        '--theme-header-text',
        `rgba(${lerpInt(28, 18, tt)}, ${lerpInt(34, 22, tt)}, ${lerpInt(48, 30, tt)}, ${lerp(0.86, 0.98, tt)})`
      );
    } else {
      root.style.setProperty(
        '--theme-header-text',
        `rgba(${lerpInt(180, 248, tt)}, ${lerpInt(188, 250, tt)}, ${lerpInt(200, 252, tt)}, ${lerp(0.78, 0.98, tt)})`
      );
    }
    // Dock tab strip follows panel header chrome so Style can tune both together.
    root.style.setProperty(
      '--theme-tab-strip-bg',
      `rgba(${panelHeaderRgb.join(',')}, ${lerp(0.45, 1.00, tPanelHeader)})`
    );

    // Dock tab pills (Appearance → Tab color / contrast / inactive dim)
    // Note: local `lerp` already returns a string via toFixed(2).
    const tTab = tabContrastIntensity / 100;
    const tInactive = tabInactiveIntensity / 100;
    const tabRgb = hexToRgb(tabColorHex) || [176, 141, 87];
    // Inactive = dim wash of the same tab color (not a neutral grey).
    root.style.setProperty(
      '--theme-tab-inactive-bg',
      `rgba(${tabRgb.join(',')}, ${lerp(0.08, 0.32, tInactive)})`
    );
    root.style.setProperty(
      '--theme-tab-hover-bg',
      `rgba(${tabRgb.join(',')}, ${lerp(0.16, 0.40, Math.max(tInactive, tTab * 0.6))})`
    );
    root.style.setProperty(
      '--theme-tab-active-bg',
      `rgba(${tabRgb.join(',')}, ${lerp(0.28, 0.58, tTab)})`
    );
    root.style.setProperty(
      '--theme-tab-border',
      `rgba(${tabRgb.join(',')}, ${lerp(0.18, 0.48, Math.max(tInactive, tTab * 0.5))})`
    );
    root.style.setProperty(
      '--theme-tab-inactive-fg',
      `rgba(${tabRgb.join(',')}, ${lerp(0.45, 0.78, tInactive)})`
    );
    root.style.setProperty(
      '--theme-tab-active-accent',
      `rgba(${tabRgb.join(',')}, ${lerp(0.70, 1, tTab)})`
    );

    // Elevated surfaces blend background base with card accent tint
    if (lightPalette) {
      const elR = lerpInt(g2[0], 255, 0.25);
      const elG = lerpInt(g2[1], 255, 0.25);
      const elB = lerpInt(g2[2], 255, 0.28);
      root.style.setProperty('--theme-bg-elevated', `rgb(${elR}, ${elG}, ${elB})`);
      root.style.setProperty('--theme-panel-bg', `rgb(${lerpInt(s[0], 252, 0.55)}, ${lerpInt(s[1], 252, 0.55)}, ${lerpInt(s[2], 254, 0.55)})`);
    } else {
      const elR = lerpInt(g2[0], cardRgb[0], tc);
      const elG = lerpInt(g2[1], cardRgb[1], tc);
      const elB = lerpInt(g2[2], cardRgb[2], tc);
      root.style.setProperty('--theme-bg-elevated', `rgb(${elR}, ${elG}, ${elB})`);
      root.style.setProperty('--theme-panel-bg', `rgb(${lerpInt(s[0], 42, 0.3)}, ${lerpInt(s[1], 46, 0.3)}, ${lerpInt(s[2], 68, 0.3)})`);
    }

    // Re-sync Chart.js globals with current CSS variables
    initChartDefaults();

  }, [fontSize, selectedFont, textIntensity, groupColorIntensity, rowColorIntensity, oddRowIntensity, cardColorIntensity, evenRowIntensity, componentPadding, accentColor, rowAccentColor, cardAccentColor, groupColorHex, rowHoverColorHex, oddRowColorHex, evenRowColorHex, tableHeaderColorHex, cardColorHex, tableHeaderIntensity, panelHeaderColorHex, panelHeaderIntensity, tabContrastIntensity, tabColorHex, tabFontScalePercent, tabInactiveIntensity, bgColor, customBackgroundHex, menuDisappearMs, hoverPreviewDelayMs, hoverPreviewOpacity, mergedTaliaUiThemes]);

  const applyAppearanceStyleSelectKey = (rawNext) => {
    const key =
      typeof rawNext === 'string'
        ? rawNext
        : String(rawNext?.target?.value ?? rawNext ?? '').trim();
    if (!key || !appearanceStyleSelectOptions.some((o) => o.key === key)) return;
    const profile = appearanceProfiles.find((p) => p.id === key);
    if (profile) {
      applyAppearanceProfile(profile.id);
      return;
    }
    if (
      Object.prototype.hasOwnProperty.call(mergedTaliaUiThemes, key)
      || taliaUiThemeKeysOrdered.includes(key)
    ) {
      // Palette Style pick = full defaults ⊕ palette surfaces (no leftover knobs).
      const meta = mergedTaliaUiThemes[key];
      const next = buildPaletteStyleAppearance(key, meta);
      const themeLogo = resolveThemeDefaultHeaderLogoForTheme(key);
      next.headerLogoUrl = themeLogo || '';
      next.headerLogoVisible = true;
      // Keep chart-direction preference across palette swaps (not a palette surface).
      next.dtdDepartureLeft = dtdDepartureLeft !== false;
      applyAppearanceSettingsReplace(next);
      setActiveAppearanceProfileId('');
    }
  };

  // Context value - provide theme and font settings
  const value = {
    // Theme object (for components that need JS access to colors)
    theme,
    
    // Legacy aliases for backward compatibility
    currentTheme: bgColor,
    setCurrentTheme: setBgColor,
    availableThemes: taliaUiThemeKeysOrdered.map((key) => ({
      key,
      name: mergedTaliaUiThemes[key]?.label || key,
    })),
    taliaUiThemeKeys: taliaUiThemeKeysOrdered,
    mergedTaliaUiThemes,
    resolveThemeDefaultHeaderLogoForTheme,
    themeColors: theme.colors,
    
    // Font settings (user-adjustable)
    fontSize,
    setFontSize,
    fontFamily,
    setFontFamily,
    textIntensity,
    setTextIntensity,
    selectedFont,
    fontFamilies: FONT_FAMILIES,

    // Group color settings
    groupColorIntensity,
    setGroupColorIntensity,

    // Row/card color settings
    rowColorIntensity,
    setRowColorIntensity,
    oddRowIntensity,
    setOddRowIntensity,
    cardColorIntensity,
    setCardColorIntensity,
    evenRowIntensity,
    setEvenRowIntensity,
    componentPadding,
    setComponentPadding,

    // Accent color presets
    accentColor,
    setAccentColor,
    rowAccentColor,
    setRowAccentColor,
    cardAccentColor,
    setCardAccentColor,
    groupColorHex,
    setGroupColorHex,
    rowHoverColorHex,
    setRowHoverColorHex,
    oddRowColorHex,
    setOddRowColorHex,
    evenRowColorHex,
    setEvenRowColorHex,
    tableHeaderColorHex,
    setTableHeaderColorHex,
    cardColorHex,
    setCardColorHex,
    tableHeaderIntensity,
    setTableHeaderIntensity,
    panelHeaderColorHex,
    setPanelHeaderColorHex,
    panelHeaderIntensity,
    setPanelHeaderIntensity,
    tabContrastIntensity,
    setTabContrastIntensity,
    tabColorHex,
    setTabColorHex,
    tabFontScalePercent,
    setTabFontScalePercent,
    tabInactiveIntensity,
    setTabInactiveIntensity,
    panelTitlesVisible,
    setPanelTitlesVisible,
    actionsVisible,
    setActionsVisible,
    controlsVisible,
    setControlsVisible,
    menuDisappearMs,
    setMenuDisappearMs,
    hoverPreviewDelayMs,
    setHoverPreviewDelayMs,
    hoverPreviewOpacity,
    setHoverPreviewOpacity,
    sidebarAutoCloseEnabled,
    setSidebarAutoCloseEnabled,
    sidebarAutoCloseMs,
    setSidebarAutoCloseMs,
    sidebarDisplayMode,
    setSidebarDisplayMode,
    calloutsVisible,
    setCalloutsVisible,
    chartLegendsVisible,
    setChartLegendsVisible,
    dtdDepartureLeft,
    setDtdDepartureLeft,
    gameSoundEnabled,
    setGameSoundEnabled,
    defaultDisplayCurrency,
    setDefaultDisplayCurrency,
    tableLayoutMode,
    setTableLayoutMode,

    // Appearance profiles
    appearanceDbLoaded,
    appearanceProfiles,
    activeAppearanceProfileId,
    setActiveAppearanceProfileId,
    saveAppearanceProfile,
    applyAppearanceProfile,
    appearanceStyleSelectOptions,
    appearanceStyleSelectValue,
    applyAppearanceStyleSelectKey,

    // UI theme (persisted as bgColor) + optional header logo (any theme)
    bgColor,
    setBgColor,
    customBackgroundHex,
    setCustomBackgroundHex,
    headerLogoUrl,
    setHeaderLogoUrl,
    headerLogoVisible,
    setHeaderLogoVisible,

    // Legacy - kept for compatibility
    spacingMode: 'compact',
    setSpacingMode: () => {},
    scaledFontSize: fontSize,
  };

  return (
    <ThemeContext.Provider value={value}>
      {children}
    </ThemeContext.Provider>
  );
};

export default ThemeProvider;
