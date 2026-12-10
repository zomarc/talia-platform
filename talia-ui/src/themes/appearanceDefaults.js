/**
 * Appearance defaults and palette surface packs.
 *
 * Themes are appearance only — switching Style (profile or palette) must
 * replace the working knobs, not leave another theme’s colours/intensities
 * behind. Business filters live on global criteria, not here.
 *
 * @see talia-ui/docs/APPEARANCE-THEME-METHODOLOGY.md
 */

/** Shared working-appearance baseline (dark / default palette surfaces). */
export function getDefaultAppearanceSettings() {
  return {
    fontFamily: 'Inter',
    fontSize: 10,
    textIntensity: 45,
    groupColorIntensity: 60,
    rowColorIntensity: 40,
    oddRowIntensity: 40,
    cardColorIntensity: 40,
    evenRowIntensity: 20,
    componentPadding: 50,
    accentColor: 'blue',
    rowAccentColor: 'slate',
    cardAccentColor: 'slate',
    groupColorHex: '#385c94',
    rowHoverColorHex: '#7890a8',
    oddRowColorHex: '#c8cdd7',
    evenRowColorHex: '#ffffff',
    tableHeaderColorHex: '#3f5784',
    cardColorHex: '#252a37',
    tableHeaderIntensity: 60,
    /** Dock tab-strip + in-panel report title bar */
    panelHeaderColorHex: '#1a1d33',
    panelHeaderIntensity: 72,
    tabContrastIntensity: 55,
    tabColorHex: '#b08d57',
    tabFontScalePercent: 100,
    tabInactiveIntensity: 35,
    panelTitlesVisible: true,
    actionsVisible: true,
    controlsVisible: true,
    menuDisappearMs: 5000,
    hoverPreviewDelayMs: 10,
    hoverPreviewOpacity: 88,
    sidebarAutoCloseEnabled: false,
    sidebarAutoCloseMs: 8000,
    sidebarDisplayMode: 'panel',
    calloutsVisible: false,
    chartLegendsVisible: true,
    /**
     * DTD / lead-time chart direction (all reports).
     * true  → departure (0) on the left
     * false → departure (0) on the right
     */
    dtdDepartureLeft: true,
    gameSoundEnabled: true,
    tableLayoutMode: 'best',
    bgColor: 'midnight',
    headerLogoUrl: '',
    headerLogoVisible: true,
    customBackgroundHex: '',
  };
}

/**
 * Surface hex/intensity overrides for a palette family so light / warm themes
 * do not inherit dark card/row defaults.
 * @param {string} themeKey
 * @param {{ palette?: string }|null} [themeMeta]
 */
export function getPaletteAppearanceDefaults(themeKey, themeMeta = null) {
  const palette =
    themeMeta && typeof themeMeta === 'object' && themeMeta.palette
      ? themeMeta.palette
      : 'default';

  if (palette === 'light') {
    return {
      bgColor: themeKey || 'porcelain',
      customBackgroundHex: '',
      groupColorHex: '#2563eb',
      rowHoverColorHex: '#93c5fd',
      oddRowColorHex: '#e2e8f0',
      evenRowColorHex: '#ffffff',
      tableHeaderColorHex: '#1e3a5f',
      cardColorHex: '#ffffff',
      panelHeaderColorHex: '#e8eef8',
      panelHeaderIntensity: 88,
      tabColorHex: '#2563eb',
      groupColorIntensity: 45,
      rowColorIntensity: 35,
      oddRowIntensity: 35,
      cardColorIntensity: 85,
      evenRowIntensity: 10,
      tableHeaderIntensity: 55,
      tabContrastIntensity: 50,
      tabInactiveIntensity: 30,
      textIntensity: 55,
    };
  }

  if (palette === 'warmMediterranean') {
    return {
      bgColor: themeKey || 'celestyal',
      customBackgroundHex: '',
      groupColorHex: '#0d9488',
      rowHoverColorHex: '#5eead4',
      oddRowColorHex: '#d6d3d1',
      evenRowColorHex: '#fafaf9',
      tableHeaderColorHex: '#44403c',
      cardColorHex: '#292524',
      panelHeaderColorHex: '#34302c',
      panelHeaderIntensity: 75,
      tabColorHex: '#0d9488',
      groupColorIntensity: 55,
      rowColorIntensity: 40,
      oddRowIntensity: 35,
      cardColorIntensity: 55,
      evenRowIntensity: 15,
      tableHeaderIntensity: 55,
      tabContrastIntensity: 55,
      tabInactiveIntensity: 35,
      textIntensity: 50,
    };
  }

  return {
    bgColor: themeKey || 'midnight',
    customBackgroundHex: '',
  };
}

/**
 * Full working appearance for a Style palette pick (defaults ⊕ palette surfaces).
 * @param {string} themeKey
 * @param {{ palette?: string }|null} [themeMeta]
 */
export function buildPaletteStyleAppearance(themeKey, themeMeta = null) {
  return {
    ...getDefaultAppearanceSettings(),
    ...getPaletteAppearanceDefaults(themeKey, themeMeta),
    bgColor: themeKey,
    customBackgroundHex: '',
  };
}

/**
 * Full replace merge: defaults first, then a settings blob (profile or DB).
 * @param {object|null|undefined} settings
 */
export function mergeAppearanceSettings(settings) {
  const base = getDefaultAppearanceSettings();
  if (!settings || typeof settings !== 'object') return { ...base };
  return { ...base, ...settings };
}
