// Serves the page and carries its calls.
import { readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { WebSocketServer } from "ws";
import { localSpeechServer } from "../speech/server.ts";
import { BRAINS } from "./brain.js";
import { call } from "./call.js";
import { COMMANDS } from "./commands.js";
import { config } from "./config.js";
import { KINDS, readNotes } from "./notes.js";

const JS = "text/javascript; charset=utf-8";
const PAGES = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", JS],
  "/flow.js": ["flow.js", JS],
  "/icons.js": ["icons.js", JS],
  "/mic.js": ["mic.js", JS],
  "/files.js": ["files.js", JS],
  "/files.css": ["files.css", "text/css; charset=utf-8"],
  "/style.css": ["style.css", "text/css; charset=utf-8"],
  "/app.webmanifest": ["app.webmanifest", "application/manifest+json"],
  "/icon-180.png": ["icon-180.png", "image/png"],
  "/icon-192.png": ["icon-192.png", "image/png"],
  "/icon-512.png": ["icon-512.png", "image/png"],
};

const speech = localSpeechServer({ folder: config.speech, env: () => process.env });

const json = (response, data) =>
  response
    .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
    .end(JSON.stringify(data));

function handle(request, response) {
  const path = request.url.split("?")[0];
  if (path === "/brains.json") return json(response, BRAINS);
  if (path === "/notes.json") return json(response, { kinds: KINDS, notes: readNotes() });
  if (path === "/commands.json") return json(response, COMMANDS);
  if (globalThis.codemap?.answer(path, request, response)) return; // the code map, when it is switched on
  const page = PAGES[path];
  if (!page) return response.writeHead(404).end("Not found");
  response.writeHead(200, { "content-type": page[1], "cache-control": "no-store" });
  const body = readFileSync(new URL(`../web/${page[0]}`, import.meta.url));
  response.end(globalThis.codemap?.page(page[0], body) ?? body);
}

const sockets = new WebSocketServer({ noServer: true, maxPayload: 65536 });
sockets.on("connection", (browser) => call(browser, speech));
// A browser gives a page its microphone over https, or over http on this computer alone.
const tls =
  config.cert && config.key
    ? { cert: readFileSync(config.cert), key: readFileSync(config.key) }
    : undefined;
for (const address of config.addresses) {
  const server = tls ? https.createServer(tls, handle) : http.createServer(handle);
  server.on("upgrade", (request, socket, head) => {
    const origin = request.headers.origin;
    if (request.url !== "/call" || (origin && new URL(origin).host !== request.headers.host))
      return socket.destroy();
    sockets.handleUpgrade(request, socket, head, (ws) => sockets.emit("connection", ws));
  });
  server.listen(config.port, address, () => console.log(`listening on ${address}:${config.port}`));
}
console.log(`open ${tls ? "https" : "http"}://${config.host}:${config.port}/`);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    speech.close();
    process.exit(0);
  });
