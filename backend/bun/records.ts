// What the base level files for you: each thing worth keeping, in your own words, under a topic.
// One JSON object per line, like the notes.
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { plain } from "./commands.ts";
import { config } from "./config.ts";
import { alike } from "./letters.ts";

export const KINDS = ["note", "task", "idea"] as const;
export type Kept = {
  id: string;
  at: string;
  topic: string;
  kind: (typeof KINDS)[number];
  text: string;
};

/** Where a thing goes when no topic was named. */
export const INBOX = "inbox";
const NEAR = 0.75; // how alike a topic's name has to be to what was asked for

/** A topic as it is kept: lower case and without marks, so that "Garden." and "garden" are one. */
export const topicOf = (name: string) => plain(name) || INBOX;

export function keep(given: { text: string; topic?: string; kind?: string }): Kept {
  const kind = KINDS.find((k) => k === given.kind) ?? "note";
  // "pet" and "pets" are one topic: whichever was there first.
  const name = topicOf(given.topic ?? "");
  const same = topics().find(
    ({ topic }) => [`${name}s`, name].includes(topic) || `${topic}s` === name,
  );
  const kept: Kept = {
    id: randomUUID().slice(0, 8),
    at: new Date().toISOString(),
    topic: same?.topic ?? name,
    kind,
    text: given.text.trim(),
  };
  mkdirSync(dirname(config.records), { recursive: true });
  appendFileSync(config.records, `${JSON.stringify(kept)}\n`);
  return kept;
}

/** Everything that was filed, oldest first. */
export function readKept(): Kept[] {
  if (!existsSync(config.records)) return [];
  return readFileSync(config.records, "utf8")
    .split("\n")
    .filter(Boolean)
    .flatMap((line) => {
      try {
        return [JSON.parse(line) as Kept];
      } catch {
        return [];
      }
    });
}

/** Each topic and how much is under it, the fullest first. */
export function topics() {
  const counts = new Map<string, number>();
  for (const { topic } of readKept()) counts.set(topic, (counts.get(topic) ?? 0) + 1);
  return [...counts].map(([topic, count]) => ({ topic, count })).sort((a, b) => b.count - a.count);
}

/** What is under a topic. A name that is nearly a topic's finds that topic. */
export function under(name: string): { topic: string; kept: Kept[] } | undefined {
  const wanted = topicOf(name);
  const all = readKept();
  const [nearest] = topics()
    .map(({ topic }) => ({ topic, score: topic === wanted ? 2 : alike(wanted, topic) }))
    .filter(({ score }) => score >= NEAR)
    .sort((a, b) => b.score - a.score);
  if (!nearest) return undefined;
  return { topic: nearest.topic, kept: all.filter((kept) => kept.topic === nearest.topic) };
}
