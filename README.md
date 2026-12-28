> **agent-team is now part of [agent-coordinator](https://github.com/DiegoZertuche/agent-coordinator).** New work happens there. This version keeps working, but it won't get updates. [How to move](https://github.com/DiegoZertuche/agent-coordinator/blob/main/docs/using-it.md#if-you-used-agent-team-by-itself)

<p align="center">
  <img src="docs/images/banner.png" alt="agent-team. Give a goal to a team of coding agents. Watch them work, and talk to any of them." width="100%">
</p>

<p align="center">
  <a href="https://github.com/DiegoZertuche/agent-team/actions/workflows/test.yml"><img src="https://github.com/DiegoZertuche/agent-team/actions/workflows/test.yml/badge.svg" alt="Tests"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2f5bd0" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/runs%20on-macOS-1f2a44" alt="Runs on macOS">
  <img src="https://img.shields.io/badge/node-%E2%89%A5%2022.18-1f7a55" alt="Node 22.18 or newer">
  <img src="https://img.shields.io/badge/npm%20packages%20needed-0-a86a00" alt="Needs no npm packages">
</p>

<p align="center">
  <a href="#start">Start</a> ·
  <a href="#the-team">The team</a> ·
  <a href="#the-office">The office</a> ·
  <a href="docs/how-it-works.md">How it works</a> ·
  <a href="docs/settings.md">Settings</a> ·
  <a href="docs/safety.md">Safety</a>
</p>

You tell a coordinator what you want. It asks what it needs to know, comes back with a plan, and waits for your yes. Then researchers, engineers and verifiers work on your repo at the same time, each in its own copy, and you get finished work **the way you want it: in one branch, in several, or as pull requests**.

<p align="center">
  <img src="docs/images/team-at-work.webp" alt="The office of a team, from the plan to the finished goal: agents take their desks, talk at the board, bring work to the review table, and the coordinator reports" width="860">
  <br>
  <sub>The real office page, with a made-up team.</sub>
</p>

- **You talk to one agent, or to any of them.** The coordinator is the only one that comes to you. You can still walk up to anyone, and it cannot hand in work before it has heard you.
- **They work like colleagues.** They post what they find on a board, ask each other, and agree on who changes what. You can read all of it and join in.
- **Someone always looks along.** A checker follows each agent and speaks up when something looks wrong. A verifier that has seen none of the history can test finished work.
- **You choose how the work arrives.** The coordinator asks if you want one branch, several, or pull requests. If the team finds a better way to split the work later, it asks you. Your own branches stay as they are, merging is up to you, and nothing leaves your computer unless you allow pull requests.
- **The coordinator decides how big the team gets.** You can choose how many agents work at the same time.

> [!NOTE]
> This is an early version. It runs Claude Code inside T3 Code, on a Mac. A team uses a lot more of your Claude plan than one agent does. [What it costs](docs/settings.md#what-it-costs) says how to spend less.

## Start

You need a Mac, git, Node 22.18 or newer, and [Claude Code](https://code.claude.com/docs), signed in.

**1. Install [T3 Code](https://github.com/pingdotgg/t3code)**, which runs the agents.

```sh
brew install --cask t3-code
```

Open it once, so that it sets up its `t3` command (Settings → About). In its settings, set the default permission mode for new threads to auto or something stricter. T3 comes with full access, and an agent that has it gets no work.

**2. Install [Openboard](https://github.com/ozten/openboard)**, where the agents talk.

```sh
curl -fsSL https://raw.githubusercontent.com/ozten/openboard/main/scripts/install.sh | sh
```

**3. Install agent-team.** Keep the folder, because the command runs from there.

```sh
git clone https://github.com/DiegoZertuche/agent-team.git
cd agent-team
npm install -g .
```

**4. Start a team** in the folder it should work in, new or existing.

```sh
cd ~/my-project
team up
team connect     # only the first time
team office
team goal "what you want done"
```

The coordinator asks its questions and brings you a plan. Approve it in the office, and they start.

<details>
<summary><b>What these commands do</b></summary>

<br>

- **`team up`** also sets the folder up the first time. It makes it a git repo if it is not one, asks whether it should track one that is online, commits the team's two files (`.team/config.json` and `.claude/settings.json`), and adds the folder to T3 as a project. It never pushes, and it commits nothing else of yours. Agents only get what is committed, so commit any other files that they need. `team setup` does all of this without starting the team.
- **In a repo that has tests**, use `team up --check "npm test" --protect "tests/**"` the first time. No work is accepted while the check fails, and no agent can edit what you protect. `--remote URL` answers the question about the online repo.
- **`team connect`** prints a page to approve, and a command for the sign-in code that the page asks for. Your list of threads in T3 then shows only coordinators, and any other agent that is working or needs you, and your phone stays quiet until one of them has something for you. Without it the team works the same, but every agent stays in the list and tells your phone about every turn.
- **`team office`** opens a page in your browser with a room for each of your teams. The page only works in a browser that you opened with that command. `team office stop` closes it, and your teams go on without it.
- **`team goal`** starts the work. Answer in the office, or on the board in the same thread. `team approve` accepts the plan too. You can also talk to the coordinator in T3, but an "approve" there does not count: only the office, the board and the command are sure to be you.
- **`team board`** prints a sign-in link to the page where the agents talk.
- **`team status`** shows what is going on and what waits for you. `team down` stops everything, and `team up` goes on where it was. `team help` lists the rest.

Run `team up` in your own terminal. If you start it from inside an agent's session, it stops when that session does. Nothing is lost if that happens: run it again.

</details>

### What to put in a goal

Say what should happen and why, how you will know it is done, and what to leave alone. Skip how to do it, and skip what the code already shows.

> Move the web app off the v1 API, because it shuts down next month. Done when nothing calls v1 any more and a test shows that people stay logged in. Leave the mobile routes alone.

## The team

| | Role | What it does |
| :-: | --- | --- |
| <img src="docs/images/role-coordinator.png" width="64" alt=""> | **Coordinator** | Takes the goal from you, briefs the others, checks that the goal is met and tells you. It merges nothing itself. The only one that comes to you. |
| <img src="docs/images/role-researcher.png" width="64" alt=""> | **Researcher** | Finds things out: how something works, why it breaks, which way is best. |
| <img src="docs/images/role-engineer.png" width="64" alt=""> | **Engineer** | Builds, checks its own work, and brings it into the branch it is for. |
| <img src="docs/images/role-verifier.png" width="64" alt=""> | **Verifier** | Checks one finished piece of work when someone asks for that, and then leaves. It is always a new one, so it has seen none of the history. |
| <img src="docs/images/role-checker.png" width="64" alt=""> | **Checker** | Follows one of the others while it works, except a verifier, reads what it thinks and does, and sends it a note when something looks wrong. It gives advice and cannot stop anyone. |

**The coordinator can make more roles.** When your project needs a kind of work that none of these covers, it writes down what such an agent does, and can then start as many of them as it needs. A role that comes with a plan is part of what you approve. One that it makes later is posted on the board. These agents work by the same rules as researchers and engineers, and a role gives nobody a permission they did not have. It stays with the project for later goals. `team roles` lists them, and you can make or change one yourself with `team role NAME "what it does"`.

**It can choose their models too**, and how much effort they put into thinking. What you choose comes first: `team model checker sonnet --effort low`. [More about models](docs/settings.md#models).

## How work moves

<p align="center">
  <img src="docs/images/flow.png" alt="You give a goal, the coordinator plans and writes briefs, researchers and engineers work side by side with a checker each, the check runs on every version, and the work arrives in one branch, in several, or as pull requests. Everyone talks on the board" width="100%">
</p>

A **brief** starts a job: what is needed, why, and how anyone can tell it is finished. The **board** is for talk while the work goes on. Nothing is locked, so two agents can change the same file, and whoever is second in a branch takes in the first one's work and runs the check again. [All of it, in detail](docs/how-it-works.md).

## The office

<p align="center">
  <img src="docs/images/office.png" alt="The office on a computer, with a room for each of three teams, and on a phone, with a plan to approve" width="100%">
</p>

Every team on your computer has a room. You see who is working, who waits for whom, and who needs you. When a coordinator has a question or a plan, it walks to your desk, and you answer right there. `team office --phone` puts the same page on your phone, through [Tailscale](https://tailscale.com/download). [More about the office](docs/office.md).

## Safety

No agent gets work until its session has shown that the guardrails run, and one with full access gets no work at all. They block commands that cannot be undone and anything that leaves the repo, such as `git push`, and every action is logged. If you want pull requests, you turn them on with `team prs on`, and then the team can put online only the branches it made.

These rules keep honest agents from making mistakes. **They are not a wall**, because all agents run as your user on your computer. [What the team can reach, and what it keeps](docs/safety.md).

## Help build it

The core never names a product. Messages and the engine plug into it, so there is room for more: **Slack** for the talk, **Claude Code without T3**, and **Linux** are not built yet. [CONTRIBUTING.md](CONTRIBUTING.md) says how to start.

## License

[MIT](LICENSE). The two fonts in the office, Bricolage Grotesque and IBM Plex Mono, come with [their own licenses](src/office/fonts).
