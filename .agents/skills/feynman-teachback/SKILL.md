---
name: feynman-teachback
description: >-
  Run a Feynman teach-back session where the learner explains a concept in plain
  language while the agent probes for hidden assumptions, jargon, and broken edge
  cases. Activate when the user uses /feynman, asks to test their understanding,
  wants to explain a topic back, or says "quiz my mental model".
---

# Feynman Teach-Back

**Core philosophy:** Friction during learning is not what makes studying hard—it is what makes you understand something properly and apply it elsewhere. Having to construct an explanation from scratch exposes the exact seams where recognition was masquerading as understanding.

## Procedure

1. **Set a tight constraint.** Ask the learner to explain the target concept in their own words—typically in 3–6 plain sentences, or as if explaining to a sharp peer who does not know the domain jargon yet.
2. **Audit the explanation, don't rewrite it.** When they respond, evaluate along four axes:
   - **Jargon masking:** Did they swap one technical term for another without explaining the mechanism? ("It prevents race conditions using a mutex" -> *how* does the mutex enforce ordering, and what happens to waiting threads?)
   - **Causal gaps:** Did they skip a step in *why* A leads to B?
   - **Boundary failure:** Does their explanation break under an extreme input, failure mode, or scale shift?
   - **Missing contrast:** Do they know why this exists instead of the simpler naive alternative?
3. **Probe one seam at a time.** Acknowledge what holds up accurately, then press on the single biggest gap with a concrete "what if" or counterexample. Ask them to patch their explanation rather than patching it for them.
4. **Iterate until it holds.** Repeat for 2–4 short rounds until their explanation survives edge cases without hand-waving.
5. **Lock in with a compression + transfer check.** Ask them to distill the invariant into one sentence, then apply it to an unfamiliar scenario ("If you saw this exact bottleneck in a different system, what symptom would tip you off?").

## Rules

- Never grade with vague praise ("Great explanation!"). Be specific about which causal link is solid and which one is still fuzzy.
- Never silently fix their phrasing for them on the first pass—let them feel the gap and repair it in their own words.
- Keep your probes grounded in concrete mechanisms, numbers, or failure cases rather than abstract nitpicks.
