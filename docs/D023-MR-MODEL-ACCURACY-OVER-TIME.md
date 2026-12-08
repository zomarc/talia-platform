# D023 — MR Model Accuracy over time (scatter + cumulative)

| Field | Value |
|-------|--------|
| **Reference** | D023 |
| **Status** | Active |
| **Date** | 2 December 2026 |
| **Author** | Talia delivery |
| **Related** | D021 · D022 · D013 · MR Retrospect |
| **Audience** | Revenue Management · Product / delivery |
| **Code** | `talia-ui/src/lib/mrModels/accuracyOverTime.js` · `MrModelAccuracy` panel |

---

## 1. Purpose

Visual diagnostic surface for **model accuracy over calendar time**. Complements Retrospect (path / portfolio tables) with:

- Scatter of per-group error at a fixed observation DTD (default **180**)
- Cumulative mean |gap| by sail date per model
- Filters (range, size band, group type, models)
- Outlier highlight / exclude, with **SR00** outlier list for historic source failures

---

## 2. Definitions

Aligned with **D021**:

- Prediction = `expectedGuests` at observation DTD via `scoreWithModel`
- Outcome = `finalNamedGuests`
- No invented checkpoints — groups without history at the selected DTD are omitted
- Outliers = IQR rule on |gap| within the current filtered point set (factor 1.5)

---

## 3. How to use

1. Open **MR Model Accuracy** from Reports (beside MR Retrospect).
2. Set ship / dates; choose observation DTD (180 / 120 / 90 / 30 / 0).
3. Filter **Requested guests** (guest-count bands), group type, and models as needed. Scatter **point size = requested guests**.
4. Toggle **Highlight outliers** and **Exclude outliers** to stabilize cumulative lines.
5. Click a point or SR00 outlier row to emphasize that model locally (`group.select` with `link_panels: false` — other panels do not follow).
6. **Double-click** a scatter point (or **Link panels** in Details) to broadcast: resolve master `sail_code` → `sail.select`, then `group.select` (`link_panels: true`) so Peer Match, Retrospect, Master Sailing Explorer, and Groups Explorer follow (GE shows the group even when it is not yet in the reservation extract).
7. Use export / D022 decision pack for hybrid planning.
