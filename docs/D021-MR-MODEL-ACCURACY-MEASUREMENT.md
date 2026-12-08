# D021 — MR model accuracy measurement (long-horizon first)

| Field | Value |
|-------|--------|
| **Reference** | D021 |
| **Status** | Active — measurement continues; hybrid shipped as **MR03** (peer prior + MR01 steps) |
| **Date** | 2 December 2026 |
| **Author** | Talia delivery |
| **Related** | D013 · D012 MR Retrospect · D006 · D018 · D019 · D020 · D022 decision pack · D023 over-time scatter · D024 lead-time bubbles |
| **Audience** | Revenue Management · Product / delivery |
| **Code** | `talia-ui/src/lib/mrModels/accuracy.js` · `mr02Backtest.js` · MR Retrospect |

---

## 1. Purpose

Before designing a hybrid that combines **MR02 peer prior** (long-horizon matching) with **MR01-style in-horizon updates**, Talia must **measure** which existing models win where — especially **far from sailing**.

Primary product question: which models are strongest at **DTD ≥ 120 / ≥ 180** (and further when data exists), not only near departure.

The “statistics package” is the JS accuracy module in `mrModels` — there is no separate npm/Python stats workspace for MR path MAE. Source MR Review calibration (source-band realised rate) is **out of scope** for this sequence.

---

## 2. Locked definitions

| Term | Definition |
|------|------------|
| **Prediction** | `expectedGuests` at observation DTD from `scoreWithModel` (shared hold: status, requested, as-of named via `resolveAsOfNamed` — **never** final outcome, source Mr, optional peer prior for MR02) |
| **Outcome** | `finalNamedGuests` on sailed `SourceMrPathGroup` (Retrospect `outcomeNamed`). Peer observation rate = `finalNamed / requestedAtHold` |
| **Checkpoint ladder** | [`DEFAULT_DTD_STEPS`](../talia-ui/src/lib/dtdHorizon.js): `1095, 720, 540, 360, 270, 180, 150, 120, 90, …, 0`. Score only DTDs present in extract — do not invent points |
| **Far-path error** | Mean abs guest gap over checkpoints with DTD ≥ 120 (and separately ≥ 180) |
| **Tolerance** | Earliest accurate DTD: gap ≤ max(5 guests, 10% of outcome) — `DEFAULT_ACCURACY_TOLERANCE` |

**Headline rank:** far-path error (DTD ≥ 120); tie-break earliest accurate DTD.

**Secondary:** full-path error; signed bias at 180 / 120 / 90 / 30 / 0; win-rate (share of groups with lowest far-path error).

**Must report** gaps at least at **120** and **180**; extend to **270 / 360 / 540 / 720 / 1095** when path history reaches that far. Coverage *n* is shown so sparse far bands are not over-claimed.

---

## 3. Segments (v1)

- Observation DTD band (`DTD_BANDS`) with explicit far rollups: ≥120 / ≥180 / ≥270
- Size band (`SIZE_BANDS`)
- Status family (open vs closed)
- Ship / product / market when present on path rows
- Sail year (past / closed book vs current)
- **Group type** only when extract coverage is high enough (often missing today)

**Universe:** sailed groups in synced `sourceMrPath`. MR02 peers = trailing history with departure before target (no leakage).

**Note:** MR01 does not take DTD as an input; long-horizon differences vs MR02 come from the peer prior (and as-of named/requested changes along the path).

---

## 4. Delivery sequence

1. **Stats package** — widen `summarizeModelAccuracy`; portfolio/segment aggregation; batch path compare (`mr02Backtest.js`).
2. **Retrospect portfolio surface** — sail-window groups (day history); long-horizon lens default; segment × model matrix; drill-down; PDF with far-DTD columns.
3. **Past vs current book** — segment key `bookSlice` (`past` / `current`) on the portfolio table; small-n callouts via groups-with-≥120/≥180 columns.
4. **Decision pack** — fill [`D022-MR-MODEL-ACCURACY-DECISION-PACK.md`](D022-MR-MODEL-ACCURACY-DECISION-PACK.md) from Retrospect portfolio runs (long-horizon first). Hybrid is implemented as **MR03** (selectable; default Views remains MR01 until pack sign-off promotes it).

---

## 5. Non-goals (this sequence)

- Hybrid MR01+MR02 scorer (follows decision pack)
- Writing PR% to Seaware
- Persisting scored series in Postgres
- Cabin-grain outcome / as-of named Phase 2
- Changing default Views model from MR01
- Isotonic/Platt or ML priors (D018 §6)

---

## 6. Success criteria

- RM can answer “which model is best at 120 / 180+ DTD?” with *n* and effect size
- Far gaps are null when history is missing, populated when present
- Segment leaderboards reuse ladder size/DTD bands; no outcome leakage into earlier DTDs
- Hybrid design is blocked until long-horizon winners are documented
