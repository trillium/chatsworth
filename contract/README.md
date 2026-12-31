# Between a frontend and a backend

A frontend is a folder of files that runs in the browser. A backend serves those files and carries the calls. They share
only what is in this folder, so any pair can run together.

## Choosing

- **Backend:** run its own start command. `pnpm start` runs `backend/bun`.
- **Frontend:** `"frontend"` in the settings, or `CHATSWORTH_FRONTEND`, names a folder of `frontend/`. The default is `web`.

## What the backend serves

| Path             | What it is                                                                                                                                                                                |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/`              | the frontend's `index.html`                                                                                                                                                               |
| `/<file>`        | a file the frontend lists in its `served.json`. TypeScript goes out without types                                                                                                         |
| `/style.css`     | made with Tailwind from the frontend's `style.css` and the classes in its files                                                                                                           |
| `/brains.json`   | the brains and their models (`Brains`)                                                                                                                                                    |
| `/commands.json` | the spoken commands (`Command[]`)                                                                                                                                                         |
| `/notes.json`    | the spoken notes (`NoteList`)                                                                                                                                                             |
| `/misses.json`   | `{ on, misses: Miss[] }`, and `/misses/<id>.wav` for a clip                                                                                                                               |
| `/picks`         | your picks, both ways, over a WebSocket (`PicksMessage`)                                                                                                                                  |
| `/samples.json`  | the rounds of sound samples (`SampleBook`), and `/samples/<id>.wav` for one. `POST` to `/samples/<id>/keep`, `/samples/<id>/drop` or `/samples/train` answers with the list as it is then |
| `/clicks.json`   | whether sounds are listened for, and which (`ClickSetup`)                                                                                                                                 |
| `/codemap/...`   | the Files tab (`codemap.ts`). Optional: a backend without it answers 404                                                                                                                  |

## The call

A WebSocket at `/call`, from the same host.

- **Text frames** are JSON: `ToServer` from the page and `ToPage` from the server, both in [messages.ts](messages.ts). The
  page speaks first, with `start`.
- **Binary frames to the server** are the microphone: 16 kHz, 16-bit, mono PCM, a tenth of a second each.
- **Binary frames to the page** are the voice: 24 kHz, 16-bit, mono PCM.

## Other doors

An app that holds a call itself opens `/outside`, and a page that joins that call opens `/watch`: see
`docs/outside-calls.md`. The short tones both sides play are in [tones.ts](tones.ts).

## A new backend

Put it in `backend/<name>/` with a README that says how to start it, in any language. It reads `CHATSWORTH_PORT`,
`CHATSWORTH_CONFIG` and `CHATSWORTH_FRONTEND`, and prints `open <address>` and then `listening` when it is ready. Add its
start command to `BACKENDS` in `e2e/server.ts`, and `CHATSWORTH_BACKEND=<name> pnpm test:calls` holds whole calls with it.

## A new frontend

Put it in `frontend/<name>/` with an `index.html` and a `served.json` that lists its other files.

It can use the files of another frontend: list them as `../web/app.ts`, and they are served as `/app.ts`, where they find
each other as before. The page then has to hold every element they ask for by its id, which `test/frontends.test.ts`
checks. When you say where to go ("next slide"), `app.ts` sends a `show` event to the document, with a `Show` as its
detail. A page that moves in its own way cancels that event.
