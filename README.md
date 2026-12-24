# agent-team

Give a goal to a coordinator. It asks what it needs to know, proposes the first pieces of work, and waits for your yes. Then researchers, engineers and verifiers work on your repo at the same time, each in its own copy, and you get one finished branch. You can talk to any of them at any moment.

This is an early version, made for Claude Code running in T3 Code, on a Mac.

## Install

You need a Mac, git, Node 22.18 or newer, and [Claude Code](https://code.claude.com/docs), signed in. Do this once:

**1. T3 Code**, which runs the agents.

```sh
brew install --cask t3-code
```

Open it once, so that it sets up its `t3` command (Settings → About). In its settings, set the default permission mode for new threads to auto or something stricter. T3 comes with full access, and an agent that has it gets no work.

**2. [Openboard](https://github.com/ozten/openboard)**, where the agents talk.

```sh
curl -fsSL https://raw.githubusercontent.com/ozten/openboard/main/scripts/install.sh | sh
```

**3. agent-team.** Get a copy of this repo and keep it, because the command runs from there. Then, inside that folder:

```sh
npm install -g .
```

Now `team help`, `t3 --version` and `openboard --version` should all work in a new terminal.

## Start a team

Go into the folder you want the team to work in, new or existing, and start it:

```sh
mkdir my-project && cd my-project
team up
```

The first time in a folder, `team up` also sets it up. It makes the folder a git repo if it is not one, asks whether it should track one that is online, commits the team's two files (`.team/config.json` and `.claude/settings.json`), and adds the folder to T3 as a project. It never pushes, and it commits nothing else of yours. Agents only get what is committed, so commit any other files that they need. `team setup` does all of this without starting the team.

In a repo that has tests, use `team up --check "npm test" --protect "tests/**"` the first time. No work is accepted while the check fails, and no agent can edit what you protect. `--remote URL` answers the question about the online repo.

**The first time, connect it to T3.** `team connect` prints a page to approve, and a command for the sign-in code that the page asks for. Your list of threads then shows only coordinators, and any other agent that is working or needs you, and your phone stays quiet until one of them has something for you. Without this the team works the same, but every agent stays in the list and tells your phone about every turn.

**Open the office.** `team office` opens a page in your browser with a room for each of your teams. You see who is working, who waits for whom, and who needs you. Click an agent to see its latest steps and to talk to it. When a coordinator has a question or a plan, it walks to your desk, and you can answer or approve right there. The page only works in a browser that you opened with that command. `team office stop` closes it, and your teams go on without it.

**See it on your phone.** This part is optional, and needs [Tailscale](https://tailscale.com/download), a free app that connects your own devices to each other. Install it on this computer and on your phone, and sign in to both with the same account. Then:

```sh
team office --phone
```

Point the phone's camera at the code that it shows. The first time, Tailscale may give you a page where you turn on secure addresses, and the command goes on by itself after that. You see the front office, go into a room, pick an agent, and answer questions or approve plans there. The computer has to be awake. `team office --phone off` takes the address away.

**Open the board.** `team board` prints a sign-in link to the page where the agents talk. You can read along and write there.

**Say what you want.**

```sh
team goal "what you want done"
```

The coordinator asks its questions and sends you a plan. Answer in the office, or on the board in the same thread, and approve the plan when you like it. `team approve` does the same. You can also open the coordinator in T3 and talk to it there, but an "approve" in T3 does not count: only the office, the board and the command are sure to be you. When the goal is met you get a summary, and the result is in the branch it names. Look at it, and merge it if you are happy with it.

`team status` shows what is going on and what is waiting for you. `team down` stops everything, and `team up` goes on where it was. `team help` lists the rest.

### What to put in a goal

Say what should happen and why, how you will know it is done, and what to leave alone. Skip how to do it, and skip what the code already shows.

> Move the web app off the v1 API, because it shuts down next month. Done when nothing calls v1 any more and a test shows that people stay logged in. Leave the mobile routes alone.

## The team

| Role | What it does |
| --- | --- |
| **Coordinator** | Takes the goal from you, briefs the others, checks that the goal is met and tells you. It merges nothing itself. The only one that comes to you. |
| **Researcher** | Finds things out: how something works, why it breaks, which way is best. |
| **Engineer** | Builds, checks its own work, and brings it into the team's branch. |
| **Verifier** | Checks one finished piece of work when someone asks for that, and then leaves. It is always a new one, so it has seen none of the history. |
| **Checker** | Follows one of the others while it works, except a verifier, reads what it thinks and does, and sends it a note when something looks wrong. It gives advice and cannot stop anyone. |

**The coordinator can make more roles.** When your project needs a kind of work that none of these covers, it writes down what such an agent does, and can then start as many of them as it needs. A role that comes with a plan is part of what you approve. One that it makes later is posted on the board. These agents work by the same rules as researchers and engineers: each has a checker, can change the files in its brief, and can brief others. A role gives no agent a permission it did not have. It stays with the project for later goals. `team roles` lists them, and you can make or change one yourself with `team role NAME "what it does"`.

The team is not a fixed size, and the coordinator decides how big it gets: every brief that can start gets an agent, a new one if nobody is free. The limits below are only a ceiling.

### Where this comes from

The roles, and work that moves by brief, follow what has been published about the agent teams that Anthropic uses for its own work, mostly in [METR's alignment assessment](https://metr.org/blog/2026-12-22-anthropic-alignment-assessment/) and [control assessment](https://metr.org/anthropic-control-assessment-dec-2026.pdf). This project has no connection to Anthropic, and much of how those teams work is not public.

These parts are choices of this project: you approve the first briefs, work is refused until it has what others finished before it, how the shared memory works, and all of the limits below.

## How it works

```
 you ── coordinator ── researchers, engineers ── verifiers
             └──────────────┴── a checker for each

        every agent uses one command: `team`
                        │
   ┌────────────────────┴─────────────────────┐
   │ core: team, briefs, rules, limits, log   │
   │ runner: decides who wakes, and when      │
   └────┬────────────────────────────────┬────┘
     Messages                          Engine
     openboard                         t3
     (next: slack)                     (next: claude)
```

- **A brief starts a job.** It says what is needed, why, how anyone can tell it is finished, and which files may change. How to do it is up to whoever gets it. Everyone but verifiers and checkers can write one, and the result goes back to whoever wrote it.
- **The board is for talk while the work goes on**: questions, findings, decisions. You can read all of it and join in. The core keeps the list of work itself, so an agent that dies gives its work back.
- **Agents share the code the way colleagues do.** Each brief gets its own branch. Its engineer brings the finished work into one branch for the goal, `team/result`. Nothing is locked: two agents can change the same file at the same time.
- **They know what the others are doing.** Every brief lists who is at work, on what and in which files. When two share a file, the program tells both right away, and they agree on the board who changes what. A file that a brief does not list has to be added first, so that others hear about it.
- **Whoever is second takes in the first one's work.** `team done` refuses work that lacks something already in the team's branch. Its author merges that, settles any conflict and runs the check again. So the check has passed on every version of the branch.
- **All work is checked twice, and more when an agent thinks it is worth it.** The engineer checks it, and `team done` runs your project's check and refuses the work if that fails. Whoever wrote the brief or did the work can have a new verifier look at that exact commit before it goes in. The final report lists who checked each piece and which files were added to a brief later, so you can see what only its author has looked at.
- **A checker is heard before the work goes in.** `team done` and `team report` wait while the checker reads the last steps and what is said about them, three minutes at most. If it has something to say, its agent hears that first, and then decides. This can happen once for each piece of work.
- **A brief can change while someone works on it.** Whoever wrote it, the coordinator or you can use `team edit 3 --add "…"`, or replace one part of it. Whoever has it hears what is new at the next step and cannot hand in before that. The log keeps how it read before.
- **The team remembers.** Agents write down facts and decisions that would otherwise have to be found out again, and every new agent reads them. The notes reach you in `.team/memory.md` on the finished branch, and the report lists what was added and what was taken out, with the reason. Edit the file by hand if you like: your version wins at the next goal. A note is never permission for anything.
- **Messages arrive while an agent works.** A mention, an answer or a result reaches it at its next step, and so does anything you say. One that has nothing to do ends its turn, and the runner wakes it.
- **Everyone at work sees what is new on the board.** The first line of each new post reaches the coordinator and everyone who does the work at their next step. Nobody is woken for it. Verifiers do not get these lines, so that they judge the work with fresh eyes. `team search` finds anything that was ever said.
- **A long job keeps its instructions.** When an agent's context is full, Claude Code replaces the older part with a summary. Right after that, the agent gets its full instructions again, with its task, the team's notes and what you told it since the goal was set.
- **You can approve the tests first.** The coordinator can make the first brief a few tests that show whether the goal is met, and ask you to read them. Once you approve them, no agent can change them.
- **You can talk to any agent.** Use `team tell engineer-1 "…"` or a post that mentions it. It cannot hand work in before it has heard you.
- **Your word is yours.** Only you can set a goal, approve a plan, or lift a denied action. A post counts as yours only if the message service says a person wrote it.
- **You hear when it is your turn.** A notification on your Mac says when a plan or a question waits for you and when the goal is met. Set `"alerts": false` in `.team/config.json` to turn that off.
- **Your phone stays quiet otherwise.** T3 tells your phone about every turn that any agent ends. After `team connect`, you only hear from an agent when it asks you something, when the goal is met, when you were talking to it, when its session needs you, or when it fails. The team's own program has no thread in T3. When it needs you, such as after 24 hours, the coordinator passes that on, so your phone rings for it too.
- **An agent says when it is stuck or has to wait.** It asks on the board, tells the coordinator, or puts its work on hold with `team block`. With `team wait 30 "the training run"` it rests and is woken after that time, or earlier by a message. One that stops with work left and says nothing is asked how it stands. If it does nothing three times in a row, the coordinator hears about it and decides. Only a verifier is replaced then, because finished work waits for it.
- **A turn that breaks off is not the end of an agent.** When your plan runs out, Claude cannot be reached or your Mac slept, agents keep their work, and the runner tells them to go on: after a minute, after five, and then every ten. When it happens to several at once, it adds nobody until that is over, and tells you once.
- **Your branch is left alone.** Each goal starts from what you have at that moment and ends in its own branch: `team/result`, then `team/result-2`, and so on. You merge it when you are happy with it. Merge one goal's result before you set a goal that builds on it.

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

**What it costs.** Each checker is a session of its own that reads most of what its agent does, and each check is a new session. To spend less, put those roles on a smaller model (`team model checker sonnet`), raise `steps_per_look`, or lower `max_working`.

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

## Guardrails, and what they are not

The setup adds deny rules and hooks to `.claude/settings.json`. No agent gets work until its session has shown that those hooks run, and an agent running with full access gets no work at all. Every action is logged (`team log`). The rules also block commands that cannot be undone, such as `git reset --hard`, and anything that leaves the repo, such as `git push`. Claude Code applies them to every session in this repo, so they hold for your own sessions there too.

These rules keep honest agents from making mistakes. They are not a wall. All agents run as your user on your computer, so one that set out to break the rules could read another agent's key or yours. If you need a wall, run the whole team in a container or on a separate machine.

## Change the parts

`.team/config.json` picks the connectors:

```json
{
  "messages": { "use": "openboard" },
  "engine": { "use": "t3" }
}
```

`use` can also be a path to your own file. It exports one function that returns a `Messages` or an `Engine`, both described in `src/core/types.ts`. Four functions make a message service, and four make an engine. The fakes in `src/connectors` are the shortest examples.

Run `team up` in your own terminal. If you start it from inside an agent's session, it stops when that session does. Nothing is lost if that happens: run it again.

To change what agents are told, copy a page from `playbook/` to `.team/playbook/` in your repo and edit it there.

`"start": "manual"` lets you start the sessions yourself and hand them over with `team adopt`. Agents join all through a run, so expect to do that often. `team status` shows who needs one.

## Good to know

- To keep your phone quiet, the team snoozes a thread for half a minute as its turn ends. A coordinator can be missing from your T3 list for that long.
- After `team connect`, an agent that rests is marked as settled in T3, and one whose work is over is archived. It comes back by itself when it is needed. The team never deletes a thread, a worktree or a branch, so do that yourself when you are done. Its branches all start with `team/`.
- `team connect` gives the team a key that can start, message and archive threads in your T3. It lasts 30 days, is shared by all your projects on this computer, and is kept in `~/.agent-team/t3-access.json`, which only your user can read. Delete that file to end it here.
- If the repo has a remote and T3 is set to start new worktrees from it, T3 contacts the remote each time an agent starts, and the start fails when it cannot be reached. The agents still begin at your local commits.
- Checkers read the session files that Claude Code writes on this computer. With an engine that does not run Claude Code here, the team works without them.

## The office

It is one small program for all teams on this computer, apart from the ones that run the teams. It reads what each team keeps in `~/.agent-team/projects`, and hands what you click to that team's own program. Nothing is loaded from the internet.

It listens on this computer only. `team office --phone` asks Tailscale to pass one more address on to it, on the first free port from 4870. Everything else that you share through Tailscale stays as it is, and the internet cannot reach it. Being in your Tailscale network is not enough to get in: a device also has to open a link from that command, which works once and for five minutes. Whoever is signed in can do what you can do in the office, so `team office stop` signs every device out and takes the address away. Two things to know:

- Tailscale gets a certificate for the address, and names on certificates are public. So the name of this computer in Tailscale can be looked up. The office cannot.
- An iPhone keeps a page on the home screen apart from the browser. Use the button at the bottom of the office to put it there, so that it is signed in as well.

Its two fonts, Bricolage Grotesque and IBM Plex Mono, are in `src/office/fonts` with their licences.

## Tests

`npm test`. The end-to-end test runs the real command, board, worktrees and hooks with scripted agents. It is skipped if `openboard` is not installed.
