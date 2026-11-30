## What this is

**MR02 Peer Match** explains *why* a group gets a peer-based prior rate: which historic peers matched, which filters were relaxed, and how that prior relates to the live forward expectation.

It is the “show your working” view for Celestyal’s peer ladder — not a raw data dump.

## How to use it

1. Select a sailing, then a group (or start from Groups Explorer).
2. Open **MR02 Peer Match**.
3. Check the **observation DTD** (days before departure). For historic sailings, pick a checkpoint such as 90 or 120.
4. Review the highlighted **client bands** (DTD, departure period, size) — these are the matching keys.
5. Read the ladder result: match level, peer sample, Prior PR%, and Forward MR%.
6. Skim peer rows to see who was included and why lower levels fell through.

## Tips

- Quotes (QT) are demand only — they are not used as prior peers.
- Prior is the starting assignment at that DTD; Forward is what we expect from here as naming progresses.
- Source MR on warehouse rows is comparison only; Talia drives Potential / at-risk elsewhere.
