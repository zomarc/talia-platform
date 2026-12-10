# D024 — MR Lead-Time Accuracy (wins vs DTD)

| Field | Value |
|-------|--------|
| **Reference** | D024 |
| **Status** | Active |
| **Date** | 9 December 2026 |
| **Author** | Talia delivery |
| **Related** | D013 · D021 · D022 · D023 · D025 · MR Retrospect · MR03 · MR04 |
| **Audience** | Revenue Management · Product / delivery |
| **Code** | `talia-ui/src/lib/mrModels/leadTimeAccuracy.js` · `MrLeadTimeAccuracy` panel |

---

## 1. Purpose

Answer: **at each lead time, which MRxx wins — and by how much?**

Two chart modes (toggle in Filters → **Chart**):

- **Stacked wins** (default) — Excel-style share so the client can see e.g. MR04 dominating far out and MR02 rising near sail
- **Bubble scatter** — MAE or win-rate vs DTD with bubble size = n (richer for analysts)

Complements:

- **D023 MR Model Accuracy** — fixed observation DTD, X = sail calendar time
- **D012 / Retrospect** — path tables and portfolio leaderboards
- **D022 decision pack** — horizon winner evidence for promoting MR03 / MR04

---

## 2. Chart contract

| Mark | Encoding |
|------|----------|
| **X** | Observation DTD checkpoints (`ACCURACY_DTD_CHECKPOINTS`). Direction from Appearance → **Time direction (DTD)** (global: departure left or right — same as Retrospect / Driver Analysis). |
| **Y (stack)** | Toggle: **groups won** (default) or **requested guests** in groups won (pax weight at observation). |
| **Stack** | Toggle: **Share (100%)** (default for groups) or **Absolute** (default when switching to pax). |
| **Y (bubble)** | Toggle: MAE (default) or win-rate %; bubble size = n. |
| **Series** | One series per model (MR00–MR04, SR00, SR01). Colour = model display colour. |
| **Win** | Lowest `|expected − finalNamed|` at that DTD; ties split fractionally. |
| **Callout** | “At DTD 180 · **MR04** wins · … groups / pax · MAE … · n=…” |

Missing history = omitted (never invented). Default **min n = 5** — sparse far-DTD columns hide models below the threshold until the sample is trustworthy.

---

## 3. Filters

- Size band (requested guests)
- **Change frequency** — path `changeDays` bands: 0 / 1–5 / 6–15 / 16–40 / 41+
- **Named recency** — named ÷ requested at the observation hold: none / early (&lt;25%) / mid (25–75%) / late (≥75%)
- Outcome closeness (`finalNamed / requested` at sail)
- Group type (when present)
- Models (MR00–MR04 / SR00 / SR01)
- Ship + sail date window (header criteria or local)
- Exclude outliers (IQR @ DTD 180 SR00 — same as D023 / MR04)

---

## 4. How to use

1. Open **MR Lead-Time Accuracy** from Reports (beside MR Model Accuracy / Retrospect).
2. Load sailed groups; wait for scoring across DTDs.
3. Read the 100% stack — far DTDs (180 / 120) are the D021 headline; near-sail bars show who takes over.
4. Switch Y to **requested guests** when large groups should weigh more than small ones.
5. Slice by size / change frequency / named recency to see where MR02 / MR03 / MR04 pull ahead of MR01.
6. Use Details → winner table (groups, pax, win %, MAE) for the decision pack.

---

## 5. Non-goals

- Changing default Views MR model
- Persisting scored series
- Replacing D023 or Retrospect
- Cabin-grain outcomes
