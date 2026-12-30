# The code map

`pnpm start:map` starts the page with `--import ./src/codemap/node.js`. The Files tab then shows this folder, and each
function fills in when it runs. Without the flag the page runs the same, and the tab says that the map is off.

| File | What it does |
| --- | --- |
| `src/codemap/node.js` | loads first, and switches the map on |
| `src/codemap/instrument.js` | adds a counting call to each function and each catch, in memory only |
| `src/codemap/core.js` | keeps the counts, the files that loaded or were read, and the errors |
| `src/codemap/programs.js` | watches the programs and requests that the page starts |
| `src/codemap/browser.js` | counts in the browser |
| `src/codemap/serve.js` | answers the tab |
| `src/web/files.js` | draws it |

## What it can't see

- inside Claude Code, Ollama and the speech program: only starts, ends, bytes and requests
- the thread that handles the microphone's sound: only that sound arrives
- which of the speech models' files are open
- its own files
