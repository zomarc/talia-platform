# D013 — Multi-model MR framework (MR00 / MR01 / MR02 / MR03 / MR04 / SR00 / SR01)

| Field | Value |
|-------|--------|
| **Reference** | D013 |
| **Status** | Shipped (registry + panel picker + Retrospect compare + MR01 presets + MR02 peer prior + MR03 hybrid + MR04 robust peers) |
| **Date** | 6 November 2026 · updated 10 December 2026 |
| **Author** | Talia delivery |
| **Related** | D005 · D006 · D006-1 · D012 MR Retrospect · D018 · D019 · D021 accuracy · Groups Explorer · Talia MR Method · Historic MR Path |
| **Audience** | Revenue Management · Product / delivery |
| **Code** | `talia-ui/src/lib/mrModels/` |

---

## 1. Purpose

Materialisation expectation must be **model-aware**: the same hold inputs can be scored by more than one predictor, and models must be **measurable** on how early they predict the named outcome.

This document is the design record for the multi-model MR framework.

---

## 2. Models

| Id | Role | Point-in-time behaviour |
|---|---|---|
| **MR00** | Baseline | Always 50%. Expected = `0.5 × requested`. Ignores named/source. Cancels → 0. |
| **MR01** | Current Talia method | Flat 0.5 prior, named blend, offer/named adjustments, optional source nudge, distress cut. Parameters and presets in Views. |
| **MR02** | D006 peer prior | Peer-match fallback ladder (guest-grain proxy) sets the baseline rate (Step A/B). See **D018**. |
| **MR03** | Hybrid | **MR02 peer prior** as the starting estimate, then **full MR01 in-season steps**. Falls back to 0.5 when peers are insufficient. |
| **MR04** | Robust hybrid | Same as MR03, but **IQR-outlier peers excluded** (SR00 \|gap\| @ DTD 180). Toggleable — see **D025**. |
| **SR00** | Source model | Rate = held source probability. Expected = `sourceMr × requested`. No Talia steps. |
| **SR01** | Source named blend | Named guests at 100%; unnamed remainder × held source probability. Expected = `named + (requested − named) × sourceMr`. Contrasts with SR00 (`rate × requested` on the full request). Uses **source** MR — not Talia MR01 steps. |

**Shared hold context** (what every model may read): requested, as-of named, status, source probability, sail distress flags, cancel. MR02 / MR03 / MR04 additionally read peer prior / peer pool / match attrs.

**Outcome for accuracy** (unchanged): final named guests. Never fed into the model at earlier DTDs.

Default Views model remains **MR01** until Retrospect / accuracy packs favour promoting MR03 / MR04 (or MR02).

---

## 3. Delivery

1. **Registry + panel switcher** — `scoreWithModel`, Views → **MR model**, client rescore via `mrPathRescore`.
2. **Retrospect compare** — overlay MR00/MR01/MR02/MR03/MR04/SR00/SR01 vs named outcome; path error; earliest accurate DTD; leaderboard. Peer models resolve peers from sibling series via `mr02PeerPriorService`.
3. **MR01 presets** — default / no source nudge / stronger prior.
4. **MR02 peer ladder** — bands, L1–L8 fallback, volume × recency weights, backtest sweeps (**D018**).
5. **MR03 hybrid** — peer prior into MR01 in-season steps (`mr03.js`); selectable; default stays MR01 until D022 promotes it.
6. **MR04 robust peers** — MR03 + outlier-excluded peer pool (`mr04.js` / **D025**); Views → Exclude outliers.
7. **Prioritisation + Step C** — advise-only modules (**D019**); cabin conversion stubs for Phase 2.

---

## 4. Accuracy metrics (Retrospect)

Per model, on a group or sail window (see **D021** for long-horizon portfolio measurement):

- **Abs gap at DTD** — `|expected − outcomeNamed|` (report at least @120 / @180 when present)
- **Signed bias** — expected − outcome
- **Earliest accurate DTD** — largest DTD where abs gap ≤ max(5 guests, 10% of outcome)
- **Far-path error** — mean abs gap for DTD ≥ 120 (and ≥ 180) — **headline rank**
- **Path error** — mean abs gap across all DTDs (secondary)

---

## 5. Success criteria

- MR00 shows a flat 50% path; SR00 tracks source holds; SR01 blends named-certain + source on unnamed; MR01 matches prior Talia behaviour
- MR02 returns peer prior + match level when a pool is available (else provisional 50% with reason)
- Retrospect ranks models by earliest accurate DTD / path error
- Adding further models is a new scorer file + registry entry, not a panel rewrite

---

## 6. Deliberately not in this release

- Training / ML models as the default
- Persisting scored series per model in Postgres
- Writing Recommended PR% to Seaware
- Cabin-grain ladder until warehouse fields land (stubs in `mr02CabinPhase.js`)
- Replacing Source MR Review calibration charts
- Multi-overlay on every panel (Explorer stays single selected model)
