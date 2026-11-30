# D019 — MR02 review prioritisation & Step C monitoring

| Field | Value |
|-------|--------|
| **Reference** | D019 |
| **Status** | Shipped (advise-only modules) |
| **Date** | 25 November 2026 |
| **Author** | Talia delivery |
| **Related** | D006 · D018 · RM Checklist |
| **Code** | `mr02Prioritisation.js` · `mr02StepC.js` · `mr02CabinPhase.js` |
| **Stakeholder SoT** | MR rate prioritisation sequence · Methodology MSh V2 (Step C + conversion) |

---

## 1. Prioritisation (separate from the rate)

After MR02 recommends a rate, Talia assesses whether a Group/Allotment should enter the controller review queue:

| Level | Meaning |
|-------|---------|
| **LOW** | Monitoring only |
| **MEDIUM** | Routine user review |
| **HIGH** | Priority review |
| **CRITICAL** | Immediate attention (overbook / large gap / near departure) |

Inputs (threshold-tunable): |MR02 − Source|, expected impact on unnamed remainder, DTD, occupancy proximity, allocation change, naming vs peers, deadlines, concentration, adjustment direction, sample reliability, prior user decisions.

**Advise only** — never writes Seaware. Same variables can later gate auto-apply vs manual approval.

Groups Explorer (when Views → MR model = MR02) attaches `mr_review_priority` on each row via `assessReviewPriority`.

---

## 2. Step C — in-year trend monitoring

MSh guidance: treat Step C as a **monitoring / risk module**, not an automatic adjustment to individual PR%.

`buildStepCFlags` / `assessStepCDeviation` compare current-year materialisation vs historic expectation at Account / Market / Group Type / Product / Trade / Season slices. Flags carry `applyToPr: false`.

---

## 3. Seaware conversion (Phase 2 — stubs ready)

When cabin snapshots land:

`Expected = Named + (Unnamed × Recommended unnamed PR%)`

Helpers in `mr02CabinPhase.js`:

- `cabinPhaseReadiness` — gates switch from guest → cabin grain
- `recommendedUnnamedPr` — new vs partially named formulas
- `seawareExpectedCabins` — display conversion

Required fields: `cabins_blocked_at_dtd`, `named_cabins`, `unnamed_cabins`, `final_materialised_cabins`, `group_type`, `booking_type`.

---

## 4. Success criteria

- Priority levels are explainable (reason chips) and do not mutate rates
- Step C flags never auto-change PR%
- Cabin conversion is callable but blocked until readiness is true
