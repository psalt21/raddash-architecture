# 04 · Prove-It verification

A Prove-It is a short narrated screen recording that shows the change working. It gets approved before anyone reads the diff.

- `captions.ts` validates uploaded WebVTT (BOM, CRLF, header, cue timing, end ≥ start, size cap), builds captions from narration segments with escaping, and pulls the narration around the moment a reviewer paused on. That excerpt goes to an agent as data, not instructions, when the reviewer asks a question.
- `artifacts.ts` decides whether a gate is met. A Prove-It counts only if the file really is a video with the stage flag set. Checklist-mode products need a fully passed checklist, and neither artifact type substitutes for the other. Cue text is stripped from list payloads, and verification links are limited to http(s).

9 tests in `prove-it.test.ts`.
