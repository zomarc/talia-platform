# D017 — Data Lineage next steps & recommendations

| Field | Value |
|-------|--------|
| **Reference** | D017 |
| **Status** | Recommendations (post v0.5.0) |
| **Date** | 23 November 2026 |
| **Author** | Talia delivery (Russell) |
| **Related** | D015 · D016 (delivered) · inventory_item source linking |
| **Audience** | Admin · Product / delivery · Data |
| **Panel** | **Data Lineage** (`data-lineage`) |
| **Platform** | Builds on Talia **v0.5.0** |

---

## 1. Intent

D016 delivered a usable **source-lineage diagram** for remapping discussion. This note captures **recommended next steps** without committing implementation dates.

Guiding constraint: the **upstream source model is messy and will change**. Enhancements must help **demonstrate gaps and preferred Talia joins** without baking fragile Synapse assumptions into runtime integration.

---

## 2. Principles (do not violate)

1. **Pipeline lineage first** — Synapse → Talia → Component remains the primary story.
2. **No fake FKs** — Do not invent warehouse foreign keys or drive app joins from diagram edges.
3. **Advisory overlays only** — Logical / join hints stay opt-in, statused (`proposed` / `provisional` / `confirmed`), and canvas-scoped.
4. **Filters stay honest** — Diagram and grid/table must agree on Source / Component / usage windows.
5. **Canonical sailing identity stays `inventory_item`** — Diagram recommendations must not teach master+segment berth double-count or bypass selection linking.

---

## 2b. Delivered since this note (D018)

**Need** is the client data-access recommendation (frequency, reason, modelling
priority); **Have / Diff** remain internal remapping. See
[D018-DATA-LINEAGE-NEED-VS-HAVE.md](./D018-DATA-LINEAGE-NEED-VS-HAVE.md).
Use Orientation **Diff** for Celestyal source-quality workshops; keep the
principles below (no fake FKs, no auto-edit of sync maps).

---

## 3. Recommended next steps (priority)

### P1 — Diagram UX polish (small)

| Item | Why |
|------|-----|
| Persist Co-consumers preference clearly when set via Views vs filter checkbox | Avoid “stuck on” confusion when Views overrides the filter control |
| Path highlight on hover / selection | Trace one Source → Talia → Component without clearing filters |
| Find-in-diagram (table / field / component name) | Dense field views are hard to scan |
| Cap / cluster mid-column field nodes; optional “tables only” grain in Fields orientation | Reduce spaghetti when Shared only + All components |

### P2 — Coverage on the graph

| Item | Why |
|------|-----|
| Badge Key / gap / missing-source on component or table nodes | Issues filter becomes visible without leaving Diagram |
| Mute or annotate Key panels with missing Synapse source | Direct remapping focus for Celestyal source quality work |

### P3 — Grow the logical-links catalog carefully

Catalog file: `talia-ui/src/lib/dataLineageLogicalLinks.js`.

| Item | Why |
|------|-----|
| Add links only when a remapping workshop identifies a **Talia-side** join we care about | Keeps catalog as a discussion board, not a fake ERD |
| Prefer `inventory_item` edges over raw `master_sail` ↔ fact joins where hierarchy matters | Aligns with canonical selection linking |
| Keep confidence honest (`low` / `medium` / `high`) and status honest | Source keys will move; low-confidence agency joins stay `proposed` |
| Optional Details snippet when a logical edge is selected | Show joinHint + reason without implying runtime enforcement |

**Do not:** auto-generate logical links from Synapse metadata or Postgres FKs.

### P4 — Export & ops

| Item | Why |
|------|-----|
| Multi-page / wide-diagram PDF handling | Large Component=All graphs overflow a single print page |
| Optional PNG download of diagram alone | Slack / ticket attachments |
| Catalog freshness stamp (`build:lineage-tables` time) in Provenance | Trust that edges match current presenters |

### P5 — Broader remapping programme (beyond the panel)

| Item | Why |
|------|-----|
| Per-source remapping packs (one Synapse object → Talia table → Key panels) | Diagram is the map; packs are the work orders |
| Track “source quality” issues in Requirements Log / Risk Register with D016/D017 refs | Close the loop from picture → action |
| Keep MVP UI version in sync when cutting firm baselines (rebuild after semver bump) | Avoid LOCAL 0.5.0 vs MVP 0.4.0 confusion during demos |

---

## 4. Explicitly out of scope (for now)

- Treating the diagram as a database ERD or migration planner.
- Auto-editing `tableSources` / sync.config from the UI.
- Replacing Column Terminology or ETL Table Parameters.
- Hard CI failure on coverage gaps (soft highlight only — D015).

---

## 5. Suggested workshop sequence

1. Open Diagram for a **Key** panel; confirm Synapse labels match what the client believes.
2. Enable **Logical links** only for tables already in play; challenge each edge’s joinHint.
3. Capture agreed remaps as Requirements Log items (or tickets) with screenshot + D016/D017 refs.
4. Update the logical-links catalog statuses when a join is confirmed in Talia — still not a Synapse FK claim.

---

## 6. Success criteria for the next iteration

- Remapping meetings spend less time reconstructing “what uses this table.”
- Co-consumer vs single-component views are deliberate one-click choices.
- Logical links list grows slowly and stays reviewable (not auto-sprawled).
- No regression: runtime selection / inventory_item rules unchanged by diagram work.
