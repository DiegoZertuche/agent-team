# Settings

Everything you can change is in `.team/config.json` in your repo. Most of it also has a command.

## Limits

`team limits` shows them, and `team limits max_working 40` changes one. They are kept in `.team/config.json` under `limits`, so you can also change them there. A team that is running follows a change within seconds. When you lower a limit, nobody at work is stopped.

| Limit | Default | What it does |
| --- | --- | --- |
| `max_working` | 20 | how many agents that do the work are here at one time: all but the coordinator, checkers and verifiers. Briefs wait when the team is full |
| `max_agents` | 60 | how many agents are here at one time, checkers and verifiers included. At least 5. If you raise `max_working` and leave this alone, it grows along, to three times that number |
| `open_briefs_per_agent` | 20 | how many briefs an agent can have open with others. The coordinator has no cap |
| `replies_without_you` | 50 | after this many posts in a thread, it rests, and you are told. What agents say in it reaches the others later, or as soon as you post there |
| `thread_rest_hours` | 1 | how long such a thread rests |
| `wakes_per_hour` | 200 | the agent then rests, and you are told. A checker rests without telling you |
| `hours_per_goal` | 24 | the team then pauses and asks you |
| `review_attempts` | 3 | after this many failed checks, whoever wrote the brief decides |
| `steps_per_look` | 5 | how many steps an agent takes before its checker looks again |
| `seconds_for_checker` | 180 | how long work that is handed in waits, at most, for its checker to read along. 240 is the most, and 0 turns the wait off |
| `memory_notes` | 40 | how many notes the team keeps. Every new agent reads all of them |

### What it costs

Each checker is a session of its own that reads most of what its agent does, and each check is a new session. To spend less, put those roles on a smaller model (`team model checker sonnet`), raise `steps_per_look`, or lower `max_working`.

### Stop for a moment

`team pause` stops all waking at once. An agent in the middle of a turn finishes it, because T3 has no way to stop a thread from the command line. You can stop it in T3.

## Models

Agents run on T3's default model until someone chooses another one. The coordinator can choose a model for each role, and how much effort it puts into thinking: in its plan, where you see it before you say yes, or later. If it wants the same kind of work on two models, it makes a second role. The report lists what it chose.

What you choose comes first, and the coordinator cannot change it:

```sh
team models                              # what each role runs on, and what there is to choose from
team model checker sonnet --effort low   # yours now, and it stays
team model checker default               # leave it to the coordinator again
```

This is kept in `.team/config.json`, where you can also set a model for everyone and say which ones the coordinator may use:

```json
"engine": {
  "use": "t3",
  "model": "opus", "effort": "high",
  "models": { "checker": { "model": "sonnet", "effort": "low" }, "verifier": "opus" },
  "coordinator_may_use": ["opus", "sonnet"]
}
```

`model` and `effort` are for every role that nobody chose anything for. Without `coordinator_may_use` it can use any current Claude model that T3 knows, and with `[]` none. A team that is running follows a change within seconds. Agents that are here finish what they have on the model they started with, and new work goes to agents on the new one. A checker keeps its model as long as the agent it follows is here. So does the coordinator, but you can change that in its T3 thread.

## Pull requests

`team prs on` lets the team put the branches it made online and open pull requests for them. `team prs off` takes that back. It is kept in `.team/config.json` as `"pull_requests": true`, and it is off until you turn it on. You need GitHub's [`gh`](https://cli.github.com), signed in. [How it works](how-it-works.md#one-branch-several-or-pull-requests).

## Change the parts

The same file picks the connectors:

```json
{
  "messages": { "use": "openboard" },
  "engine": { "use": "t3" }
}
```

`use` can also be a path to your own file. It exports one function that returns a `Messages` or an `Engine`, both described in `src/core/types.ts`. Four functions make a message service, and four make an engine. The fakes in `src/connectors` are the shortest examples.

To change what agents are told, copy a page from `playbook/` to `.team/playbook/` in your repo and edit it there.

`"start": "manual"` lets you start the sessions yourself and hand them over with `team adopt`. Agents join all through a run, so expect to do that often. `team status` shows who needs one.
