# D016 — Data Lineage diagram & v0.5.0 delivery

| Field | Value |
|-------|--------|
| **Reference** | D016 |
| **Status** | Delivered (firm/dev baseline v0.5.0) |
| **Date** | 23 November 2026 |
| **Author** | Talia delivery (Russell) |
| **Related** | D015 Data Lineage Admin Panel · D014 Celestyal SSO |
| **Audience** | Admin · Product / delivery · Data |
| **Panel** | **Data Lineage** (`data-lineage`) |
| **Platform** | Talia **v0.5.0** firm/dev baseline |

---

## 1. Purpose of this note

Record what was shipped for **Data Lineage diagram** support and adjacent v0.5.0 work so Celestyal and delivery can review against MVP without reconstructing chat history.

This is a **delivery record**, not a re-spec of D015.

---

## 2. Problem we solved

While remapping upstream Synapse / warehouse sources, admins needed to **see** Synapse → Talia → Component lineage graphically — without treating Talia as a classical FK ERD (few/no database foreign keys by design).

Grid and table views already answered “what uses what.” The gap was a **readable pipeline picture**, scoped by the same filters, with a path into Details and PDF.

---

## 3. What was delivered

### 3.1 Data Lineage — Diagram display

- **Views → Display → Diagram:** Mermaid flowchart **Synapse source → Talia table → Component**.
- Explicitly **not** FK relationships; subtitle and provenance call that out.
- **Node click** opens Details (Synapse → Talia → columns / consumers).
- **Zoom** (including below 100%), Fit width, 50%.
- **Modern styling:** rounded nodes, role colours (Sources slate-blue / Talia teal / Components warm accent), soft diagram chrome.

### 3.2 Filters apply to the diagram

- **Source** and **Component** filters scope the graph the same way as grid/table.
- With **Component** set, only that panel appears on the right (no silent co-consumer fan-out).
- **Co-consumers** checkbox (and Views → Co-consumers) restores shared-field fan-out without clearing Component.
- **Shared only**, Role, User, Recency continue to shape which edges/rows feed the model.

### 3.3 Usage-weighted edges

| Style | Meaning |
|-------|---------|
| Thick teal | High refreshes in the current Role/User/Recency window |
| Solid slate | Some usage |
| Dashed muted | Zero usage in window |
| Gold dashed | Logical link (advisory — see below) |

**Views / StatusBar → Legends** shows an HTML legend strip (`.talia-chart-legend`) in the diagram toolbar.

### 3.4 Advisory logical links (v2 slice)

- Views → **Logical links** (off by default).
- Catalog: `talia-ui/src/lib/dataLineageLogicalLinks.js` (`proposed` / `provisional` / `confirmed`).
- Drawn **only** when both Talia endpoints are already on the canvas — never expands the graph alone.
- **Never** Synapse FKs; **never** runtime join drivers. Purpose: surface remapping discussion areas while upstream models stay messy and changing.

### 3.5 PDF export

- Dock tab **Export → PDF** embeds a light-theme render of the current-filter diagram (plus selection/catalog content as before).

### 3.6 Platform packaging

- Git tag **`v0.5.0`** firm/dev baseline on `main` (platform packages 0.5.0).
- Also landed in the same baseline window: PlaceHolder wireframe canvas, science/evidence engine path, SSO/auth polish (see CHANGELOG / VERSION-0.5.0).

---

## 4. How to use (quick)

1. Open **Data Lineage** (ADMIN / SUPER_USER).
2. Views → Orientation (Tables / Components / Fields) + Display → **Diagram**.
3. Set **Component** (e.g. Published Rates) to focus one panel; optionally enable **Co-consumers**.
4. Optionally Views → **Logical links** for advisory Talia↔Talia edges.
5. Click a node for Details; Export → PDF for a printable pack.

---

## 5. Key files

| Area | Path |
|------|------|
| Diagram model | `talia-ui/src/lib/dataLineageDiagram.js` |
| Logical links catalog | `talia-ui/src/lib/dataLineageLogicalLinks.js` |
| Frame + legend | `talia-ui/src/components/focus-panels/DataLineage/LineageDiagramFrame.jsx` |
| Spec | `docs/D015-DATA-LINEAGE.md` |
| Release note | `docs/VERSION-0.5.0.md` |

---

## 6. Acceptance (delivered)

- [x] Diagram display in Data Lineage
- [x] Component / Source filters scope the graph; Co-consumers opt-in
- [x] Usage-weighted edges + Legends strip
- [x] Logical links advisory overlay (opt-in)
- [x] Node → Details; PDF includes diagram
- [x] Documented in D015 + v0.5.0 changelog
