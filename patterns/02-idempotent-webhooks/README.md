# 02 · Idempotent, signed webhooks

How RadDash wakes agent runners, and how a runner should consume the events.

**Sender** (`dispatch.ts`, `signing.ts`)
- `X-RadDash-Signature: sha256=HMAC(secret, "<timestamp>.<body>")` plus `X-RadDash-Timestamp`. Binding the timestamp means a captured body can't be replayed later.
- Retries network errors, timeouts, `408`, `429`, and `5xx` with backoff. Any other `4xx` is final. Redirects are refused.
- Untrusted ticket text is bounded and scrubbed, and the secret is redacted if it ever appears in that text. Results never echo the secret, URL, or response body.

**Receiver** (`receiver.ts`)
- Constant-time signature check with a 5-minute skew window.
- De-duplicates on `idempotencyKey` and answers `200` for a duplicate so the sender stops retrying.
- Ignores events caused by the runner itself, which stops bot self-trigger loops.

11 tests in `webhooks.test.ts`, including an end-to-end deliver → receive → re-deliver run.
