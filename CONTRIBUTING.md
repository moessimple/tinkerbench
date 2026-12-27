# Contributing

Everyone works the same way here, with or without an agent. The agent commands below are for Claude Code. Without it, follow the same steps by hand.

## From idea to merge

| Step | Who decides | With Claude Code | Result |
| --- | --- | --- | --- |
| 1. Specify | Developer | `/write-spec <idea>` | A task issue with acceptance criteria |
| 2. Clarify | Whoever knows the answer | `/write-spec <issue number>` | No open questions left in the issue |
| 3. Build | Agent or developer | `/deliver-issue <issue number>` | A tested, reviewed draft pull request |
| 4. Review | Another developer, if there is one | "agent review" workflow, optional | Findings fixed or listed |
| 5. Merge | Developer | | |

An issue is ready to build when its criteria can be checked and it has no open questions. Assign yourself before you start, so that nobody builds it twice.

Skip steps 1 and 2 for a typo, a dependency bump, or another change whose result is unambiguous.

## Unclear requirements

Ask in the issue, not in a private chat. Name the person who can answer and suggest an answer, so that "yes" is enough. Put the answer into the acceptance criteria and remove the question.

## Shared knowledge

Knowledge grows with the work. Add an entry when a task brings it up, in the same pull request, and keep each fact in one place.

| Question | Place |
| --- | --- |
| Who is the product for, and what are its principles? | [PRODUCT.md](PRODUCT.md) |
| What does this word mean here? | [GLOSSARY.md](GLOSSARY.md) |
| Why is it built this way? | [docs/adr](docs/adr) |
| How do we write code in this area? | [.ai/rules](.ai/rules/index.md) |
| How do we work as a team? | [.ai/guidelines/team.md](.ai/guidelines/team.md), built into `CLAUDE.md` by `php artisan boost:update` |
| What does it look like? | [DESIGN.md](DESIGN.md) |

When an agent makes the same kind of mistake twice, change what let it happen: add a test or a lint rule if a machine can check it, otherwise a rule in `.ai/rules`. Remove rules that no longer change anything.

## The agent review workflow

It needs the repository secret `ANTHROPIC_API_KEY`. Start it under Actions, "agent review", from `main`, with the pull request number. It reads the pull request and posts its report as a comment. Why it is limited to that: [ADR 1](docs/adr/0001-agent-review-is-read-only-and-started-by-hand.md).
