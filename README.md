# Chatsworth

A web page, and a home screen app, for talking out loud with a language model. The hearing and the speaking run on your
own computer. The thinking is up to you: Claude, a local model, or no model at all.

Everything that happens in a call is shown as it happens: what was heard, what was sent, how long each step took and how
busy the computer was.

## Start

You need [Bun](https://bun.sh) 1.4 or newer and [pnpm](https://pnpm.io), on macOS or Linux.

```sh
pnpm install
pnpm start
```

Open the address it prints, press **Start call** and talk. The first call downloads the speech program and its models,
about 1.1 GB, into `data/`.

A browser gives a page its microphone only over https, or on the computer itself. To talk from a phone, copy
`chatsworth.config.example.json` to `chatsworth.config.json` and set the certificate, its key and the addresses to listen
on. Anyone who can open the page can talk to your models, so keep it on a network you trust.

The page can be installed from the browser's menu. When the server can't be reached, the installed page opens and says so.

## Coming back

Your picks (who answers, its model, how you are heard, the voices and the instructions) are kept on the server, so every page shows the same. The browser keeps the rest of the page as you left it: the open tab, a draft and what was said. A call that was cut off,
by a locked phone or a reload, goes on by itself when you come back within the hour, and with the same chat for a quarter
of an hour. Setup has a switch for that, and a button that forgets it all.

Whether the microphone needs a new yes each time is up to the browser. Some also want one tap before they play sound.

Setup can also make the page react: pick what happens, like a sound you make, and it flashes or glows in a color of yours.
`frontend/web/effects.ts` lists what can set it off and what it can do, one line each.

## Layout

A page lives in `frontend/<name>` and a server in `backend/<name>`, so there can be several of each. Today there is one
server, `backend/bun`, and two pages:

- `frontend/web`, with tabs that scroll and the controls at the top
- `frontend/canvas`, made for a phone: thirteen slides on one canvas, each as large as the screen, with the controls at the
  bottom. Set `"frontend": "canvas"` in the settings to use it.

What they say to each other is in [contract](contract/README.md). What the
app can do, one file an ability, is in [.capabilities](.capabilities/README.md).

## Brains

| Brain         | What it needs                                                                                                 |
| ------------- | ------------------------------------------------------------------------------------------------------------- |
| Claude        | [Claude Code](https://claude.com/claude-code), signed in. It gets no tools, and an empty folder to run in.    |
| Base          | [Ollama](https://ollama.com) and a model that can call functions, with another model to take over: see Levels |
| Local model   | [Ollama](https://ollama.com) and a model from your settings                                                   |
| Tiny model    | The same, here or on a second computer that `tiny.ssh` names                                                  |
| Deterministic | Nothing. Only the listed commands act.                                                                        |
| First mate    | An app that holds the call: see below                                                                         |
| Echo          | Nothing. It repeats your words.                                                                               |

## By voice

- **Commands** match word for word and never reach a model. The Setup tab lists them.
- **Replies come in parts.** Say "go next", "go previous" or "play all", or tap a part.
- **The switch** beside Start call goes between commands only and the brain, also during a call.
- **The page moves too:** say "next slide", "previous slide", "show setup" or another section. On the canvas, also "zoom
  out", "zoom in" and "show steps".
- **Notes:** in Deterministic, start with "suggestion", "expectation" or "unhappy". Each is one JSON line in
  `data/notes.jsonl`.

The **Map** tab is a live picture of the voice system, drawn by Mermaid. Sound goes from the microphone to the sound model
and the noise model, words go through the matcher to the agent or out to a command, and each brain shows how full its
context is. Dots run along the lines as you talk. Tap a box to go inside it. "Show map" opens it, and
`frontend/web/map-graph.ts` holds its text.

Short tones say where you are: three rising notes when the call is on and three falling when it ends, one high note when
your words are taken, two of the same note when there is more of the reply to hear, and four notes when
hosted models are switched on and when a call begins that one may hear.

What you say over the voice counts. It is taken for the voice heard back only if it began while the voice could be heard,
repeats its words in order, and is no command.

## Levels

Three ways of listening, changed by voice alone. The words are matched against rules, as Talon matches a command, so no
model decides which one listens.

- **"Agent base"** files what you say. A model hears each thing and files it under a topic, by calling a function. The
  local model that `base` names in the settings is asked first, and another model takes what it can't do: Claude while
  hosted models are on, and the strongest local one while they are off. You hear what
  the functions answered, such as "Filed under garden", never a model's own word for it. "What do I have?" reads the
  topics back.
- **"Agent commands"** is Deterministic: no model hears you.
- **"Agent smart"** is the planner, a stronger model that starts with an empty chat: Claude when hosted models are on, and the strongest local model when they are off. "Agent smart context five"
  hands it the last five turns, and "agent smart search cow" the places where a cow came up. Once it listens, it can
  also look into the log itself when you ask it to go back. `smart` in the settings names its model.

## Hosted models

A local model answers by default. One switch, off until you turn it on and kept with your picks, says whether a hosted
model such as Claude may be used. Off, nothing starts Claude Code: not a level, not the base level's stand-in, not the
planner. The stand-in is a local model, and the planner is the strongest local one: `smart.local` in the settings names
it, and with none, the largest model in Ollama. "Switch to Claude" then answers "Hosted models are off. Say hosted on."

On, everything may be sent to a hosted model, the log and other people's words included. Both pages say so, and a tone
plays. "Hosted on", "hosted off" and the control on the page change it, in a call too, and it stays on until you say
"hosted off". Switching off ends the hosted chat at once. A call that an app holds keeps its first mate either way.

Everything said in a call is kept in `data/log.jsonl`, and what the base level files in `data/records.jsonl`. Both stay
on your computer. With no model at all, "agent search cow" reads out what the log has, "agent topics" and "agent read
garden" read what was filed, and "agent note" files your words in the inbox.

A model at these levels can call the functions in `backend/bun/functions.ts` and nothing else. The base level files and
reads back; the planner only reads.

## With clicks

Pick **With clicks** under Listen, and your words count only between Start and Stop. They wait as a draft that you can
edit, add to and submit. Buttons do all of it.

You can also do it with sounds from your mouth, if you have a program that tells them apart. Name it under `clicks` in the
settings. It gets the microphone's sound on standard input, as 16 kHz 16-bit mono, and prints one JSON object per line:

```json
{ "t": 4.6, "sound": "cluck", "power": 21, "prob": 0.98 }
```

`t` is the second of sound it was heard at. Use `near` in place of `sound` for one that was almost clear enough. `power`
and `prob` are only shown. `clicks.sounds` says which names start, stop and repeat. In a reply, the stop sound plays the
next part, the start sound the part before, and the repeat sound the same part again, hands-free too. With a detector named,
the microphone is opened without its echo, noise and loudness filters. The Sounds tab
shows what each one does, and lights up as it is heard.

## Sound samples

A model that knows your sounds needs many of them, and they have to come through well. Say **"take samples"** and the voice
asks for one thing at a time: "For the next 10 seconds, make the lip pop sound back to back", or talking, or just the room.
Each round is kept as it reached the server, in `data/samples`. **"Sample the pop sound"** asks for that one alone, and a new
name begins a new sound. "Stop sampling" ends it, and the next time goes on from there.

The Sounds tab lists every round with what was measured: what went missing, how far the sound stands out and where it was
found. Play a round back and drop it if it came through badly. What each sound still needs is shown above them. The amounts
are those of [parrot.py](https://github.com/chaosparrot/parrot.py): 41 seconds of the sound itself, which is about 300 lip
pops, and 60 seconds of each background.

**"Train on the samples"** sends the rounds you kept to a trainer of your own, whose address is `samples.trainer` in the
settings. It gets one file at `POST /train`: `PARROTSD`, the length of a JSON list as four bytes, the list, the 16 kHz 16-bit
sound of every round, and a SHA-256 checksum. It answers with `{ "job": "<id>" }`, and `GET /jobs/<id>` then says how it goes.
`samples.sounds` lists the sounds to ask for, if they are not the ones under `clicks`. Without a detector, the page opens the
microphone without its filters while samples are taken; an app that holds a call has to do that itself.

## Programs of your own

A command can run a program on your computer. None are built in: list yours under `tools` in the settings, each with the
words to say and the command to run. Nothing goes to a model.

```json
{
  "say": ["lamp on"],
  "does": "Turns the lamp on.",
  "command": ["/path/to/lamp", "on"],
  "done": "The lamp is on."
}
```

Without `done`, the page reads out what the program printed. With `"reads": "list"` it expects a JSON array of
`{ "title", "description" }` and reads it an item at a time. "Go next" goes on, "tell me more" reads the text of the item
you are at, and "back to the list" returns.

The page's own commands can learn words too. Under `alsoSay`, name a command by its id in `backend/bun/commands.ts` and list
what else you want to say for it, like `{ "quiet": ["hush"] }`.

## Your Talon commands

If you use [Talon](https://talonvoice.com), the page can take the commands you already have there. Name what starts
Talon's REPL and which folders of `~/.talon/user` to read, under `talon` in the settings:

```json
"talon": { "command": ["ssh", "second-computer", "~/.talon/bin/repl"], "folders": ["home"] }
```

With Talon on the same computer, the command is the full path of `~/.talon/bin/repl`. The page asks the running Talon
which phrases it has loaded, and has Talon run the action, so nothing is written twice and an edit carries over. It asks
again at each call, and as you talk. Nothing goes to a model.

- Only rules of words, `[maybe]`, `(this | that)` and `<number_small>` are taken, with a script that is one call:
  `user.action()`, with no argument, a whole number or that number.
- The page's own commands come first.
- If a word is always heard in another spelling than your rule has, pair the two under `spelled`.
- Talon must be running. It does not say whether an action worked, so the page says only "Talon ran it."

## What it did not understand

With `"keepMisses": true` the page saves words that matched no command, words that were close to one, and sounds that were
almost clear enough. Each is one JSON line in `data/misses/misses.jsonl`, with a clip of its sound, the closest command and
what you did next. The Sounds tab lists them. It is off until you turn it on.

## From another app

An app that can hold a voice call can hand it to this page's rules, and use its own microphone and speaker. The page joins
the call wherever it is open. See [docs/outside-calls.md](docs/outside-calls.md).

## The code map

`pnpm start:map` adds a Files tab that lights up each function of this folder as it runs. See
[docs/code-map.md](docs/code-map.md).

## Tests

`pnpm test` runs the unit tests. `pnpm test:calls` holds whole calls over a socket, and `pnpm test:page` drives the page in a headless browser. The last two make
their own speech with the page's voice. The calls named `parts`, `back` and `strict` use Claude, and `tiny` uses the tiny model.
`levels` has stand-ins for its models.

## Working on it

It is TypeScript with no build step: Bun runs it as it is, and the types come out as the browser asks for a file. Tailwind makes the style the same way. pnpm
installs the packages. Commits follow `type(scope): description`, and the hooks check that along with the types, the
formatting and the spelling. [CLAUDE.md](CLAUDE.md) and [ENFORCEMENT.md](ENFORCEMENT.md) hold the rest.

## Licence

MIT. The speech code comes from Infinitary and pi-roam-voice, also MIT. The speech program and its models are downloaded,
not included, and keep their own licences: Supertonic 3 is under BigScience Open RAIL-M, which restricts some uses, and
Parakeet under CC BY 4.0. See [backend/bun/speech/NOTICE.md](backend/bun/speech/NOTICE.md). Icons are from
[Lucide](https://lucide.dev), ISC License. The map and the graph of a reply's steps are drawn by [Mermaid](https://mermaid.js.org), MIT.
