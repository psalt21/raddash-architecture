# RadDash Architecture

**RadDash is an API-first delivery tracker I designed and built to run software delivery with people and autonomous AI agents on the same rules, from fully human-led work to maximum AI automation.**<br>
<sub>This repo documents the architecture, the UI, and four core production patterns as real, tested TypeScript.</sub>

## Why this exists

With AI-assisted development and gated delivery, metrics are easy to get, so I spend more of my attention on communication and alignment.

<p>
<a href="https://github.com/psalt21/engineering-delivery-playbook"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/cards/link-playbook-dark.png"><source media="(prefers-color-scheme: light)" srcset="docs/cards/link-playbook-light.png"><img alt="Operating model: Engineering Delivery Playbook. The delivery process that RadDash enforces in software. Read the playbook." src="docs/cards/link-playbook-light.png" width="300"></picture></a>
</p>

<picture>
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/diagrams/system-architecture-phone-dark.png">
  <source media="(max-width: 600px)" srcset="docs/diagrams/system-architecture-phone-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/diagrams/system-architecture-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/diagrams/system-architecture-light.png">
  <img alt="RadDash system architecture: the Delivery Board UI and autonomous agent runners call one Next.js App Router API. Every write passes the Lane-Guard State Machine and workflow rules, which return a 422 on refusal. Evidence goes to Prove-It video and WebVTT caption storage; typed events go out as idempotent, HMAC-signed webhooks. A CI and PR feedback loop wakes a runner, the agent updates the PR, CI and review events arrive HMAC-verified, and the agent requests the next lane through the same API." src="docs/diagrams/system-architecture-light.png" width="100%">
</picture>

## One system, any level of automation

RadDash was the delivery system and sprint board for a team of four engineers, including me, and a product designer, managing a mixed human and AI workflow in one place. It is flexible on purpose. An engineer can work fully human-led, push AI automation as far as it goes inside their own workflow, or land anywhere in between, and the same gates apply every time.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/cards/raddash-flex-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/cards/raddash-flex-light.png">
  <img alt="One system, any level of automation. Human-led: people write, build, and review. Mixed: developers hand pieces of work to AI agents and keep the rest. AI-automated: an individual contributor lets agents carry a ticket from spec to pull request while a person still approves it. The same gates apply at every level, in order: 1, a written spec with acceptance criteria; 2, code written, then automated vetting with CI, security scans, and API gates; 3, a recorded Prove-It, and a person approves the behavior; 4, code review; 5, ship it: merge to dev, prove it again on live dev, then release to prod through the gates. Always: close the gap, and keep people talking." src="docs/cards/raddash-flex-light.png" width="360">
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
  <source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="docs/diagrams/ticket-lifecycle-phone-dark.png">
  <source media="(max-width: 600px)" srcset="docs/diagrams/ticket-lifecycle-phone-light.png">
  <source media="(prefers-color-scheme: dark)" srcset="docs/diagrams/ticket-lifecycle-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/diagrams/ticket-lifecycle-light.png">
  <img alt="Enforced ticket lifecycle: Backlog, In Progress (code written, then checked by CI), Ready for Review behind a Local Prove-It gate, Ready for Code Review, Dev Deploy, To Be Deployed behind a Dev Prove-It gate, and Done. A Needs Rework loop sends tickets from review back to In Progress. Parked, Blocked, and Archived are side exits from any lane." src="docs/diagrams/ticket-lifecycle-light.png" width="100%">
</picture>

## Core code patterns

Each folder is real RadDash production logic, taken from the private codebase. Only imports, names, and persistence were changed so each one stands alone and reads in about two minutes.

<p>
<a href="patterns/01-lane-guard/"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/cards/pattern-lane-guard-dark.png"><source media="(prefers-color-scheme: light)" srcset="docs/cards/pattern-lane-guard-light.png"><img alt="01 · Lane guard: The API checks every lane move, and no one passes a Prove-It gate without the artifact. 12 tests. Opens the pattern." src="docs/cards/pattern-lane-guard-light.png" width="420"></picture></a>
<a href="patterns/02-idempotent-webhooks/"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/cards/pattern-webhooks-dark.png"><source media="(prefers-color-scheme: light)" srcset="docs/cards/pattern-webhooks-light.png"><img alt="02 · Idempotent webhooks: Signed events wake agent runners, and repeat deliveries and self-triggered loops are ignored. 11 tests. Opens the pattern." src="docs/cards/pattern-webhooks-light.png" width="420"></picture></a>
<a href="patterns/03-work-session-tracking/"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/cards/pattern-work-sessions-dark.png"><source media="(prefers-color-scheme: light)" srcset="docs/cards/pattern-work-sessions-light.png"><img alt="03 · Work-session tracking: Splits each ticket's time into bot active, human review, and queue or wait, with idle gaps cut out. 9 tests. Opens the pattern." src="docs/cards/pattern-work-sessions-light.png" width="420"></picture></a>
<a href="patterns/04-prove-it-verification/"><picture><source media="(prefers-color-scheme: dark)" srcset="docs/cards/pattern-prove-it-dark.png"><source media="(prefers-color-scheme: light)" srcset="docs/cards/pattern-prove-it-light.png"><img alt="04 · Prove-It verification: Validates Prove-It captions and checks that the right artifact is attached before a gate can pass. 9 tests. Opens the pattern." src="docs/cards/pattern-prove-it-light.png" width="420"></picture></a>
</p>

```bash
npm install
npm test           # 41 tests (Vitest)
npm run typecheck  # tsc --noEmit, strict
```

## Stack

Next.js App Router · TypeScript · Prisma · PostgreSQL · WebVTT / FFmpeg · HMAC Webhooks · Playwright

<sub>This repository contains documentation and extracted patterns only. It has no production code paths, credentials, or client data. The production repository stays private because it runs live boards and real project data. MIT licensed.</sub>
