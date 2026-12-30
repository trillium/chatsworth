# The code map

`pnpm start:map` starts the page with `--preload ./backend/bun/codemap/start.ts`. The Files tab then shows this folder, and each
function fills in when it runs. Without the preload the page runs the same, and the tab says that the map is off.

| File                                | What it does                                                                                    |
| ----------------------------------- | ----------------------------------------------------------------------------------------------- |
| `backend/bun/codemap/start.ts`      | loads first, and hands Bun each file with its counting calls added                              |
| `backend/bun/codemap/instrument.ts` | adds a counting call to each function and each catch, in memory only                            |
| `backend/bun/codemap/erase.ts`      | takes the types out for the browser, and leaves every line where it was                         |
| `backend/bun/codemap/stand-ins/`    | take the place of `node:fs`, `node:child_process` and `ws` in the page's imports, and take note |
| `backend/bun/codemap/programs.ts`   | follows the programs and addresses that the page uses                                           |
| `backend/bun/codemap/core.ts`       | keeps the counts, the files that loaded or were read, and the errors                            |
| `backend/bun/codemap/browser.ts`    | counts in the browser                                                                           |
| `backend/bun/codemap/serve.ts`      | answers the tab                                                                                 |
| `frontend/web/files.ts`             | draws it                                                                                        |

The counts are exact: `backend/bun/test/instrument.test.ts` runs code whose calls are known. On a call they cost about 3 ms of
processor time per second, and starting takes 0.15 seconds longer.

## What it can't see

- inside Claude Code, Ollama and the speech program: only starts, ends, bytes and requests
- the thread that handles the microphone's sound: only that sound arrives
- which of the speech models' files are open
- the installed packages, and its own files
