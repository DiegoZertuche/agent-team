# The office

![One team's room, with the panel of the agent that is chosen](images/room.png)

`team office` opens it. Each room is one of your teams, and everyone in it is a real agent: where it stands and what it does come from what the team keeps. Click an agent to see what it does and to write to it: the field is under its name, Enter sends, and its answer shows up right below. "Talk to the coordinator" takes you there from the front office or a room.

| | |
| --- | --- |
| At a desk with the screen on | It is working |
| At the board | It just posted something |
| With a blue question mark | It waits for a colleague |
| At the review table | Its work is being checked |
| With a red exclamation mark | It needs you |
| At your desk with a green tick | The goal is met |
| In the lounge | It has nothing to do |

The small one beside a desk is the checker of whoever sits there.

## On your phone

This needs [Tailscale](https://tailscale.com/download), a free app that connects your own devices to each other. Install it on this computer and on your phone, and sign in to both with the same account. Then:

```sh
team office --phone
```

Point the phone's camera at the code that it shows. The first time, Tailscale may give you a page where you turn on secure addresses, and the command goes on by itself after that. You see the front office, go into a room, pick an agent, and answer questions or approve plans there. The computer has to be awake. `team office --phone off` takes the address away.

An iPhone keeps a page on the home screen apart from the browser. Use the button at the bottom of the office to put it there, so that it is signed in as well.

## How it is built, and who can get in

It is one small program for all teams on this computer, apart from the ones that run the teams. It reads what each team keeps in `~/.agent-team/projects`, and hands what you click to that team's own program. Nothing is loaded from the internet.

It listens on this computer only. `team office --phone` asks Tailscale to pass one more address on to it, on the first free port from 4870. Everything else that you share through Tailscale stays as it is, and the internet cannot reach it. Being in your Tailscale network is not enough to get in: a device also has to open a link from that command, which works once and for five minutes. Whoever is signed in can do what you can do in the office, so `team office stop` signs every device out and takes the address away.

Tailscale gets a certificate for the address, and names on certificates are public. So the name of this computer in Tailscale can be looked up. The office cannot.

Its two fonts, Bricolage Grotesque and IBM Plex Mono, are in `src/office/fonts` with their licenses.
