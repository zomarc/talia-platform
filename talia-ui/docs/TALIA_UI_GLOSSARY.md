# Talia UI glossary (appearance, focus, identity)

Short names for product surfaces. GraphQL and database field names may differ; this doc is for **people and UI copy**.

## Appearance

- **Named appearance profile** — A saved bundle of UI appearance settings (fonts, spacing, colours where stored in profile settings). Authored in Admin → Themes / sidebar Save As. Shown in the Style menu only for ADMIN / SUPER_USER.
- **Palette / UI theme** — A colour (and optional asset) definition in the Talia UI **theme registry** (built-in keys plus DB overrides). Edited from Admin → Themes.
- **Promote to palette** — Admin action that turns a named profile into a **registry palette** key (instance-wide, assignable to roles). Does not by itself change product source.
- **Ship as built-in** — Admin action that exports a registry palette into base code (`TALIA_UI_THEMES` via the ship script) so it ships with Talia product defaults.
- **Role theme set** — Per-role allow-list of palette keys (`role_appearance_themes:{ROLE}`). Configured in Role Criteria; empty means all built-in keys. Filters the Style menu for that role.
- **Style menu** — The in-app control that lists **role-allowed palettes** (and, for admins, **profiles** first). User-facing label “Style” refers to this picker, not a fourth object type.

Prefer **profile** vs **palette** in new copy instead of mixing “theme”, “style”, and “palette” interchangeably.

## Focus

- **Focus** — A named **workspace**: a **collection of panels** (Dockview layout + component metadata) plus **assignment** (who may open it): `type` (e.g. standard / role-scoped / user-scoped), `assignedRoles`, and optional `assignedUserId` (Talia user id). Persisted as one `focuses` row; Dockview JSON lives under `layout_data`.
- **Component** — A panel definition (type, position, settings, data source) on the common framework. Many components can belong to one focus layout.
- **Canonical focus list** — The app loads focus rows once via `FocusManagementProvider` + `useFocusManagement` / `useTaliaFocusManagement` so the **header**, **sidebar**, and **admin** UIs read the same in-memory catalogue (create/delete/update refresh everyone).

## Identity (per deployed instance)

- **Talia user id** — The primary identifier for a person **after auth** within this Talia deployment (`talia_users` / app `taliaUserId`). **Role checks, admin tools, focus assignment (`assignedUserId`), and export/import** should use this id for instance-local semantics.
- **Focus export packs** (`FocusExport` JSON) may include `assignedUserId` from the source instance. On import, treat it as **opaque** unless you explicitly remap to a user that exists on the **target** instance; the default import path clears it for USER-type focuses when the checkbox is enabled.

Do not rely on a second long-lived identity layer for Talia features after the user is mapped to a Talia user for that instance.
