# Help build agent-team

Thanks for having a look. Bug reports, ideas and pull requests are all welcome. For anything bigger than a fix, open an issue first, so that we can agree on it before you do the work.

## Run it from your copy

```sh
git clone https://github.com/DiegoZertuche/agent-team.git
cd agent-team
npm install      # only for the type check. The program itself needs no packages
npm test
npm run types
```

Node runs the TypeScript files as they are, so there is no build step.

- The end-to-end test runs the real command, board, worktrees and hooks with scripted agents. It costs nothing, and is skipped if `openboard` is not installed.
- The tests of the office page need Google Chrome, and are skipped without it.
- **If a team of yours is running,** work in another copy of the repo. Its agents read their instructions, and call the command, from the folder that you installed.

## Where things are

| | |
| --- | --- |
| `src/core` | the team, briefs, rules and limits, and the runner that decides who wakes |
| `src/connectors` | what plugs into the core: `messages/` and `engine/` |
| `src/guardrails` | the hooks and deny rules for Claude Code |
| `src/office` | the page that shows your teams |
| `playbook` | what the agents are told. Plain text, with a page for each role |
| `docs/pictures` | makes the pictures: `node docs/pictures/make.ts` |

## Two rules

1. **The core never names a product.** It knows about messages and an engine, not about Openboard or T3. A test checks this.
2. **A change comes with a test that failed before it.**

One more thing about the playbook: it says what the team needs, and leaves how to work to the agents. Before you add a rule, have a run at hand where it was missing.

## Good places to start

- **Slack for the talk.** Four functions make a message service: see `Messages` in `src/core/types.ts`, and `src/connectors/messages/fake.ts` for the shortest one.
- **Claude Code without T3.** Four functions make an engine: see `Engine` in the same file.
- **Linux.** Mostly the notifications (`src/daemon.ts`) and finding Chrome in the tests (`test/browser.ts`).
