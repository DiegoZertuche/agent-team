# Security

**Please do not open a public issue for a security problem.** Report it with [a private report on GitHub](https://github.com/DiegoZertuche/agent-team/security/advisories/new). Say what someone could do with it, and how to see it happen.

Only the newest version on `main` gets fixes.

The guardrails keep honest agents from making mistakes. They are not a wall, and [docs/safety.md](docs/safety.md) says what they do not cover. So an agent that gets around a deny rule on purpose is a known limit. These are not, and I want to hear about them:

- someone who is not you can set a goal, approve a plan, or answer in your name
- the office answers a device or a web page that you did not let in
- the team pushes, sends or deletes something outside its repo that you did not allow, or puts a branch online that it did not make
- an agent gets work while its guardrails are not running
