# broke

Personal finance app for tracking investment portfolios (ETFs, stocks, bonds).
Client: one web app, also installed on the Home Screen of iPhone and iPad (PWA, no native app). Backend: dockerised server (TypeScript).

The current state is always in [docs/status.md](docs/status.md).

## Documents

Read the first three at the start of every session.

- [docs/status.md](docs/status.md): where we are, next action, what is expected from the user.
- [docs/plan.md](docs/plan.md): milestones and tasks, with the state of every task.
- [docs/plan-archive.md](docs/plan-archive.md): closed milestones moved out of plan.md. Do not read it at startup; open it only when history is needed.
- [docs/workflow.md](docs/workflow.md): how to work (tasks, questions, sub-agents, closing a milestone).
- [docs/concept.md](docs/concept.md): what to build. Read it before proposing features or technical choices.
- [docs/decisions.md](docs/decisions.md): decisions already taken on how to build it.
- [docs/architecture.md](docs/architecture.md): stack, repo layout, how the pieces fit.
- [docs/domain.md](docs/domain.md): entities, movements and the exact formula of every number.
- [docs/design.md](docs/design.md): look and screens.
- [docs/install.md](docs/install.md): install and upgrade guide for the user (Italian).

## How to work with the user

- **Language**: talk to the user in Italian, always. Documents in this repo are in English, except the milestone review notes and anything else written for the user to read, which are in Italian.
- **Interactive questions**: when in doubt or when a decision is the user's, use interactive questions (the `AskUserQuestion` tool), not lists of questions in free text.
- **Recommended answer**: every question has a recommended option, placed first and marked "(Consigliato)".
- **Pros and cons**: every answer option states its pros and cons explicitly.
- **No long reports**: tell the user only what really matters (decisions, blockers, differences from the concept, a milestone ready for review).
- **Review at the end of each milestone**: the user reviews the result by using it, not by reading code. A milestone is closed only when the user approves it.
- **Low-level technical choices**: make them yourself. The user is an experienced developer (C++, Rust, some TypeScript), so technical explanations are fine when one is needed.
- **Model**: all development is done by Opus, sub-agents included.
- **Git**: every feature (task) is developed on its own dedicated branch, never directly on the milestone branch or on `main`. Feature branches merge into the milestone branch when the task is done; the milestone branch merges into `main` only after the user approves the milestone. Commit and merge feature branches without asking. Details in [docs/workflow.md](docs/workflow.md).
