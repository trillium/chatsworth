// Your own Talon commands, said to this page. The running Talon is asked which phrases it has loaded from the folders
// you name, and runs the action itself, so nothing is written twice and an edit to a .talon file carries over.
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname } from "node:path";
import type { Command } from "../../contract/messages.ts";
import { config } from "./config.ts";
import { digits, fits, keyOf, NUMBERS, ways } from "./talon-rules.ts";

/** A command as Talon holds it: the file it is in, its rule and its script. */
export type Row = [context: string, rule: string, script: string];
type Call = { row: Row; name: string; args: number | "number" | undefined };
export type TalonCommand = Command & { call: Call & { keys: string[] }; number?: number };

export type TalonSettings = {
  /** What starts Talon's REPL, such as ssh to the computer Talon runs on. With none, this is off. */
  command: string[];
  /** Folders of ~/.talon/user whose commands are brought in. */
  folders: string[];
  /** Where the last list is kept, so the phrases are known while that computer sleeps. */
  saved: string;
  /** Seconds the REPL stays open after an action: its delayed steps are dropped when it closes. */
  keepOpen?: number;
};

/** What went wrong, with the words to say about it. */
export class TalonError extends Error {
  say: string;
  constructor(message: string, say: string) {
    super(message);
    this.say = say;
  }
}

// Only a plain call of one of your actions is run: user.name(), user.name(2) or user.name(number_small).
const CALL = /^user\.([a-z0-9_]+)\((\d*|[a-z_]+)\)$/i;

/** The commands these rows make. A rule or script that is not this plain is left out. */
export function build(rows: Row[]): TalonCommand[] {
  return rows.flatMap((row) => {
    const [, rule, script] = row;
    const [, name, arg = ""] = CALL.exec(script.trim()) ?? [];
    const say = ways(rule);
    if (!name || !say) return [];
    const taken = NUMBERS.has(arg);
    if (arg && !taken && !/^\d+$/.test(arg)) return [];
    if (say.some((way) => way.split("#").length - 1 !== (taken ? 1 : 0))) return [];
    const args = taken ? "number" : arg ? Number(arg) : undefined;
    return {
      id: `talon ${rule}`,
      category: "Talon",
      say: say.map((way) => way.replace("#", "<number>")),
      does: `Your Talon command ${script}, run by Talon.`,
      call: { row, name, args, keys: say.map(keyOf) },
    };
  });
}

// Python as one line for the REPL, which takes one statement at a time.
const packed = (text: string) =>
  `__import__("base64").b64decode("${Buffer.from(text).toString("base64")}")`;
const literal = (value: unknown) => `__import__("json").loads(${packed(JSON.stringify(value))})`;
const FIND = `
from talon import registry
def loaded(prefixes):
    return [[str(c.path), v.rule.rule, v.script.code] for c in list(registry.contexts.values()) if str(c.path).startswith(prefixes) for v in list(c.commands.values())]
`;

// Sends Python to Talon's REPL. done() looks at each line that comes back, on either stream: Talon prints to both.
function repl<T>(command: string[], python: string, done: (line: string) => T | undefined) {
  return new Promise<T>((found, fail) => {
    const [program = "", ...args] = command;
    const child = spawn(program, args, { stdio: ["pipe", "pipe", "pipe"], timeout: 60000 });
    let out = "";
    let settled = false;
    const look = () => {
      for (const line of out.split("\n").slice(0, -1)) {
        if (settled) return;
        const value = done(line);
        if (value === undefined) continue;
        settled = true;
        found(value);
      }
    };
    const failed = (why: string, code?: number | null) => {
      if (settled) return;
      settled = true;
      const say =
        basename(program) === "ssh" && code === 255
          ? "I could not reach Talon's computer."
          : /Traceback|Error:/.test(out)
            ? "Talon could not run that."
            : "Talon is not answering.";
      fail(new TalonError(why, say));
    };
    for (const stream of [child.stdout, child.stderr])
      stream.on("data", (d) => {
        out += d;
        look();
      });
    child.stdin.on("error", () => {});
    child.on("error", (error) => failed(error.message));
    child.on("close", (code) => {
      out += "\n";
      look();
      const last = out.trim().split("\n").at(-1);
      failed(last || `the REPL stopped with code ${code}`, code);
    });
    child.stdin.end(`exec(${packed(python)}.decode())\n`);
  });
}

export function makeTalon({ command, folders, saved, keepOpen = 12 }: TalonSettings) {
  const on = command.length > 0 && folders.length > 0;
  const prefixes = folders.map((folder) => `user.${folder}.`);
  let commands: TalonCommand[] = [];
  let at = 0;
  let loading: Promise<void> | undefined;
  if (on)
    try {
      const rows: Row[] = JSON.parse(readFileSync(saved, "utf8"));
      commands = build(rows.filter(([context]) => prefixes.some((p) => context.startsWith(p))));
    } catch {} // none saved yet

  async function read() {
    const python = `import json${FIND}print("TALON " + json.dumps(loaded(tuple(${literal(prefixes)}))))\n`;
    const rows = await repl<Row[]>(command, python, (line) =>
      line.startsWith("TALON ") ? JSON.parse(line.slice(6)) : undefined,
    );
    if (!rows.length) return; // Talon may still be starting
    commands = build(rows);
    mkdirSync(dirname(saved), { recursive: true });
    writeFileSync(saved, JSON.stringify(rows));
  }

  /** Asks again when the list is older than maxAge. When Talon can't be asked, the last list stays. */
  function refresh(maxAge = 0) {
    if (!on) return Promise.resolve();
    if (loading || Date.now() - at < maxAge) return loading ?? Promise.resolve();
    loading = read()
      .catch((error) => console.error("talon list not read:", error.message))
      .finally(() => {
        at = Date.now();
        loading = undefined;
      });
    return loading;
  }

  /** The command these words are, with its number. Word for word, like the page's own. */
  function match(text: string): TalonCommand | undefined {
    const said = digits(text);
    for (const one of commands)
      for (const key of one.call.keys) {
        const found = fits(said, key);
        if (found) return { ...one, say: [said], ...found };
      }
  }

  /** Runs it, if Talon still has it as it was read. Done once the action has returned. */
  async function run({ call, number }: TalonCommand) {
    const args = call.args === "number" ? [number] : call.args === undefined ? [] : [call.args];
    const python = `import time
from talon import actions${FIND}
row, name, args = ${literal([call.row, call.name, args])}
if row not in loaded(row[0]):
    print("TALON gone")
else:
    getattr(actions.user, name)(*args)
    print("TALON ran", flush=True)
    time.sleep(${keepOpen})
`;
    const what = await repl(command, python, (line) =>
      line === "TALON ran" || line === "TALON gone" ? line : undefined,
    );
    if (what === "TALON ran") return "Talon ran it."; // its actions don't say whether they worked
    void refresh();
    return "Talon no longer has that command.";
  }

  return { commands: () => commands, refresh, match, run };
}

export const talon = makeTalon(config.talon);
