# D022 — MR model accuracy decision pack (template)

| Field | Value |
|-------|--------|
| **Reference** | D022 |
| **Status** | Template — fill after Retrospect portfolio runs (D021). Hybrid implementation = **MR03**. |
| **Date** | 2 December 2026 · updated 8 December 2026 |
| **Author** | Talia delivery |
| **Related** | D021 · D013 · D018 · D020 |
| **Audience** | Revenue Management · Product / delivery |
| **Prerequisite** | MR Retrospect sail-window portfolio with **Long ≥120** (and ≥180) lens; Segment by size + past/current |

---

## 1. Purpose

Capture **where each MR model wins**, especially on the **long horizon**, so a hybrid MR (MR02 prior + MR01-style in-horizon updates) is designed from evidence — not intuition.

Fill this pack from Retrospect PDF/CSV export (or UI tables). Do **not** change the default Views model until §5 is signed.

---

## 2. Run context (fill in)

| Field | Value |
|-------|--------|
| Run date | |
| Ship / date window | |
| Groups in portfolio (n) | |
| Groups with DTD ≥120 history | |
| Groups with DTD ≥180 history | |
| Accuracy lens used | Long ≥120 (required) · also attach ≥180 |
| Segment cuts attached | sizeBand · bookSlice=past · (optional year/ship) |
| Models compared | MR00 · MR01 · MR02 · MR03 · MR04 · SR00 |

---

## 3. Long-horizon winners (headline)

### 3.1 Portfolio overall (far-path error ≥120)

| Rank | Model | Mean far ≥120 | Mean far ≥180 | Full path | Win rate | Notes |
|------|-------|---------------|---------------|-----------|----------|-------|
| 1 | | | | | | |
| 2 | | | | | | |
| 3 | | | | | | |
| 4 | | | | | | |

### 3.2 By size band (far ≥120)

| Size band | n | Winner | MR01 far | MR02 far | n≥180 | Callout |
|-----------|---|--------|----------|----------|-------|---------|
| 1 (0–8) | | | | | | |
| 2 (9–20) | | | | | | |
| 3 (21–40) | | | | | | |
| 4 (41–80) | | | | | | |
| 5 (81–120) | | | | | | |
| 6 (121+) | | | | | | |

### 3.3 Past (closed book) vs current

| Book slice | n | Winner @≥120 | Winner @≥180 | Confidence |
|------------|---|--------------|--------------|------------|
| past | | | | high / medium / low (cite n) |
| current | | | | |

---

## 4. Near-horizon contrast (secondary)

Where does the winner **change** when lens = Near &lt;120 or Full path?

| Segment | Long ≥120 winner | Near &lt;120 winner | Interpretation |
|---------|------------------|--------------------|----------------|
| | | | e.g. MR02 early / MR01 late |

---

## 5. Hybrid brief (MR03 shipped; fill evidence then promote default)

**Implementation:** **MR03** = MR02 peer prior as starting estimate, then full MR01 in-season steps (always inject peer prior — not DTD-gated). Selectable in Views; default remains **MR01** until this pack is signed.

Proposed promotion constraints (edit after data):

1. **Prior at DTD ≥120:** prefer ________ (expected: MR02 peer prior when sample ≥ minSample — already MR03 start).
2. **In-horizon updates (DTD &lt;120):** prefer ________ (expected: MR01 named blend / offer-named steps — already MR03 path).
3. **Segments where MR03 should not be default:** list small-n or SR00-dominant cells.
4. **Default Views model:** remains **MR01** until this pack is approved to promote **MR03**.

**Approve gate:** RM + delivery sign-off on §3 and §5 before changing the default Views model to MR03.

| Role | Name | Date | Sign-off |
|------|------|------|----------|
| RM | | | |
| Delivery | | | |

---

## 6. Non-goals (unchanged from D021)

- Writing PR% to Seaware
- Persisting scored series in Postgres
- Cabin-grain outcome
- Isotonic/Platt or ML priors until a later calibration phase
