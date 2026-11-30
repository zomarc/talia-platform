# D020 — MR02 Prior PR% vs Forward MR%

| Field | Value |
|-------|--------|
| **Reference** | D020 |
| **Status** | Shipped (guest-grain v1) |
| **Date** | 25 November 2026 |
| **Related** | D006 · D013 · D018 · D019 |
| **Code** | `talia-ui/src/lib/mrModels/mr02*.js` · MR02 Peer Match panel |

---

## Product job

1. **New booking** — assign a sensible **Prior PR%** from comparable historic peers (client Step A ladder).
2. **Over the horizon** — **Forward MR%** shows what is expected *now* as naming/status evolve (live monitor + historic as-of replay).
3. Client ladder is imperfect; ship it as an explainable functional model, then replace with a better statistical prior later.

```mermaid
flowchart LR
  newBook[New booking] --> priorPr[Prior PR% from peer ladder]
  priorPr --> monitor[Monitor over DTD horizon]
  monitor --> forwardMr[Forward MR% expected now]
  historic[Historic sailing at DTD N] --> asOfPrior[What model would have set as Prior PR%]
  asOfPrior --> asOfMr[MR% path from that DTD forward]
```

## Vocabulary

| Term | Meaning |
|------|---------|
| **Prior PR%** | Model-assigned baseline from the peer ladder at the observation DTD |
| **Forward MR%** | Expected materialisation rate *at this observation* (prior + naming progress) |
| **Source MR** | Seaware/source probability — comparison only |

## Rules shipped

- Peer observation rate stays guest-proxy materialisation: `finalNamed / requestedAtHold` (MSh V2 shape).
- If a matched sample’s weighted rate collapses to ~0 because peers are cancel/zero-dominated, **continue** the ladder (or provisional fallback) — do not publish **0%** as an initial Prior PR%.
- Forward expectation: `expectedGuests = max(named, round(requested × prior))` when naming exists; `forwardRate = expected / requested`. Pure Step A when `named = 0` → forward = prior.
- Historic as-of uses the same engine at observation DTD N.

## Client-facing one-pager

See [D020-CLIENT-BRIEF-PRIOR-AND-MR.md](./D020-CLIENT-BRIEF-PRIOR-AND-MR.md).
