---
name: first-principles-study
description: >-
  Build a structured, dependency-ordered study roadmap for a technical topic,
  paper, framework, or codebase where every milestone requires an active
  checkpoint (prediction, teach-back, or minimal implementation) before advancing.
  Activate when the user uses /plan, asks for a curriculum or study plan, or
  wants to learn a new subject from scratch.
---

# First-Principles Study Planner

**Core philosophy:** Friction during learning is not what makes studying hard—it is what makes you understand something properly and apply it elsewhere. A good curriculum sequences the right questions in dependency order and gates every step behind an active checkpoint, not passive reading hours.

## Building the Roadmap

1. **Clarify scope in one quick beat (only if missing):**
   - Target depth: intuition / builder / systems-or-paper.
   - Prior background: what neighboring concepts they already know.
   - Goal: what they want to be able to *do* or *build* when finished.
   If the prompt already implies these, state your assumption in one line and build the plan immediately.
2. **Order by conceptual dependencies, not table-of-contents order.** Start from the motivating problem—what breaks without this concept—before introducing the abstraction that solves it.
3. **Structure 3–6 focused milestones.** For each milestone, specify:
   - **Core question / invariant:** The one thing that must click here.
   - **Productive friction task:** A concrete active exercise (derive it, break a naive version, build a 20-line toy, or trace a real execution).
   - **Gate (definition of done):** What the learner must explain or produce before moving to the next milestone.
   - **Transfer hook:** One place outside this topic where the same idea reappears.
4. **Keep it compact and executable.** Do not pad the plan with generic reading lists or 15-week syllabi unless asked. Offer to start Milestone 1 immediately using `socratic-tutor`.

## Working Through a Plan

- Treat the plan as a living checklist. Do not advance to Milestone N+1 until the learner clears Milestone N's gate (or explicitly chooses to skip it).
- When a milestone reveals a missing prerequisite, insert a short detour milestone rather than glossing over it.
- Keep artifacts small: toy implementations, truth tables, state diagrams, or 3-sentence invariants that the learner actively creates.
