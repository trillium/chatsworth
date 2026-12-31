// The samples over http: the list, a round's sound, your word on one, and the start of a training.
import type { IncomingMessage, ServerResponse } from "node:http";
import { keepSample, readSample } from "./store.ts";
import { sampleBook, train } from "./trainer.ts";

const json = (response: ServerResponse, data: unknown, status = 200) =>
  response
    .writeHead(status, { "content-type": "application/json", "cache-control": "no-store" })
    .end(JSON.stringify(data));

/** A page of another site may not change anything here. */
function stranger({ headers: { origin, host } }: IncomingMessage) {
  return Boolean(origin && new URL(origin).host !== host);
}

async function change(path: string, response: ServerResponse) {
  try {
    if (path === "/samples/train") await train();
    const [, id, word] = path.match(/^\/samples\/(\w+)\/(keep|drop)$/) ?? [];
    if (id && !keepSample(id, word === "keep")) return json(response, { error: "Not found" }, 404);
    json(response, await sampleBook());
  } catch (error) {
    json(response, { error: error instanceof Error ? error.message : String(error) }, 409);
  }
}

/** Whether this was one of its addresses, and was answered. */
export function answerSamples(path: string, request: IncomingMessage, response: ServerResponse) {
  if (path !== "/samples.json" && !path.startsWith("/samples/")) return false;
  const sound = readSample(path.match(/^\/samples\/(\w+)\.wav$/)?.[1] ?? "");
  if (sound) response.writeHead(200, { "content-type": "audio/wav" }).end(sound);
  else if (path === "/samples.json") void sampleBook().then((book) => json(response, book));
  else if (request.method !== "POST") response.writeHead(404).end("Not found");
  else if (stranger(request)) response.writeHead(403).end("Not from here");
  else void change(path, response);
  return true;
}
