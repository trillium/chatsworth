# Decisions

The choices this project has made about how it is built and how a change gets in. Each one says what it gives up. The
rules that enforce the commit choices are in `ENFORCEMENT.md`.

## Server language: TypeScript on Bun

The server is TypeScript run by Bun, as it has been since the start. Bun runs the `.ts` files directly, so there is no
build step, and the types are erased (`tsconfig.json` allows only erasable syntax). The browser and the server share
TypeScript types through `contract/`.

- **Why:** the frontend, the server and the contract are one language, so a message type is written once. Tests run with
  `bun test` and need no second toolchain.
- **Gives up:** the speech libraries that are ready-made in Python, such as Pipecat, cannot be used directly. Talon and the
  trainer are reached as programs or over the network, from any language, so that loss is small.

## Piping: our own line

A call runs over one WebSocket at `/call` ([contract/README.md](../contract/README.md)):

- binary frames from the page carry the microphone: 16 kHz, 16-bit, mono PCM;
- binary frames to the page carry the voice: 24 kHz, 16-bit, mono PCM;
- text frames carry JSON messages in both directions (`ToServer` and `ToPage`).

The speech program runs beside the server and is reached over local HTTP and WebSocket. The click detector and Claude
Code are separate programs, reached over standard input and output.

- **Why:** the commands, the clicks, the training and the replies are Chatsworth's own, and they stay ours under either
  choice. Pipecat would take three of the ten sound jobs. Keeping one line means one place to test a whole call.
- **Gives up:** Pipecat's ready pipeline and its releases, which come about every 12 days. We carry the maintenance of
  the audio path ourselves. Running both side by side is possible later, but it would compare plain talk, not clicks,
  reply parts or calls to Infinitary, so it is not started now.

## How a change goes in

No person and no agent has to approve a change. The project owner's words were: "What if I don't care about review?
Happy to yolo it and review for fault later".

1. A change goes in as one commit, once every CI job is green. Main accepts only pull requests with green checks.
2. A whole call is then run on the live page. Checks do not hold a real call, so this is the test that matters for voice.
3. A change that fails that call is put back.
4. A read-only fault look runs over what went in, and a fix is started for each clear fault.

- **Gives up:** a reviewer does not see a change before it lands. Faults are found after they ship, and the live call is
  the gate that catches what CI cannot hear.

## Commit rules

Four rules, all picked for this project. Each has an enforcer in `ENFORCEMENT.md`, and a test in `test/commit-rules.test.ts`
shows one commit refused and one commit passed for each.

| Rule                     | What it does                                                                                                                                                                                                                                     | What it gives up                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ |
| Main is locked           | A GitHub ruleset on `main`: a change enters only by pull request with every CI job green, with no approving review asked for, for everyone. The ways to merge stay (merge, squash, rebase).                                                      | Nobody, the owner included, pushes straight to `main`. A broken check must be fixed on a branch. |
| No private details       | The hook and a CI job refuse a commit whose message, file names or added text name a home folder, a private network name or a private address. The hook also refuses the owner's own list from the private settings; CI does not have that list. | A path or address that is really needed in the repository has to be written some other way.      |
| A fix brings its test    | The commit hook refuses a `fix` commit that changes no test.                                                                                                                                                                                     | A small fix that needs no test must still touch a test file.                                     |
| An agent names its model | The commit hook refuses a commit made by an agent (it sees variables such as `CLAUDECODE`) without a line `Model: <name>`.                                                                                                                       | Agents must write one extra line in each commit message.                                         |
