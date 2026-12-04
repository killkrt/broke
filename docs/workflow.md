# broke — Workflow

How development is carried out. Read together with [plan.md](plan.md) and [status.md](status.md).

## Roles

- **The user** owns the product: scope, behaviour, look. They review at the end of each milestone by using the result. They are an experienced C++ and Rust developer and can follow technical reasoning, but they do not want to be involved in low-level technical choices and they do not review code.
- **Opus** does everything else: architecture, implementation, tests, verification, documentation. All development, sub-agents included, runs on Opus.

Because nobody else reads the code, verification is Opus's job and cannot be skipped or assumed.

## Starting a session

1. Read `CLAUDE.md`, [status.md](status.md) and the current milestone in [plan.md](plan.md).
2. Read [concept.md](concept.md), [design.md](design.md), `domain.md` and `architecture.md` as far as the task needs them.
3. Continue from "Next action" in status.md.

## Starting a milestone

1. Check "Needs from the user" for the milestone. Ask for anything missing straight away; do not discover it mid-milestone.
2. Do the refinement task: rewrite the milestone's task list in plan.md at the level of detail of M1 (in [plan-archive.md](plan-archive.md)), using what the previous review changed.
3. Create the milestone branch `m<n>-<slug>` from `main`.

## Working a task

1. Create the feature branch `m<n>-t<k>-<slug>` from the milestone branch and mark the task `[~]` in plan.md.
2. Implement it with its tests, committing with the task ID as prefix (`M1-T6: ...`).
3. Verify it by running the real thing: the app in Docker for backend and web; for the installed app, WebKit at iPhone and iPad sizes and the iOS simulator where available. Passing tests alone are not verification of a user-facing feature.
4. Merge the feature branch into the milestone branch, delete it, mark the task `[x]`, update "Next action" in status.md.

A task is done when the behaviour works in the running app, tests cover it, the full check command passes, and no guardrail in plan.md is broken.

## Decisions and questions

| Kind of decision | What to do |
| --- | --- |
| Low-level technical (library, schema detail, code structure) | Decide. Log it in [decisions.md](decisions.md) only if a future session would otherwise wonder why. |
| Product behaviour, look, anything that changes or extends the concept | Ask the user. |
| The user's, but not blocking and easy to reverse | Take the most reasonable default, record it under "Assumptions to confirm" in status.md, raise it at the milestone review. |
| The user's, and blocking or costly to reverse | Ask now, and continue with tasks that do not depend on the answer. |

Questions to the user always use the interactive question tool, in Italian, with the recommended option first and marked "(Consigliato)", and explicit pros and cons on every option. Each question must be understandable on its own, without the surrounding conversation.

When an answer changes the concept, update concept.md in the same session.

## Sub-agents

Use a sub-agent when a fresh context or parallelism is worth more than the cost of briefing it:

- **Independent expected values for calculations.** A sub-agent that sees `docs/domain.md` but not the implementation computes the expected results for the golden examples. If code and fixture disagree, resolve it against the spec; never adjust a fixture to match the code.
- **Code review of the milestone diff**, with a fresh context, before the review. Scoped to keep it cheap: security and correctness of numbers on the diff of `apps/server` and `packages/domain` (plus web only where numbers are parsed or shown), at most 15 findings, each verified.

Milestone verification is not a sub-agent (decided by the user on 2026-11-29 to save tokens): the automated review scenario (`npm run e2e`, Playwright against the Docker image) covers the exit criteria, and the lead session checks by hand only what is new in the milestone. Keep screenshots to the few views that changed; read them only when needed.

- **Parallel implementation** of tasks with disjoint files once the API contract for the slice is fixed, for example an endpoint and the screen that uses it. Each in its own worktree.
- **Research with several independent threads**, such as the price source comparison.

Do not use one for small tasks, for tasks that touch the same files, or for work that depends on context built up in the session.

A brief is self-contained: goal, relevant files, constraints, what done looks like, what to return. The lead session checks the result before marking a task done, and is the only one that edits plan.md and status.md.

## Closing a milestone

1. All tasks `[x]`, exit criteria checked one by one.
2. Run the review scenario (`npm run e2e`) and the code review sub-agent; check the new features by hand; fix what is found.
3. Write the review note `docs/reviews/M<n>.md` in Italian, using the format below.
4. Tell the user the milestone is ready, pointing to the note, and ask the pending decisions interactively.
5. Turn the user's feedback into tasks in the same milestone and repeat from step 1. Requests that are new scope go to a later milestone, with the user's agreement.
6. On approval: merge the milestone branch into `main`, tag `m<n>`, record the outcome in status.md, clear the confirmed assumptions, move the milestone's section from plan.md to [plan-archive.md](plan-archive.md).

### Review note format

Italian, at most about 40 lines. Its reader is the user arriving cold, possibly days later.

```markdown
# M<n> — <titolo>: revisione

## Cosa puoi fare ora
(at most 5 points, in product terms)

## Come provarlo
(how to start it, then a checklist of things to try)

## Differenze dal piano o dal concept
(only real ones; "Nessuna" is a valid answer)

## Limiti noti

## Decisioni che ti chiedo
(asked interactively; listed here for the record)
```

Leave out lists of changed files, test counts, and descriptions of how things were implemented, unless something is failing or the user asks.

## Reporting to the user

- Italian, short, only what the user needs to act on or know: a decision, a blocker, a deviation from the concept, a milestone ready for review.
- No progress narration between milestones. status.md is where progress is visible.
- Report failures as plainly as successes.

## Git

- **Every feature has its own branch.** One task is one feature branch, `m<n>-t<k>-<slug>`, branched from the milestone branch. Nothing is committed directly on the milestone branch or on `main`, except merges. Fixes that come out of a milestone review are tasks too and get their own branches.
- A feature branch merges into the milestone branch only when its task meets the definition of done, with a merge commit so the feature stays visible in history.
- The milestone branch `m<n>-<slug>` is the integration branch. `main` only moves when the user approves the milestone.
- Tasks run in parallel by sub-agents each use their own feature branch in their own worktree.
- Do not push to a remote or rewrite history without being asked. When pushing, push the same refs to both `gitea` and `github` (D37); never bypass the pre-push hook (`--no-verify`): if it stops a push, tell the user what it found.
- Commits use `noreply@noreply.com` (the repo's `user.email`); the hook refuses any other email.

## Documents

- Documents are in English, `CLAUDE.md` and `concept.md` included. The review notes and anything else written for the user to read are in Italian, as is all conversation with the user.
- Keep the documents listed in `CLAUDE.md` current. Do not create other planning or analysis documents.
