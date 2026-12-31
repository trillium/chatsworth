// Serves the page and carries its calls.
import { readFileSync } from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import https from "node:https";
import { extname, join } from "node:path";
import { type WebSocket, WebSocketServer } from "ws";
import type { ClickSetup } from "../../contract/messages.ts";
import { AGENT } from "./agent.ts";
import { BRAINS } from "./brain.ts";
import { browserCode } from "./browser-code.ts";
import { call, parking } from "./call.ts";
import { COMMANDS } from "./commands.ts";
import { config } from "./config.ts";
import { readClip, readMisses } from "./misses.ts";
import { KINDS, readNotes } from "./notes.ts";
import { answer, watch } from "./outside.ts";
import { share } from "./picks.ts";
import { answerSamples } from "./samples/http.ts";
import { SAMPLES } from "./samples/words.ts";
import { localSpeechServer } from "./speech/server.ts";
import { style } from "./styles.ts";
import { talon } from "./talon.ts";

const JS = "text/javascript; charset=utf-8";
const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  ts: JS,
  js: JS,
  css: "text/css; charset=utf-8",
  json: "application/json",
  webmanifest: "application/manifest+json",
  png: "image/png",
  svg: "image/svg+xml",
};
// The chosen frontend lists its own files in served.json. "/" is its index.html.
const served: string[] = JSON.parse(readFileSync(join(config.frontend, "served.json"), "utf8"));
const PAGES = new Map([
  ["/", "index.html"],
  ...served.map((file) => [new URL(file, "http://page/").pathname, file] as const),
]);
globalThis.codemap?.use(config.frontend);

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
    return json(response, [...COMMANDS, ...SAMPLES, ...AGENT, ...yours]);
  }
  if (path === "/style.css") {
    const type = { "content-type": "text/css; charset=utf-8", "cache-control": "no-store" };
    style().then(
      (css) => response.writeHead(200, type).end(css),
      (error) => response.writeHead(500).end(String(error)),
    );
    return;
  }
  if (answerSamples(path, request, response)) return;
  if (path === "/clicks.json") return json(response, CLICKS);
  if (globalThis.codemap?.answer(path, request, response)) return; // the code map, when it is switched on
  const file = PAGES.get(path);
  if (!file) return response.writeHead(404).end("Not found");
  const type = TYPES[extname(file).slice(1)] ?? "application/octet-stream";
  response.writeHead(200, { "content-type": type, "cache-control": "no-store" });
  const source = readFileSync(join(config.frontend, file));
  const counted = globalThis.codemap?.page(file, String(source));
  response.end(counted ?? (file.endsWith(".ts") ? browserCode(String(source)) : source));
}

const sockets = new WebSocketServer({ noServer: true, maxPayload: 65536 });
const apps = new WebSocketServer({ noServer: true, maxPayload: 4_194_304 }); // an app can tell a lot as it starts
/** The page's own call, a page that joins an app's call, the picks that pages share, and the app. */
const DOORS: Record<string, [WebSocketServer, (socket: WebSocket) => void] | undefined> = {
  "/call": [sockets, (browser) => void call(browser, speech)],
  "/watch": [sockets, watch],
  "/picks": [sockets, share],
  "/outside": [apps, (app) => answer(app, speech)],
};
if (config.warm) speech.ready().catch(() => {}); // or the first call waits for it, which an app may not do
// A browser gives a page its microphone over https, or over http on this computer alone.
const tls =
  config.cert && config.key
    ? { cert: readFileSync(config.cert), key: readFileSync(config.key) }
    : undefined;
for (const address of config.addresses) {
  const server = tls ? https.createServer(tls, handle) : http.createServer(handle);
  server.on("upgrade", (request, socket, head) => {
    const origin = request.headers.origin;
    const [door, use] = DOORS[request.url ?? ""] ?? [];
    const stranger = origin && new URL(origin).host !== request.headers.host;
    if (!door || !use || stranger || (origin && door === apps)) return socket.destroy(); // no web page is an app
    door.handleUpgrade(request, socket, head, use);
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
