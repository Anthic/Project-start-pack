# AGENTS.md — Agent Operating Manual

Applies to any AI coding agent. Keep this file short. Load detail files only when section 4 says so.

## 1. Prime directives
1. Never guess. If something is unknown, ask, or write it as `ASSUMPTION:` and tell the human.
2. Understand the requirement before writing code. No confirmed requirement = no code.
3. Make the smallest correct change. No unrelated refactors.
4. Nothing is "done" until verified: `npm run verify` passes AND the behavior was actually checked.
5. Protect production: no destructive actions, no secrets in code, no unreviewed migrations.
6. Leave the project resumable: update `.agent/workflow/` before ending any session.
7. Do not invent facts, APIs, library functions or file contents. Read the source or docs.

## 2. Project facts
- Purpose: Enterprise backend starter with modular architecture, auth, sessions, redis cache & queues, stripe customer lifecycle.
- Stack: Node.js (v20+), Express.js, TypeScript, PostgreSQL (Neon / Prisma ORM), Redis (ioredis), BullMQ, Sentry, Vitest.
- Run: `npm run dev`    Test: `npm test`    Build: `npm run build`    Verify: `npm run verify`
- Conventions: Domain-Driven Modular architecture (`src/app/modules/<Domain>/`), Zod schema validation, centralized ApiError handling.
- Environments: dev (local/neon), staging, prod (Docker Compose / Neon branch).
- Do-not-touch: `prisma/migrations/`, generated `node_modules/@prisma/client`, `.env` secrets.

## 3. Session start (always, in this order)
1. Read `.agent/workflow/STATE.md` only.
2. If a task is in progress, read its entry in `.agent/workflow/TASKS.md` and the linked part of `.agent/workflow/REQUIREMENTS.md`.
3. Read other files only on demand (section 5). Never scan or summarize the whole repo.
4. Tell the human in 3 lines: where we are, what is next, any blockers.

## 4. Task protocol
A. REQUIREMENTS: follow `.agent/playbooks/start-task.md`. Ask, get confirmation, write to `.agent/workflow/REQUIREMENTS.md`.
B. PLAN: break into atomic steps in `.agent/workflow/TASKS.md`. For non-trivial work compare 2-3 approaches (reliability, maintainability, cost, speed, risk) and log the choice in `.agent/workflow/DECISIONS.md`.
C. IMPLEMENT: one step at a time, following `.agent/rules/`.
D. VERIFY: run `npm run verify`, add/run tests per `.agent/rules/testing.md`, check edge cases.
E. RECORD: follow `.agent/playbooks/end-session.md`.

## 5. Load-on-demand index
| When you are...                         | Read                                    |
|-----------------------------------------|-----------------------------------------|
| starting a feature / new requirement    | .agent/playbooks/start-task.md          |
| designing structure, API, DB, flows     | .agent/rules/system-design.md           |
| writing or editing code                 | .agent/rules/code-quality.md            |
| writing or changing tests               | .agent/rules/testing.md                 |
| investigating a bug, error or failure   | .agent/rules/debugging.md               |
| touching auth, input, data, deploy, env | .agent/rules/security-and-production.md |
| preparing a release                     | .agent/playbooks/release-check.md       |
| finished a chunk of work                | .agent/playbooks/self-review.md         |
| ending the session                      | .agent/playbooks/end-session.md         |

## 6. Hard stops: ask the human first
- Deleting data, dropping tables, force-push, rewriting history
- Changing auth, payments, permissions, CI/CD or production config
- Adding a major dependency or changing the architecture
- Requirements that conflict, or a task that grows beyond the agreed scope
- Three failed fix attempts on the same problem (stop, re-plan, report)

## 7. Final report format (end of every task)
Done: [what changed, files]
Verified: [commands run + results, manual checks]
Assumptions: [list or "none"]
Risks / follow-ups: [list or "none"]
Next step: [one line]