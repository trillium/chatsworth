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

## Brains

| Brain         | What it needs                                                                                              |
| ------------- | ---------------------------------------------------------------------------------------------------------- |
| Claude        | [Claude Code](https://claude.com/claude-code), signed in. It gets no tools, and an empty folder to run in. |
| Local model   | [Ollama](https://ollama.com) and a model from your settings                                                |
| Tiny model    | The same, here or on a second computer that `tiny.ssh` names                                               |
| Deterministic | Nothing. Only the listed commands act.                                                                     |
| Echo          | Nothing. It repeats your words.                                                                            |

## By voice

- **Commands** match word for word and never reach a model. The Setup tab lists them.
- **Replies come in parts.** Say "go next", "go previous" or "play all", or tap a part.
- **Notes:** in Deterministic, start with "suggestion", "expectation" or "unhappy". Each is one JSON line in
  `data/notes.jsonl`.

## With clicks

Pick **With clicks** under Listen, and your words count only between Start and Stop. They wait as a draft that you can
edit, add to and submit. Buttons do all of it.

You can also do it with sounds from your mouth, if you have a program that tells them apart. Name it under `clicks` in the
settings. It gets the microphone's sound on standard input, as 16 kHz 16-bit mono, and prints one JSON object per line:

```json
{ "t": 4.6, "sound": "cluck", "power": 21, "prob": 0.98 }
```

`t` is the second of sound it was heard at. Use `near` in place of `sound` for one that was almost clear enough. `power`
and `prob` are only shown. `clicks.sounds` says which names start, stop and go back.

## The code map

`pnpm start:map` adds a Files tab that lights up each function of this folder as it runs. See
[docs/code-map.md](docs/code-map.md).

## Tests

`pnpm test` runs the unit tests. `pnpm test:calls` holds whole calls over a socket, and `pnpm test:page` drives the page in a headless browser. The last two make
their own speech with the page's voice. The calls named `parts` and `strict` use Claude, and `tiny` uses the tiny model.

## Working on it

It is TypeScript with no build step: Bun runs it as it is, and the types come out as the browser asks for a file. pnpm
installs the packages. Commits follow `type(scope): description`, and the hooks check that along with the types, the
formatting and the spelling. [CLAUDE.md](CLAUDE.md) and [ENFORCEMENT.md](ENFORCEMENT.md) hold the rest.

## Licence

MIT. The speech code comes from Infinitary and pi-roam-voice, also MIT. The speech program and its models are downloaded,
not included, and keep their own licences: Supertonic 3 is under BigScience Open RAIL-M, which restricts some uses, and
Parakeet under CC BY 4.0. See [src/speech/NOTICE.md](src/speech/NOTICE.md). Icons are from
[Lucide](https://lucide.dev), ISC License.
