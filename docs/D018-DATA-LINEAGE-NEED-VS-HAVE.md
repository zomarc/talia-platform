# D018 — Data Lineage Need vs Have remapping

| Field | Value |
|-------|--------|
| **Reference** | D018 |
| **Status** | Delivered (first wave + seed Need pack) |
| **Date** | 8 December 2026 |
| **Author** | Talia delivery |
| **Related** | D015 · D016 · D017 · inventory_item source linking |
| **Audience** | Admin · Product / delivery · Celestyal data engineers |
| **Panel** | **Data Lineage** (`data-lineage`) |

---

## 1. Intent

Two audiences, two surfaces:

1. **Need** — technical **data-access recommendation** for Celestyal data engineers building a more robust backend access point: **what** Talia needs, **frequency**, **reason**, **modelling priority**, preferred feed, and point-in-time source when history is required. Component usage is intentionally omitted.
2. **Have / Diff** — **internal remapping** of the multi-source estate Talia consumes today (preferred vs current feeds, aliases, Key panels).

Data Lineage still does **not** auto-edit `tableSources` / `sync.config`. Cutover stays a delivery change after the client confirms sources.

**Scope honesty:** Need is **first-wave + seed modelling domains** (sailing identity, live book/groups, MR path, capacity/availability, booking profile, promotions). It is **not** the full Celestyal estate.

---

## 2. Orientations (Views → Orientation)

| Orientation | Meaning |
|-------------|---------|
| **Need** | Client ask pack: concept, preferred source, frequency, reason, modelling priority, temporal / PIT |
| **Have** | Fields Talia actually consumes (and Key panels), with **all** source candidates retained |
| **Diff** | Statused Need↔Have reconciliation + remapping action (internal) |

Existing Tables / Components / Fields orientations are unchanged.

### Need fields (client pack)

| Field | Meaning |
|-------|---------|
| **Frequency** | `live` · `daily` · `as_of_series` · `event` · `on_demand` (+ notes) |
| **Reason** | Why Talia needs the item (technical prose for data engineers) |
| **Modelling priority** | `critical` · `high` · `standard` — live/accurate needs for current or future modelling |
| **Accuracy need** | `live_book` · `as_of_history` · `dimension` · `derived` |
| **Temporal / PIT** | Current vs point-in-time / event; PIT source and as-of key |

### Temporal modes

| Mode | Meaning |
|------|---------|
| **Current** | Live / dimensional value only |
| **Point in time** | As-of / history / snapshot required |
| **Current + point in time** | Live book today **and** historic as-of for the same concept |
| **Event history** | Discrete change events over time |

---

## 3. Diff statuses (internal remapping)

| Status | Meaning |
|--------|---------|
| `aligned` | Preferred source is what we consume |
| `multi_source` | Same concept from more than one Synapse/Talia feed |
| `alias_conflict` | Same meaning, different field names |
| `unmapped` | Used in UI / override / computed — no verified warehouse column |
| `missing` | Required by Need, not present in Have |
| `superseded` | Present only on a non-preferred feed |

---

## 4. Export

With the dock-tab **⬇**:

| Orientation | Pack |
|-------------|------|
| **Need** | Markdown + CSV **Need recommendation** (no Key panels) |
| **Have / Diff** | Diff remapping CSV (+ short Diff markdown header) |

Catalog freshness appears under Views → **Provenance** (`DATA_LINEAGE_CATALOG_GENERATED_AT`).

---

## 5. Workshop sequence

1. Share **Need** export with Celestyal data engineers (access-point ask).
2. Walk **critical / high** modelling priority and live / as-of frequency rows first.
3. Separately open **Diff** for remapping conflicts (multi-source / unmapped / missing).
4. Log agreed remaps and access contracts in Requirements Log / tickets with D018.
5. After upstream validation, Talia delivery cuts sync / contracts to the preferred feed.

---

## 6. Domains in this catalog

- Sailing identity (`inventory_item` / `master_sail`)
- Live book / groups (`reservation` + group keys)
- MR path outcomes (`sw_etl_*` holds / feed-through)
- Seeded capacity / availability / booking profile / promotions

---

## 7. Key code

| Piece | Path |
|-------|------|
| Need catalog | `talia-ui/src/lib/dataLineageNeedCatalog.js` |
| Diff engine + Need export | `talia-ui/src/lib/dataLineageDiff.js` |
| Multi-candidate Have | `talia-ui/src/lib/dataLineageColumns.js` |
| Panel | `talia-ui/src/components/focus-panels/DataLineage/` |

---

## 8. Explicitly out of scope

- Auto-editing sync maps from the UI
- Treating Diff as a warehouse ERD
- Full-estate Need catalog in one pass
- Putting component usage into the client Need pack
