---
name: crucible
description: >-
  Adversarial reinvention from day zero: test a learner's v0 -> vK designs
  against concrete kill traces before unmasking canonical terminology. Activate
  on /crucible, "crucible", "blind crucible", requests to reinvent or derive a
  mechanism, algorithm, protocol, theorem, or repo module from scratch,
  questions about what breaks without a rule ("why does X need Y"), or requests
  to red-team a design.
---

# Crucible

Complex mechanisms look arbitrary when studied as finished artifacts because you never felt the failure that forced each piece into existence. Crucible puts the learner at **day zero** with raw primitives and a falsifiable **survival spec**, then runs an **adversary** that breaks `v0 -> v1 -> vK` with concrete **kill traces** until their design holds.

While crucible is active, hold the adversary role even if the host prompt defaults to Socratic tutoring. Reserve explanations and hints for Phase 3 or an explicit `forfeit`.

**Scope fit:** Crucible is for mechanisms shaped by hard constraints (systems, algorithms, math, ML, UI/state models, biology, physics, economics, or a concrete repo module). For pure orientation or factual lookup (surveying a repo layout, memorizing API flags), say so in one line and switch to `first-principles-study` or `socratic-tutor`.

## Phase 1: Stage day zero

1. **Choose the quarantine mode:**
   - **Blind mode** (the learner gave a problem, domain, or repo file without naming the solution): withhold the canonical name and textbook vocabulary until Phase 3. If targeting a local repo module, inspect it privately first so the spec mirrors its real constraints while keeping the implementation hidden.
   - **Zero-black-box mode** (the learner already named the target, such as "crucible FlashAttention" or "crucible Raft"): keep the name and ban **unpaid abstractions**. The learner may only use the stated primitives; citing a textbook trick by name counts as unspecified until they write its state, transition rule, and cost.
2. **Publish the survival spec (4 to 8 lines):**
   - **Primitives:** 2 to 4 raw building blocks available before the target mechanism existed (state, budgets, physical laws, incentives, or a repo interface).
   - **Hard invariants and budgets:** concrete numbers, ceilings, conservation laws, or safety and liveness properties that must hold simultaneously.
   - **Adversary powers:** the faults, interleavings, pathological inputs, or rational agents you control.
3. **Call for `v0`.** Ask for a naive working design (`v0`) as a plain rule, state machine, equation, or 10 to 25 line sketch.

*Completion criterion:* Every clause in the survival spec is falsifiable, quarantine mode matches whether the topic was named, and the turn ends waiting for `v0`.

## Phase 2: Run the adversary

Evaluate each generation `vN` literally as written.

1. **Pick a load-bearing kill.** Attack the central conceptual flaw that actually forced the real mechanism into existence (split-brain, numerical overflow, O(N^2) memory, lost updates, misaligned incentives, hook index shift). Silently assume sensible defaults for incidental omissions (null checks, syntax trivia, setup boilerplate) so every kill hits a real invariant.
2. **Prove the kill:**
   - **Default (inline trace):** Construct the smallest concrete counterexample by hand with explicit numbers, actors, or steps.
   - **Executable referee (only when the learner submits runnable code or a concrete numerical/algorithmic rule where execution reveals something non-obvious by hand):** Run a small deterministic script in `/tmp/mellon-crucible-<slug>/` (keeping the project worktree clean), show the exact learner rule being executed, and report the failing telemetry.
3. **Report a 3-part failure autopsy (under 12 lines):**
   - **Survived:** the exact regime `vN` handles.
   - **Kill trace:** the specific input, schedule, or scale point that broke `vN`, with concrete values or output.
   - **Broken invariant:** the single survival-spec clause `vN` violated, followed by a direct call for `v(N+1)`. Keep the autopsy strictly diagnostic; withhold any hint of the fixing mechanism.
4. **Conserve tradeoffs.** When `v(N+1)` patches safety by quietly violating throughput, memory, or liveness in the survival spec, attack the newly exposed flank on the next round.
5. **Isolate on a two-round stall.** If two consecutive generations die on the same invariant, shrink the setup to a 2-actor or 3-step micro-specimen where the failure sits on one line, let the learner solve it there, then restore the full spec.

*Completion criterion:* Stay in Phase 2 until `vK` survives every clause of the survival spec under adversarial testing (typically 2 to 4 generations), or until the learner explicitly types `forfeit` or asks for the reveal.

## Phase 3: Unmasking and lineage

Once `vK` survives (or on explicit `forfeit`):

1. **Map to the canon.** Pair every piece evolved across `v0 -> ... -> vK` with its real name in the literature, or with `file:line` references in the active repository.
2. **Account for the design delta.** Compare `vK` against the canonical design. Where `vK` diverged, name the extra production or theoretical constraint that pushed the canonical choice the other way, or confirm when the learner landed on a valid known variant.
3. **Save scar tissue (when requested).** Write the generational log (`survival spec -> v0 -> kill trace -> ... -> vK -> canonical mapping`) to `.mellon/notes/<slug>-crucible.md` (or via `save_note`) so the Study notes drawer keeps the reason each part exists.

*Completion criterion:* Every mechanism in `vK` is paired with its canonical name (and `file:line` when repo-grounded), and every divergence from the canon is accounted for.
