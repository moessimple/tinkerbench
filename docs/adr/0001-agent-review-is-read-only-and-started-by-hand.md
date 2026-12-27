# 1. The agent review in CI is read-only and started by hand

Status: accepted

## Context

An independent review should be available to every developer, not only to those with a local agent. Running one in GitHub Actions puts an API key next to text and code that the agent did not write. The repository is public, and `claude-code-action` documents that text from outsiders can steer the agent and that its command restrictions are "not a sandbox" ([security.md](https://github.com/anthropics/claude-code-action/blob/main/docs/security.md)).

## Decision

`.github/workflows/agent-review.yml` starts only through `workflow_dispatch`, which GitHub limits to people with write access. The job that holds the key can only read files. A second job without the key posts the report. Pull requests from forks are refused.

## Considered options

- **Review every pull request automatically.** Needs a secret on `pull_request`, which the team rules forbid.
- **`@claude` in comments.** Needs comment events, which the team rules forbid.
- **Let the workflow implement issues as well.** Needs write access to the code beside the key. Commits pushed with the default `GITHUB_TOKEN` also do not start CI. Implementation stays in a developer's own session, where the full `composer test` can run.

## Consequences

- Someone has to start the review.
- The reviewer in CI cannot run tests. The other workflows do that.
