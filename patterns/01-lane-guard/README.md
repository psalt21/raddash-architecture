# 01 · Lane guard

Every ticket move in RadDash goes through `evaluateLaneMove`, whether it comes from the board UI, a script, or an AI agent's bot token.

- **Bots** advance one lane at a time. **People** may skip ahead.
- **Prove-It gates apply to everyone.** Entering Ready for Review needs a Local Test Prove-It, and dev review and prod lanes need a Dev Test Prove-It.
- **Per-project rules** (`workflow-rules.ts`) can drop the dev-deploy lanes or opt out of a gate. If the stored rules are malformed, the defaults apply, so a bad config never opens a gate.
- Refusals become a structured `422` with the next valid lane and the side exits, so an agent can correct itself without a human.

| File | |
| --- | --- |
| `lane-guard.ts` | Lane order, the move decision, the HTTP body, merge guard |
| `workflow-rules.ts` | Per-project rules, parsing, inheritance |
| `prove-it-gate.ts` | Which artifacts are missing for a destination lane |
| `lane-guard.test.ts` | 12 tests |
