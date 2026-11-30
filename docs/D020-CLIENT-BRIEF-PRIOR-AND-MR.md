# How Talia assigns and monitors group probability

**Audience:** Celestyal inventory / commercial  
**Purpose:** Simple explanation of Prior PR% and Forward MR% in MR02 Peer Match

---

## In one sentence

When a group is created, Talia proposes a **starting probability (Prior PR%)** from similar past groups; as the group sells, **Forward MR%** shows what we expect **from today** given how many guests are already named.

---

## Two numbers (keep them distinct)

| What you see | Plain meaning |
|--------------|---------------|
| **Prior PR%** | “If we were setting the initial Seaware-style probability for this group *at this point in the booking cycle*, what would history suggest?” |
| **Forward MR%** | “Given that starting view **and** naming so far, what share of the request do we expect to materialise?” |
| **Source MR** | What Seaware (or the source system) currently says — for comparison, not overwritten by Talia. |

Named guests count as certain. So if a group is fully named, Forward MR% will be high even if the historic Prior was cautious.

---

## How the Prior is chosen

1. Look at **sailed** groups in a similar situation (same kind of booking window / DTD band, and as many matching traits as we can: account, market, product, size, season, status).
2. If too few matches, **widen** the criteria step by step (the fallback ladder you specified).
3. Weight those peers by **size and how recent** they are.
4. The result is the **Prior PR%** — an initial assignment from history, not a silent write to Seaware.

We show **why** that level was chosen (ladder reasons) and **which** peer groups contributed.

---

## Live vs historic

- **Open sailing:** Prior and Forward are for the group as it stands now (or at a chosen DTD what-if).
- **Historic sailing:** Pick an observation DTD (e.g. 90 days out). Talia shows what the model **would have** assigned as Prior then, and what Forward MR% would have been given naming at that date — so you can validate the method against what actually happened.

---

## What this is not

- It does **not** automatically change Seaware.
- It does **not** replace controller judgement — large gaps can be flagged for review.
- The peer ladder is a **transparent first model** aligned to your methodology. A stronger statistical prior can replace it later without changing the Prior → Forward story.

---

## Example

A new group with nobody named → Prior PR% from peers (say 72%) → Forward MR% = 72%.  
Later, 40 of 50 guests are named → Forward MR% rises (named are locked in); Prior still shows the historic baseline used for the unnamed remainder.
