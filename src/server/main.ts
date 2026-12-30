// Serves the page and carries its calls.
import { readFileSync } from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import https from "node:https";
import { WebSocketServer } from "ws";
import type { ClickSetup } from "../shared/messages.ts";
import { localSpeechServer } from "../speech/server.ts";
import { BRAINS } from "./brain.ts";
import { browserCode } from "./browser-code.ts";
import { call, parking } from "./call.ts";
import { COMMANDS } from "./commands.ts";
import { config } from "./config.ts";
import { readClip, readMisses } from "./misses.ts";
import { KINDS, readNotes } from "./notes.ts";
import { style } from "./styles.ts";
import { talon } from "./talon.ts";

const JS = "text/javascript; charset=utf-8";
const PAGES: Record<string, [file: string, type: string]> = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.ts": ["app.ts", JS],
  "/dom.ts": ["dom.ts", JS],
  "/flow.ts": ["flow.ts", JS],
  "/clicks.ts": ["clicks.ts", JS],
  "/sounds.ts": ["sounds.ts", JS],
  "/misses.ts": ["misses.ts", JS],
  "/icons.ts": ["icons.ts", JS],
  "/mic.ts": ["mic.ts", JS],
  "/files.ts": ["files.ts", JS],
  "/keep.ts": ["keep.ts", JS],
  "/effects.ts": ["effects.ts", JS],
  "/sw.ts": ["sw.ts", JS],
  "/unreachable.html": ["unreachable.html", "text/html; charset=utf-8"],
  "/app.webmanifest": ["app.webmanifest", "application/manifest+json"],
  "/icon-180.png": ["icon-180.png", "image/png"],
  "/icon-192.png": ["icon-192.png", "image/png"],
  "/icon-512.png": ["icon-512.png", "image/png"],
};

const CLICKS: ClickSetup = {
  detector: config.clicks.command.length > 0,
  sounds: config.clicks.sounds,
};
const speech = localSpeechServer({ folder: config.speech, env: () => process.env });

const json = (response: ServerResponse, data: unknown) =>
  response
    .writeHead(200, { "content-type": "application/json", "cache-control": "no-store" })
    .end(JSON.stringify(data));

function handle(request: IncomingMessage, response: ServerResponse) {
  const path = (request.url ?? "/").split("?")[0] ?? "/";
  if (path === "/brains.json") return json(response, BRAINS);
  if (path === "/notes.json") return json(response, { kinds: KINDS, notes: readNotes() });
  if (path === "/misses.json")
    return json(response, { on: config.misses.on, misses: readMisses() });
  const clip = path.match(/^\/misses\/(\w+)\.wav$/);
  if (clip) {
    const sound = readClip(clip[1]);
    if (!sound) return response.writeHead(404).end("Not found");
    return response.writeHead(200, { "content-type": "audio/wav" }).end(sound);
  }
  if (path === "/commands.json") {
    const yours = talon.commands().map(({ id, say, does }) => ({ id, say, does }));
    return json(response, [...COMMANDS, ...yours]);
  }
  if (path === "/style.css") {
    const type = { "content-type": "text/css; charset=utf-8", "cache-control": "no-store" };
    style().then(
      (css) => response.writeHead(200, type).end(css),
      (error) => response.writeHead(500).end(String(error)),
    );
    return;
  }
  if (path === "/clicks.json") return json(response, CLICKS);
  if (globalThis.codemap?.answer(path, request, response)) return; // the code map, when it is switched on
  const page = PAGES[path];
  if (!page) return response.writeHead(404).end("Not found");
  const [file, type] = page;
  response.writeHead(200, { "content-type": type, "cache-control": "no-store" });
  const source = readFileSync(new URL(`../web/${file}`, import.meta.url));
  const counted = globalThis.codemap?.page(file, String(source));
  response.end(counted ?? (file.endsWith(".ts") ? browserCode(String(source)) : source));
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
void talon.refresh();
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    speech.close();
    parking.empty();
    process.exit(0);
  });
