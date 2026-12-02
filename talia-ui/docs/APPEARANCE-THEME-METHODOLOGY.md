# Appearance themes — methodology (no cross-theme leak)

**Themes are appearance only.** They control how the shell looks (palette, typography, spacing, chrome). They must **not** change business filters, sailing windows, ships, or any other operational data. Global criteria for those business values live on a **separate** channel.

This document is the contract for Style / palette / profile behaviour in code. Broader product boundaries (user, focus, criteria) remain in [APPEARANCE-VS-DASHBOARD-STATE.md](./APPEARANCE-VS-DASHBOARD-STATE.md).

---

## Separation of concerns

| Concern | What it is | Where it lives | Must not |
|--------|------------|----------------|----------|
| **Appearance / theme** | How the UI looks | `ThemeContext`, `appearanceSettings`, palette registry (`taliaUiThemes`) | Touch ship/date/range filters, focus layout, or role criteria |
| **Named appearance profile** | Saved full snapshot of appearance knobs (incl. palette id) | `appearanceSettings.profiles[]` | Act as a business filter pack |
| **Palette theme** | Registry colour / gradient / optional default logo (`bgColor` key) | `themes/taliaUiThemes.js` + DB `taliaUiThemeRegistry` | Leave another palette’s surface knobs behind when Style switches |
| **Global criteria** | Business scope (ships, dates, range, …) | StatusBar + `roleCriteria` / user deltas → `talia:dashboard.globalConfig` / `__taliaGlobalCriteria` | Be stored inside appearance profiles or ThemeContext |

```mermaid
flowchart TB
  subgraph appearance [Appearance_only]
    palette[Palette_theme]
    profile[Named_profile]
    knobs[Working_appearance_knobs]
    css[CSS_vars_on_documentElement]
    palette --> knobs
    profile --> knobs
    knobs --> css
  end
  subgraph business [Business_scope]
    roleCrit[Role_criteria_baseline]
    userDelta[User_criteria_deltas]
    bus[globalConfig_bus]
    roleCrit --> bus
    userDelta --> bus
  end
  appearance -.->|no_shared_state| business
```

---

## Style menu semantics (no leak)

The header/sidebar **Style** control lists **role-allowed palette** themes. For **ADMIN / SUPER_USER**, **named profiles** appear first (authoring), then those palettes. Each pick must **replace** the working appearance — never partially merge leftovers from the previous pick.

1. **Select a named profile** (admin+) → apply `defaults ⊕ profile.settings` (full replace), set `activeProfileId`.
2. **Select a palette theme** → apply `defaults ⊕ palette surface defaults` with that `bgColor`, clear `activeProfileId` and `customBackgroundHex`, apply/clear theme-default header logo. Do **not** keep the previous profile’s fonts, card colours, or intensities.
3. **Persist** the current working blob to `appearanceSettings.settings` (and profiles separately). A hybrid from a half-applied Style pick must not become the long-lived user appearance.

Sparse profile/DB blobs are always applied as **`{ ...getDefaultAppearanceSettings(), ...settings }`** so omitted keys reset instead of leaking.

On load: if `activeProfileId` resolves, re-apply that profile over defaults so the Style value and live knobs match.

End-user Style options are filtered by the signed-in role’s **allowed theme set** (`role_appearance_themes:{ROLE}`). Empty / missing config means **all built-in** palette keys (`TALIA_UI_THEME_KEYS`).

---

## Promote → registry → ship → role set

| Step | What | Storage |
|------|------|---------|
| **Named profile** | Authoring snapshot of all appearance knobs | `appearanceSettings.profiles` |
| **Promote to palette** | Derive a registry key from the profile name; write `label` / surfaces / optional logo into the instance registry | DB `taliaUiThemeRegistry` via `promoteProfileToPalette` + Themes admin |
| **Ship as built-in** | Upsert that palette into product code so it ships with Talia base | `TALIA_UI_THEMES` in `taliaUiThemes.js` (admin downloads a pack; `scripts/ship-builtin-theme.mjs` merges it) |
| **Role theme set** | Which palette keys the Style menu may show for a role | `config_setting` key `role_appearance_themes:{ROLE}` → `{ allowedThemeKeys }`; edited in **Role Criteria** |

```mermaid
flowchart LR
  profile[Named_profile]
  promote[Promote_to_palette]
  registry[DB_registry]
  ship[Ship_into_TALIA_UI_THEMES]
  roleSet[role_appearance_themes_ROLE]
  styleMenu[Style_menu_filtered]
  profile --> promote --> registry
  registry --> ship
  registry --> roleSet
  ship --> roleSet
  roleSet --> styleMenu
```

Promoted registry palettes appear in Role Criteria’s multi-select alongside built-ins. Assign them to a role before non-admin users see them in Style.

---

## What appearance owns vs criteria

**Appearance may change:** palette surfaces (`--theme-bg-solid` / elevated / card), **shell background** (`--theme-shell-bg` — gaps behind Dockview only, never panel interiors), fonts (incl. Work Sans), intensities, surface hex colours, panel header / tab-strip chrome, padding, titles/actions/callouts/legends visibility, tab pills, header logo, table layout mode (presentation), default display currency formatting.

**Appearance must never change:** selected ships, date From/To, range key, sailing scope, group focus, or any field that filters report data. Those are **global criteria** (role baseline → user deltas → bus).

Do not park Views/Operations toggles or role criteria inside ThemeContext. Do not put appearance hex/intensity knobs on the criteria bus. Role **theme allow-lists** are appearance ACL on palette keys only — not business criteria.

---

## Implementation anchors

- Defaults + palette surface packs: `src/themes/appearanceDefaults.js`
- Apply / Style select / CSS tokens: `src/contexts/ThemeContext.jsx`
- Palette registry: `src/themes/taliaUiThemes.js`
- Promote helper: `src/lib/taliaThemePromote.js`
- Ship script: `scripts/ship-builtin-theme.mjs`
- Role theme sets: GraphQL `roleAppearanceThemes` / `saveRoleAppearanceThemes`; UI Role Criteria; load in ThemeContext via `roleCriteriaService`
- Criteria (business): StatusBar + `roleCriteriaService` / `dashboardUiState` (`talia:dashboard.globalConfig`)
