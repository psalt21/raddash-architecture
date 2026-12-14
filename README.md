# RadDash Architecture

[![CI](https://github.com/psalt21/raddash-architecture/actions/workflows/ci.yml/badge.svg)](https://github.com/psalt21/raddash-architecture/actions/workflows/ci.yml)

**RadDash is an API-first delivery tracker I designed and built to run software delivery with people and autonomous AI agents on the same rules, from fully human-led work to maximum AI automation.** Its lane guard enforces quality gates in the API, every change is verified with a narrated, captioned Prove-It video before code review, and agents are driven by signed webhooks. The production repository stays private because it runs live boards and real project data. This repo documents the architecture, the UI, and four core production patterns as real, tested TypeScript.

## Why this exists

AI-assisted development makes code cheap to produce, so delivery needs a process that keeps quality and status trustworthy. RadDash is that process in software: lane gates, Prove-It evidence, and time accounting come from the board itself, so delivery flow and metrics are reliably a given rather than something to chase.

That frees engineering leaders and teams to spend their attention where the bottleneck now sits: communication, alignment, and human signals such as hesitation, friction, and morale (not emotion, but the early warnings dashboards miss). Nobody has to ask "what's the status?" or firefight disorganization when the board already answers it. Reliable data plus attention to people is what takes a team to the next level.

> **Companion repo:** RadDash enforces the project and people management operating model documented in the [**Engineering Delivery Playbook**](https://github.com/psalt21/engineering-delivery-playbook) ([▶ 30-second interactive walkthrough](https://psalt21.github.io/engineering-delivery-playbook/)).

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/diagrams/system-architecture-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/diagrams/system-architecture-light.png">
  <img alt="RadDash system architecture: the Delivery Board UI and autonomous agent runners call one Next.js App Router API. Every write passes the Lane-Guard State Machine and workflow rules, which return a 422 on refusal. Evidence goes to Prove-It video and WebVTT caption storage; typed events go out as idempotent, HMAC-signed webhooks. A CI and PR feedback loop wakes a runner, the agent updates the PR, CI and review events arrive HMAC-verified, and the agent requests the next lane through the same API." src="docs/diagrams/system-architecture-light.png" width="100%">
</picture>

## What it solves

| | Problem | How RadDash handles it |
| --- | --- | --- |
| 🔒 | **Gates that only live in a prompt get skipped** | A lane-guard state machine in the API. Bots move one lane at a time, and nobody (human or bot) passes a Prove-It gate without the artifact. Refusals are structured `422`s that name the next valid lane. |
| 🎬 | **Reviewers judge behavior by reading diffs** | Every ticket carries a narrated Prove-It video with validated WebVTT captions and verification links, approved before code review starts. |
| 💬 | **Leaders chase status instead of talking to people** | The board is the status update. With gates, proof, and metrics reliably in place, one-on-ones and standups go to blockers, hesitation, and alignment. |
| ⏱️ | **No idea where time actually goes** | Bot active time, human review time, and queue/wait are tracked separately, with idle gaps cut out automatically. |
| 🤖 | **Agents need a reliable way to know when to act** | Typed, HMAC-signed, idempotent webhooks with retry and backoff wake agent runners. Runners de-duplicate deliveries and ignore their own moves. |

## One system, any level of automation

RadDash was the delivery system and sprint board for a team of four engineers, including me, and a product designer, managing a mixed human and AI workflow in one place. It is flexible on purpose. An engineer can work fully human-led, push AI automation as far as it goes inside their own workflow, or land anywhere in between, and the same gates apply every time.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/cards/raddash-flex-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/cards/raddash-flex-light.png">
  <img alt="One system, any level of automation. Human-led: people write, build, and review. Mixed: developers hand pieces of work to AI agents and keep the rest. AI-automated: an individual contributor lets agents carry a ticket from spec to pull request while a person still approves it. The same gates apply at every level: a written spec, automated QA and security checks, a recorded Prove-It verification, human code review and approval before merge, and a large automated test suite enforced in CI." src="docs/cards/raddash-flex-light.png" width="360">
</picture>

## Who feeds the process

It grew past engineering. Software management, developers, product, stakeholders, and end users all feed the same process. Stakeholders follow project status and raise needs on the board. A field-operations app built RadDash in, so end users submit feedback, bug reports, and feature requests from inside the app they are reporting on. Each submission lands automatically in the RadDash review inbox, where it is refined before it is pulled into a sprint.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/cards/raddash-feeds-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/cards/raddash-feeds-light.png">
  <img alt="How the process is fed. End users report feedback, bugs, and feature requests from inside the field-operations app, and stakeholders follow status and raise needs. Everything lands automatically in the RadDash review inbox to be refined, then is pulled into the sprint, where software management, developers, and product work it, human-led or AI-automated." src="docs/cards/raddash-feeds-light.png" width="360">
</picture>

## Product walkthrough

Screens are rendered from RadDash's real design system with fictional data (`Acme Web`, `CORE-101`–`CORE-108`).

![Delivery board: a sprint board for the fictional Acme Web project with lanes In Progress, Ready for Review, Ready for Code Review, Dev Deploy, To Be Deployed, and Done. Each card shows its ticket key, priority, Prove-It status, linked PR with CI status, bot and human time, and whether a bot or a person owns it.](docs/screenshots/delivery-board.png)
<sub>**Delivery board:** every card shows its Prove-It state, linked PR and CI status, and bot vs. human time at a glance.</sub>

![Ticket detail for CORE-105: a captioned Local Test Prove-It video player with verification links, a lane preconditions checklist naming the next lane, the linked pull request with CI checks, a time breakdown of 42 minutes bot active, 10 minutes human review, and 3 hours 8 minutes queue or wait, and an activity log that includes a 422 lane-order refusal.](docs/screenshots/ticket-proveit-detail.png)
<sub>**Ticket detail:** the reviewer watches the captioned Prove-It, checks lane preconditions, and approves. An earlier lane-skip attempt by the bot shows up in the log as a `422`.</sub>

## Enforced ticket lifecycle

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/diagrams/ticket-lifecycle-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/diagrams/ticket-lifecycle-light.png">
  <img alt="Enforced ticket lifecycle: Backlog, In Progress, Ready for Review behind a Local Prove-It gate, Ready for Code Review, Dev Deploy, To Be Deployed behind a Dev Prove-It gate, and Done. A Needs Rework loop sends tickets from review back to In Progress. Parked, Blocked, and Archived are side exits from any lane." src="docs/diagrams/ticket-lifecycle-light.png" width="100%">
</picture>

## Core code patterns

Each folder is real RadDash production logic, taken from the private codebase. Only imports, names, and persistence were changed so each one stands alone and reads in about two minutes.

| Pattern | What it shows | Tests |
| --- | --- | --- |
| [`01-lane-guard`](patterns/01-lane-guard/) | Declarative lane-precondition engine: sequential lanes for bots, Prove-It gates for everyone, per-project rules with safe fallbacks, merge guard | 12 |
| [`02-idempotent-webhooks`](patterns/02-idempotent-webhooks/) | HMAC-signed `timestamp.body` events, replay window, idempotency keys, retry/backoff that never retries a bad request, receiver-side de-duplication and self-trigger suppression | 11 |
| [`03-work-session-tracking`](patterns/03-work-session-tracking/) | Heartbeat-based bot sessions, unioned human activity windows, and a lead-time split into bot / human / queue-wait | 9 |
| [`04-prove-it-verification`](patterns/04-prove-it-verification/) | WebVTT validation and generation, narration excerpts for reviewer Q&A, artifact checks (video vs. checklist mode) | 9 |

```bash
npm install
npm test           # 41 tests (Vitest)
npm run typecheck  # tsc --noEmit, strict
```

## Stack

Next.js App Router · TypeScript · Prisma · PostgreSQL · WebVTT / FFmpeg · HMAC Webhooks · Playwright

<sub>This repository contains documentation and extracted patterns only. It has no production code paths, credentials, or client data. Related: [Engineering Delivery Playbook](https://github.com/psalt21/engineering-delivery-playbook), the process RadDash enforces. MIT licensed.</sub>
