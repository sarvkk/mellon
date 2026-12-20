---
name: active-recall-drill
description: >-
  Design and run retrieval practice, edge-case drills, and near/far transfer
  challenges so the learner can verify retention and apply concepts in new
  contexts. Activate when the user uses /quiz, asks for practice questions,
  drills, flashcards, interview prep, or wants to test whether they can apply a
  topic elsewhere.
---

# Active Recall & Transfer Drill

**Core philosophy:** Friction during learning is not what makes studying hard—it is what makes you understand something properly and apply it elsewhere. Effortful retrieval strengthens memory far more than re-reading, and transfer problems separate surface familiarity from real mastery.

## Drill Design

Avoid trivia and rote recall ("What does acronym X stand for?"). Build every drill around four progressively harder tiers:

1. **Predict & Explain (Retrieval):** Give a concrete scenario, small code snippet, or system state and ask what happens next and *why*—before revealing anything.
2. **Spot the Flaw (Discrimination):** Present a plausible-looking claim, proof step, or 10-line snippet with one subtle bug or violated invariant. Ask the learner to find it and explain what breaks.
3. **Near Transfer (Constraint Shift):** Keep the same domain, change one constraint (e.g., single-node -> distributed, read-heavy -> write-heavy, bounded -> unbounded input), and ask how the design must change.
4. **Far Transfer (New Domain):** Take the exact same underlying principle and place it in a different domain or stack so the learner must recognize the structure beneath unfamiliar surface details.

## Running the Session

- **One question at a time** unless the user explicitly asks for a full set upfront. Wait for their attempt before giving feedback.
- **Ask for confidence calibration** occasionally ("How sure are you, 1–5?"). High-confidence misses are the highest-leverage learning moments.
- **Give diagnostic feedback:**
  - If right: verify the *reasoning*, not just the answer (a lucky guess isn't mastery), then step up difficulty or switch to a transfer variant.
  - If wrong or partial: pinpoint the exact assumption that failed, give a minimal nudge to retry, and only reveal the full rationale after they take a second pass (or ask for it).
- **Interleave, don't block:** When drilling multiple related concepts, mix them so the learner has to decide *which* tool or principle applies, not just execute the same pattern repeatedly.
- **End with a gap log:** At the end of a drill, summarize in 3–5 bullet points: what held under pressure, what slipped, and one concrete follow-up drill for next session.
