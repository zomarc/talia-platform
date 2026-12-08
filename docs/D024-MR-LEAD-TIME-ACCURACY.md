# D024 — MR Lead-Time Accuracy (bubbles vs DTD)

| Field | Value |
|-------|--------|
| **Reference** | D024 |
| **Status** | Active |
| **Date** | 8 December 2026 |
| **Author** | Talia delivery |
| **Related** | D013 · D021 · D022 · D023 · MR Retrospect · MR03 |
| **Audience** | Revenue Management · Product / delivery |
| **Code** | `talia-ui/src/lib/mrModels/leadTimeAccuracy.js` · `MrLeadTimeAccuracy` panel |

---

## 1. Purpose

Answer: **if we had modelled like this, which MRxx would have been better at each lead time?**

Complements:

- **D023 MR Model Accuracy** — fixed observation DTD, X = sail calendar time
- **D012 / Retrospect** — path tables and portfolio leaderboards
- **D022 decision pack** — horizon winner evidence for promoting MR03 (or keeping MR01)

---

## 2. Chart contract

| Mark | Encoding |
|------|----------|
| **X** | Observation DTD (days before departure). **Departure on the left** — same visual as Retrospect (`DTD_LINEAR_AXIS_REVERSE`). Toggle **linear / logarithmic** for long spans (log maps DTD 0 → floor 1, labeled “0”). |
| **Y** | Default: mean absolute guest gap (lower better). Toggle: win rate % (higher better). |
| **Bubble** | One point per `(modelId, dtd)` after filters. Size = `n` groups with a real hold at that DTD. Colour = model display colour. |
| **Callout** | “At DTD 180 · **MR03** wins · MAE … vs next … · n=…” |

Checkpoints follow `ACCURACY_DTD_CHECKPOINTS` (D021). Missing history = omitted (never invented).

Default **min n = 5** — sparse far-DTD bubbles are hidden from the chart until sample is trustworthy.

---

## 3. Filters

- Size band (requested guests)
- Outcome closeness (`finalNamed / requested`: cancelled, &lt;25%, 25–50%, 50–75%, ≥75%)
- Group type (when present)
- Models (MR00 / MR01 / MR02 / MR03 / SR00)
- Ship + sail date window (header criteria or local)

---

## 4. How to use

1. Open **MR Lead-Time Accuracy** from Reports (beside MR Model Accuracy / Retrospect).
2. Load sailed groups; wait for scoring across DTDs.
3. Read the winner strip and bubble cloud — far DTDs (180 / 120) are the D021 headline.
4. Slice by size / outcome closeness to see where MR02 / MR03 pull ahead of MR01.
5. Use Details → winner table for the decision pack.

---

## 5. Non-goals

- Changing default Views MR model
- Persisting scored series
- Replacing D023 or Retrospect
- Cabin-grain outcomes
