// The door a Claude model calls functions through. Claude Code starts this file and speaks the Model Context Protocol
// to it over standard input and output, one JSON object per line. Only the functions named at its start can be called.
import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { callFn, named, schemaOf } from "./functions.ts";

/** The name Claude Code knows the door by, which is also in the name of each function there. */
export const DOOR = "chatsworth";
export const DOOR_FILE = fileURLToPath(import.meta.url);

type Asked = {
  id?: number | string;
  method?: string;
  params?: { protocolVersion?: string; name?: string; arguments?: unknown };
};

/** Answers Claude Code until its side closes. Standard output carries nothing but the answers. */
export function serve(
  allowed: string[],
  input: Readable = process.stdin,
  output: Writable = process.stdout,
) {
  const tools = named(allowed).map((fn) => ({
    name: fn.name,
    description: fn.does,
    inputSchema: schemaOf(fn),
  }));
  const send = (id: number | string, body: object) =>
    output.write(`${JSON.stringify({ jsonrpc: "2.0", id, ...body })}\n`);
  createInterface({ input }).on("line", (line) => {
    let asked: Asked;
    try {
      asked = JSON.parse(line);
    } catch {
      return;
    }
    const { id, method, params = {} } = asked;
    if (id === undefined) return; // it only tells something, and wants no answer
    if (method === "initialize")
      return send(id, {
        result: {
          protocolVersion: params.protocolVersion ?? "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: { name: DOOR, version: "1" },
        },
      });
    if (method === "ping") return send(id, { result: {} });
    if (method === "tools/list") return send(id, { result: { tools } });
    if (method === "tools/call") {
      const { ok, text } = callFn(String(params.name), params.arguments, allowed);
      return send(id, { result: { content: [{ type: "text", text }], isError: !ok } });
    }
    send(id, { error: { code: -32601, message: `The door has no ${method}.` } });
  });
}

if (import.meta.main) serve(process.argv.slice(2));
