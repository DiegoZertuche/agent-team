# Safety

## Guardrails, and what they are not

The setup adds deny rules and hooks to `.claude/settings.json`. No agent gets work until its session has shown that those hooks run, and an agent running with full access gets no work at all. Every action is logged (`team log`). The rules also block commands that cannot be undone, such as `git reset --hard`, and anything that leaves the repo, such as `git push`. Pull requests are the one way out, and only after you ran `team prs on`: then `team pr` puts a branch that the team made online, without force, and opens a pull request for it as you. Claude Code applies them to every session in this repo, so they hold for your own sessions there too.

These rules keep honest agents from making mistakes. They are not a wall. All agents run as your user on your computer, so one that set out to break the rules could read another agent's key or yours. If you need a wall, run the whole team in a container or on a separate machine.

## What the team keeps, and what it can reach

- `team connect` gives the team a key that can start, message and archive threads in your T3. It lasts 30 days, is shared by all your projects on this computer, and is kept in `~/.agent-team/t3-access.json`, which only your user can read. Delete that file to end it here.
- Checkers read the session files that Claude Code writes on this computer. With an engine that does not run Claude Code here, the team works without them.
- After `team connect`, an agent that rests is marked as settled in T3, and one whose work is over is archived. It comes back by itself when it is needed. The team never deletes a thread, a worktree or a branch, so do that yourself when you are done. The branches that agents work in all start with `team/`, and `team branches` lists the ones with finished work.
- If the repo has a remote and T3 is set to start new worktrees from it, T3 contacts the remote each time an agent starts, and the start fails when it cannot be reached. The agents still begin at your local commits.
- To keep your phone quiet, the team snoozes a thread for half a minute as its turn ends. A coordinator can be missing from your T3 list for that long.
