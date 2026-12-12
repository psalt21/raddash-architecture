# 03 · Work-session tracking

RadDash reports three numbers per ticket: **bot active**, **human review**, and **queue / wait**.

- **Bot sessions** are heartbeat-based. Each heartbeat credits at most 5 minutes since the last one, so a silent agent doesn't accrue time. An abandoned session closes at last heartbeat + 5 min, never back-filled.
- **Human activity** windows (edits 5 min, Prove-It viewing 2 min, review sessions 10 min) are unioned, so watching the video while editing counts once.
- **Queue / wait** is lead time minus the union of all active windows. It never goes negative and never double-counts.
- `session-rules.ts` shows how the API refuses a bad session open with one plain sentence an agent can act on.

9 tests in `work-sessions.test.ts`.
