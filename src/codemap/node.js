// The code map's eyes on the server. Loaded ahead of the server with: node --import ./src/codemap/node.js src/server/main.js
// Leave that flag out and the page runs exactly as before, with no map. Every signal comes from code that really ran:
//   loaded    Node asked for the file's code (module hook), or the server read the file (wrapped fs reads)
//   ran       a counting call at the start of every function, added as the file is loaded (instrument.js)
//   trouble   every catch and .catch reports the error it was given; Node reports one that nobody caught
//   programs  Node's own notices when it starts a program or makes a request (programs.js)
import "./core.js";
import "./programs.js";
import * as serve from "./serve.js";
globalThis.codemap = serve;
