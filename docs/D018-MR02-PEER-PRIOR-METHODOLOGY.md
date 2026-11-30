# D018 — MR02 peer-prior methodology (D006 baseline)

| Field | Value |
|-------|--------|
| **Reference** | D018 |
| **Status** | Shipped (guest-grain proxy v1) |
| **Date** | 25 November 2026 |
| **Author** | Talia delivery |
| **Related** | D006 · D006-1 · D012 · D013 · D019 |
| **Code** | `talia-ui/src/lib/mrModels/mr02*.js` · `talia-ui/src/services/data/mr02PeerPriorService.js` |
| **Stakeholder SoT** | Probability Rates Methodology MSh V2 |

---

## 1. Purpose

MR02 implements Celestyal’s **Step A / Step B** historic peer-match baseline as a selectable model in the multi-model MR framework. It replaces MR00/MR01’s **fixed 0.5 prior** with a ladder-derived peer materialisation rate so new groups can receive a realistic starting %.

Default Views model remains **MR01** until Retrospect backtests prove MR02 superiority.

---

## 2. What shipped (v1 — guest proxy)

| Piece | Behaviour |
|-------|-----------|
| **Bands** | DTD 1–11, departure period 1–5, size 1–6 (spec; size bands on **guests** until cabin Phase 2) |
| **Fallback** | **Functional Celestyal ladder** L1→L9 (see §2.1) |
| **Min sample** | 4 unique IDs (Views-tunable via `minSample`; backtest sweep 3/4/5) |
| **Weights** | Volume × recency 20/30/50 over three trailing 12-month buckets |
| **Grain** | **Guest proxy:** `finalNamedGuests / requestedGuestsAtHold` |
| **Prior PR%** | Peer-ladder baseline at observation DTD (Step A assignment; refreshed match set in Step B) |
| **Forward MR%** | Expectation from here: `expected = max(named, round(requested × prior))` (D020) |
| **Zero-outcome guard** | All-zero / cancel-dominated peer sets do not publish 0% as Prior — continue ladder / provisional |
| **Step C** | Separate monitoring module — **does not** mutate PR% (see D019) |
| **Surfaces** | Views → MR model · **MR02 Peer Match** · Groups Explorer · Method · Retrospect compare |

Product framing (Prior vs Forward) is documented in **D020**.

**Peer universe:** Prefer sailed OF/BK with `finalNamedGuests > 0`. **QT/quotes are ignored for Prior PR%** (demand indicator only — kept as a small Path slice, never ranked into the peer-prior cap).

### 2.1 Functional ladder (pragmatism vs written MSh V2)

Celestyal’s written model keeps **exact OF/BK status** and **season** through most levels. With current guest-grain path extracts that is too strict: path-summary status often differs from **status-at-DTD**, and season filters can wipe a 40-row pool to **0 matches**.

Talia therefore ships an **explainable functional model** that still follows their ladder shape, but can produce a **sensible prior %** from previous data:

| Levels | Status gate | Notes |
|--------|-------------|--------|
| **L1–L5** | Exact status (written intent) | Full → period → size band → drop market → kin product |
| **L6–L8** | **Open-book family** (OF/BK/QT/…) | Needed so BK targets can use OF-at-DTD peers |
| **L8 broaden** | Open family; drops season/size/product progressively | Peer restart without account |
| **L9** | Any status; **DTD band + booking type only** | Functional terminal — labelled in UI/reasons |

This is intentionally **not** the final statistical model (§6). It exists so Peer Match can demonstrate peer modelling and recover a prior from history now.

---

## 3. Data feasibility (current extracts)

| Spec field | Status |
|------------|--------|
| Account, sail date, ship, DTD, OF/BK, source PR% @ observation | Available / derivable |
| Market, product/duration | Derivable via agency / master_sail |
| Group type, Group vs Allotment | **Missing** → earlier fallback |
| Cabins blocked @ DTD, named/unnamed, final cabins | **Missing** → guest proxy |

Missing ladder fields force broader levels; UI labels MR02 as **peer prior (guest proxy)**.

---

## 4. How to run peer match

| Surface | Role |
|---------|------|
| **MR02 Peer Match** (`mr02-peer-match`) | **Owns Step A/B.** Select a sailing/group → loads trailing 36-month `sourceMrPath` peers, runs the ladder, shows client bands, matched peers + weights, fallback reasons, and the MR02 rate. |
| **Talia MR Method** | Arithmetic explainer. With Views → MR model = MR02 and no peer pool, shows a provisional 50% and points you to Peer Match. |
| **MR Retrospect** | Backtest / compare MR00–MR02–SR00 on sailed paths (peers attached for MR02 overlay). |
| **Groups Explorer** | Live GRM table; MR02 uses peer prior when `peerPool` / `peerPriorByGroup` is supplied. |

Add **MR02 Peer Match** from Reports (beside Historic MR Path / MR Retrospect).

## 5. Architecture

- Scorer: `mr02.js` via `scoreWithModel('MR02', ctx, params)`
- Ladder: `mr02PeerLadder.js` (`resolvePeerPrior`)
- Panel logic: `mr02PeerMatchLogic.js` + `focus-panels/Mr02PeerMatch/`
- Pool: `mr02PeerPool.js` + `mr02PeerPriorService.js` (client pool from path series; future GraphQL RPC documented in service header)
- Backtest: `mr02Backtest.js` (min-sample / recency sweeps, model compare)
- Cabin Phase 2 stubs: `mr02CabinPhase.js`

---

## 6. Where statistical modelling beats this baseline

1. Hierarchical / empirical Bayes prior (shrink sparse L1 toward broader levels)
2. Survival / hazard naming curves by DTD
3. Joint model of size change + materialisation (smooth Step B band jumps)
4. Explicit crisis / regime indicators
5. Post-ladder calibration (isotonic / Platt) on backtest residuals

MR02 ships the **requested interpretable ladder** first.

---

## 7. Out of scope (v1)

- Writing PR% to Seaware
- Auto-apply CRITICAL adjustments
- Cabin-grain ladder (Phase 2 — D019 / `mr02CabinPhase.js`)
- Replacing MR01 as default Views model
