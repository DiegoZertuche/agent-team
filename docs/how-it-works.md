# How it works

![How one piece of work moves from your goal to a finished branch](images/flow.png)

## Briefs, the board and the branch

- **A brief starts a job.** It says what is needed, why, how anyone can tell it is finished, and which files may change. How to do it is up to whoever gets it. Everyone but verifiers and checkers can write one, and the result goes back to whoever wrote it.
- **The board is for talk while the work goes on**: questions, findings, decisions. You can read all of it and join in. The core keeps the list of work itself, so an agent that dies gives its work back.
- **Agents share the code the way colleagues do.** Each brief is worked on in a branch of its own. Its engineer then brings the finished work into the branch that you get. Nothing is locked: two agents can change the same file at the same time.
- **They know what the others are doing.** Every brief lists who is at work, on what and in which files. When two share a file, the program tells both right away, and they agree on the board who changes what. A file that a brief does not list has to be added first, so that others hear about it.
- **Whoever is second takes in the first one's work.** `team done` refuses work that lacks something already in the branch it is for. Its author merges that, settles any conflict and runs the check again. So the check has passed on every version of each branch.
- **All work is checked twice, and more when an agent thinks it is worth it.** The engineer checks it, and `team done` runs your project's check and refuses the work if that fails. Whoever wrote the brief or did the work can have a new verifier look at that exact commit before it goes in. The final report lists who checked each piece and which files were added to a brief later, so you can see what only its author has looked at.
- **A checker is heard before the work goes in.** `team done` and `team report` wait while the checker reads the last steps and what is said about them, three minutes at most. If it has something to say, its agent hears that first, and then decides. This can happen once for each piece of work.
- **A brief can change while someone works on it.** Whoever wrote it, the coordinator or you can use `team edit 3 --add "…"`, or replace one part of it. Whoever has it hears what is new at the next step and cannot hand in before that. The log keeps how it read before.
- **The team remembers.** Agents write down facts and decisions that would otherwise have to be found out again, and every new agent reads them. The notes reach you in `.team/memory.md` on the finished branch, or on the next goal's if this one ended in several. The report lists what was added and what was taken out, with the reason. Edit the file by hand if you like: your version wins at the next goal. A note is never permission for anything.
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
- **Your own branches are left alone.** Each goal starts from what you have at that moment, and finished work only goes into branches that the team made. You merge them when you are happy with them. Merge one goal's result before you set a goal that builds on it.

## One branch, several, or pull requests

This is between you and the team. The program does not decide it.

- **The coordinator asks you early**, unless your goal already says it. The plan then lists the branches you get and which briefs go into each. If nobody names any, everything goes into one, called `team/result`, then `team/result-2` for the next goal, and so on.
- **It can change along the way.** Any agent can start another branch, or move its work to one, when that makes more sense. The coordinator hears about it, and asks you when it changes what you get. `team branches` shows what is in each.
- **Each branch starts where the goal did** and holds only what was handed in for it. One can build on another by merging it, and the report then says which to merge first. The report also says which branches change the same lines, and whether the check ran on all of them together.
- **For pull requests, run `team prs on` once.** From then on, the coordinator or whoever did the work can put a branch online and open a pull request for it, or update one that is open. It uses GitHub's `gh` command, signed in as you. Only branches that the team made go online, a push is never forced, and nobody but you merges. `team prs off` takes it back.

What the program does keep: a branch that you made is never used, and finished work only goes in when it contains what is already there.

## The parts

![The core in the middle, with messages on one side and the engine on the other](images/parts.png)

The core keeps the team, the briefs, the rules, the limits and the log. The runner, a part of it, decides who wakes and when. Both talk to the outside through two sockets: **messages**, where the agents talk, and the **engine**, which runs them. A test makes sure that the core never names a product, so either one can be swapped. [Change the parts](settings.md#change-the-parts) says how.
