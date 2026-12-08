# D025 — MR04 outlier-robust peers (far horizon)

| Field | Value |
|-------|--------|
| **Reference** | D025 |
| **Status** | Active |
| **Date** | 8 December 2026 |
| **Author** | Talia delivery |
| **Related** | D013 · D021 · D022 · D023 · D024 · MR03 |
| **Audience** | Revenue Management · Product / delivery |
| **Code** | `talia-ui/src/lib/mrModels/mr04.js` · `mrOutliers.js` |

---

## 1. Purpose

Find a **clean far-horizon (DTD ≥180)** predictor by removing the same **IQR outliers** Mr Model Accuracy already flags as wrong/bad history — then run **MR03 maths** (peer prior → MR01 in-season).

**MR04** is selectable; default Views model stays **MR01** until D022 promotes a change.

---

## 2. Outlier definition

- Observation DTD **180**
- Model signal: **SR00** `|expected − finalNamed|`
- Rule: IQR factor **1.5** (`markOutliersIqr`) — same as D023 Details “SR00 outliers”
- Groups without DTD 180 history are **not** flagged

Shared helper: `flagOutlierGroupIds` / `flagOutlierGroups` in `mrOutliers.js`.

---

## 3. Scoring

1. If **Exclude outliers** is on (default): drop flagged group ids from `peerPool` and re-resolve peer prior (ignore precomputed prior that may include junk).
2. Inject peer rate as MR01 `prior`.
3. Full MR01 in-season steps.

Toggle off ⇒ MR04 ≈ MR03 on the same pool.

Explainability step: `peer-outliers-excluded` (dropped count).

---

## 4. Toggle surfaces

| Surface | Behaviour |
|---------|-----------|
| Views → **Exclude outliers** | Default **on** for MR Model Accuracy + Lead-Time Accuracy |
| Filter strip checkbox | Same flag; local override |
| Peer enrichment | Sibling universe stripped before attach when on |
| Lead-Time Accuracy | MAE / win-rate / winners after dropping outlier groups |
| Mr Model Accuracy | Chart exclude + MR04 peer clean use the same group-id set |

---

## 5. How to use for DTD ≥180 decisions

1. Open **MR Lead-Time Accuracy** with Exclude outliers **on**.
2. Compare MR03 vs **MR04** (and MR02) at DTD 180 / 120.
3. Record winners in **D022**; only then consider promoting default.

---

## 6. Non-goals

- Changing default Views model
- Writing rates to Seaware
- Cabin-grain outliers
