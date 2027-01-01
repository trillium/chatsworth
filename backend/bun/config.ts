// Settings: what is written here, then chatsworth.config.json, then a few environment variables.
// chatsworth.config.example.json shows every one.
import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Program, Sounds } from "../../contract/messages.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const FILE = resolve(ROOT, process.env.CHATSWORTH_CONFIG ?? "chatsworth.config.json");
type Given = {
  host?: string;
  port?: number;
  addresses?: string[];
  cert?: string;
  key?: string;
  data?: string;
  frontend?: string;
  claude?: { command?: string; models?: string[] };
  ollama?: { url?: string; models?: string[] };
  tiny?: { url?: string; ssh?: string; models?: string[] };
  base?: { url?: string; model?: string; fallback?: string };
  smart?: { model?: string; local?: string; turns?: number };
  keepMisses?: boolean;
  warm?: boolean;
  tools?: Program[];
  alsoSay?: Record<string, string[]>;
  talon?: { command?: string[]; folders?: string[]; spelled?: Record<string, string> };
  clicks?: { command?: string[]; sounds?: Partial<Sounds> };
  samples?: { sounds?: string[]; seconds?: number; trainer?: string };
};
const given: Given = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : {};
const DATA = resolve(ROOT, given.data ?? "data");

// Which folder of frontend/ the page comes from.
const NAME = process.env.CHATSWORTH_FRONTEND ?? given.frontend ?? "web";
const FRONTEND = resolve(ROOT, "frontend", NAME);
if (!existsSync(join(FRONTEND, "served.json")))
  throw new Error(`no frontend named "${NAME}": frontend/${NAME}/served.json is missing`);

const SOUNDS: Sounds = {
  start: ["cluck"],
  stop: ["tongue-click"],
  repeat: ["lip-pop"],
  ...given.clicks?.sounds,
};

export const config = {
  host: given.host ?? "localhost", // only for the address printed at the start
  port: Number(process.env.CHATSWORTH_PORT ?? given.port ?? 4400),
  addresses: given.addresses ?? ["127.0.0.1"], // this computer only
  cert: given.cert && resolve(ROOT, given.cert),
  key: given.key && resolve(ROOT, given.key),
  frontend: FRONTEND,
  speech: resolve(DATA, "speech"),
  warm: given.warm ?? false, // whether the speech program starts with the page, not with the first call
  workspace: resolve(DATA, "brain"),
  claude: { command: "claude", models: ["sonnet", "opus", "haiku"], ...given.claude },
  ollama: { url: "http://127.0.0.1:11434", models: ["qwen3-coder:30b"], ...given.ollama },
  tiny: { url: "http://127.0.0.1:11434", ssh: "", models: ["qwen2.5:0.5b"], ...given.tiny },
  // The base level files what you say: a local model makes the calls, and a stand-in takes over when it can't: Claude while hosted
  // models are on, and a local model while they are off.
  base: {
    url: given.base?.url ?? given.ollama?.url ?? "http://127.0.0.1:11434",
    model: given.base?.model ?? given.ollama?.models?.[0] ?? "qwen3-coder:30b",
    fallback: given.base?.fallback ?? "haiku",
  },
  // The planner, and how many turns "agent smart context" reaches back when you name no number.
  // Its local model stands in while hosted models are off; with none named, the largest one in Ollama.
  smart: {
    model: given.smart?.model ?? "opus",
    local: given.smart?.local,
    turns: given.smart?.turns ?? 6,
  },
  tools: given.tools ?? [], // none are built in
  alsoSay: given.alsoSay ?? {}, // more words for the page's own commands, by id
  talon: {
    command: given.talon?.command ?? [], // with none, Talon is left alone
    folders: given.talon?.folders ?? [],
    spelled: given.talon?.spelled ?? {}, // how speech to text writes a word, and how your rule does
    saved: resolve(DATA, "talon.json"),
  },
  clicks: {
    command: given.clicks?.command ?? [], // with none, the page has buttons for the same
    sounds: SOUNDS,
  },
  // Rounds of sound that a call asks for, and the trainer that makes a model of them. With none, they are only kept.
  samples: {
    sounds: given.samples?.sounds?.map((name) => [name]) ?? Object.values(SOUNDS),
    seconds: given.samples?.seconds ?? 10,
    trainer: given.samples?.trainer ?? "",
    folder: resolve(process.env.CHATSWORTH_SAMPLES ?? resolve(DATA, "samples")),
  },
  sounds: resolve(DATA, "sounds.jsonl"), // clicks that were heard, for tuning a detector
  misses: {
    on: given.keepMisses ?? false,
    folder: resolve(process.env.CHATSWORTH_MISSES ?? resolve(DATA, "misses")),
  },
  picks: resolve(process.env.CHATSWORTH_PICKS ?? resolve(DATA, "picks.json")), // who answers, and the other picks
  notes: resolve(process.env.CHATSWORTH_NOTES ?? resolve(DATA, "notes.jsonl")),
  log: resolve(process.env.CHATSWORTH_LOG ?? resolve(DATA, "log.jsonl")), // what was said in every call
  records: resolve(process.env.CHATSWORTH_RECORDS ?? resolve(DATA, "records.jsonl")), // what the base level filed
};
