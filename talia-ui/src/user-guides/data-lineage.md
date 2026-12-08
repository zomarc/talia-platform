## What this is

**Data Lineage** shows where Talia data comes from (Synapse → Talia → reports), and a **Need** recommendation for Celestyal data engineers building a better backend access point. **Have / Diff** remain for internal remapping of multi-source feeds.

## How to use it

1. Open **Data Lineage** (Admin / Super User).
2. Use **Views → Orientation**:
   - **Tables / Components / Fields** — current catalog and usage.
   - **Need** — client data-access ask: preferred source, **frequency**, **reason**, **modelling priority**, point-in-time when history is required. (First-wave + seed domains — not the full estate.)
   - **Have** — what we consume today (keeps every source candidate).
   - **Diff** — remapping gaps and conflicts (internal; includes Key panels).
3. On **Need**, use the tab **⬇** export for the recommendation pack (CSV + Markdown). No component usage in that pack.
4. On **Diff**, export the remapping pack when workshopping preferred vs current feeds.
5. Open Details on a Need row for full reason, frequency notes, and PIT source.

## Tips

- Walk **Critical / High** modelling priority and live / as-of frequency rows with the client first.
- Catalog build time is under **Views → Provenance**.
- Turn this guide off under **Views → User guide**.
