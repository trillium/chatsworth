// Programs of your own that a spoken command runs, with no model in between. The settings name them; none are built in.
// One that reads a list prints a JSON array of { title, description }, and is read out an item at a time.
import { spawn } from "node:child_process";
import type { Program } from "../../contract/messages.ts";

export type Item = { title: string; description?: string };
/** What to read out, and for a list the item behind each part. */
export type Found = { parts: string[]; items?: Item[] };

const LONGEST = 260; // letters read before the voice waits

function run([command = "", ...args]: string[]) {
  return new Promise<string>((done, fail) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], timeout: 15000 });
    let out = "";
    let trouble = "";
    child.stdout.on("data", (d) => {
      out += d;
    });
    child.stderr.on("data", (d) => {
      trouble += d;
    });
    child.on("error", fail);
    child.on("close", (code) => {
      if (code === 0) return done(out.trim());
      fail(new Error(trouble.trim().split("\n").at(-1) || `${command} stopped with code ${code}`));
    });
  });
}

// Text as something to listen to: no links and no markup.
const spoken = (text: string) =>
  text
    .replace(/https?:\/\/\S+/g, "a link")
    .replace(/[*_`#>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
const ended = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

/** Runs the program. Its own words, or `done`, say how that went. */
export async function use(tool: Program): Promise<Found> {
  const out = await run(tool.command);
  if (tool.reads !== "list") return { parts: [tool.done ?? (spoken(out) || "Done.")] };
  const items: Item[] = JSON.parse(out);
  if (!items.length) return { parts: [tool.none ?? "There is nothing on that list."] };
  const start = ended(`${items.length} ${tool.start ?? "on the list"}`);
  const titles = items.map(({ title }, i) => `${i + 1}: ${ended(spoken(title))}`);
  return { items, parts: [`${start} ${titles[0]}`, ...titles.slice(1)] };
}

/** One item's own text, a few sentences at a time. */
export function details({ description = "" }: Item) {
  const parts: string[] = [];
  for (const paragraph of description
    .split(/\n\s*\n/)
    .map(spoken)
    .filter(Boolean)) {
    let part = "";
    for (const sentence of paragraph.match(/.+?(?:[.!?](?=\s)|$)/g) ?? []) {
      if (part && part.length + sentence.length > LONGEST) {
        parts.push(ended(part.trim()));
        part = "";
      }
      part += sentence;
    }
    if (part.trim()) parts.push(ended(part.trim()));
  }
  return parts.length ? parts : ["It has no text besides its title."];
}
