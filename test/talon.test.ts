import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { COMMANDS, commandFor } from "../src/server/commands.ts";
import { build, makeTalon, type Row } from "../src/server/talon.ts";
import { digits, ways } from "../src/server/talon-rules.ts";

const file = "user.home.lamps.talon";
const ROWS: Row[] = [
  [file, "kitchen lights [(toggle | switch)]", "user.lamps_toggle()"],
  [file, "kitchen lights off", "user.lamps_off()"],
  [file, "kitchen lights <number_small>", "user.lamps_percent(number_small)"],
  [file, "radio (one | first)", "user.radio(1)"],
];

// A stand-in for Talon's REPL: it has the rows above, and writes down each action instead of doing it.
const STANDIN = `
import json, sys, types
log, rows = sys.argv[1], json.loads(sys.argv[2])
class Box:
    def __init__(self, **kw): self.__dict__.update(kw)
class User:
    def __getattr__(self, name):
        def call(*args):
            if name == "lamps_off": raise RuntimeError("no lamp")
            open(log, "a").write(json.dumps([name, list(args)]) + "\\n")
        return call
contexts = {}
for path, rule, code in rows:
    ctx = contexts.setdefault(path, Box(path=path, commands={}))
    ctx.commands[rule] = Box(rule=Box(rule=rule), script=Box(code=code))
talon = types.ModuleType("talon")
talon.registry, talon.actions = Box(contexts=contexts), Box(user=User())
sys.modules["talon"] = talon
sys.stdout = sys.stderr # Talon's own REPL prints there
exec(sys.stdin.read(), {})
`;

function standin(rows = ROWS) {
  const dir = mkdtempSync(join(tmpdir(), "talon-"));
  const log = join(dir, "calls");
  const saved = join(dir, "talon.json");
  const command = ["python3", "-c", STANDIN, log, JSON.stringify(rows)];
  const settings = { command, folders: ["home"], saved, keepOpen: 0 };
  const calls = () =>
    existsSync(log)
      ? readFileSync(log, "utf8")
          .trim()
          .split("\n")
          .map((l) => JSON.parse(l))
      : [];
  return { settings, calls };
}

test("Talon's phrases are read, and each way of saying one runs its action", async () => {
  const { settings, calls } = standin();
  const talon = makeTalon(settings);
  expect(talon.match("kitchen lights off")).toBeUndefined(); // nothing until the list is read
  await talon.refresh();
  expect(talon.commands()).toHaveLength(4);
  const said = [
    "Kitchen lights.",
    "kitchen lights switch",
    "kitchen lights twenty-five",
    "radio 1",
  ];
  for (const words of said) {
    const command = talon.match(words);
    if (!command) throw new Error(`not matched: ${words}`);
    expect(await talon.run(command)).toBe("Talon ran it.");
  }
  expect(calls()).toEqual([
    ["lamps_toggle", []],
    ["lamps_toggle", []],
    ["lamps_percent", [25]],
    ["radio", [1]],
  ]);
});

test("only the words of a rule match, and the page's own commands keep theirs", async () => {
  const talon = makeTalon(standin().settings);
  await talon.refresh();
  for (const words of ["off", "kitchen lights 100", "are the kitchen lights off", "radio two"])
    expect(talon.match(words)).toBeUndefined();
  for (const command of COMMANDS)
    for (const say of command.say) expect(commandFor(say)?.id).toBe(command.id);
});

test("the last list is kept, a lost command is not run, and a failure is said", async () => {
  const first = standin();
  const talon = makeTalon(first.settings);
  await talon.refresh();
  const off = talon.match("kitchen lights off");
  const radio = talon.match("radio first");
  if (!off || !radio) throw new Error("not matched");
  await expect(talon.run(off)).rejects.toMatchObject({ say: "Talon could not run that." });
  const gone = makeTalon({ ...standin([]).settings, saved: first.settings.saved });
  expect(await gone.run(radio)).toBe("Talon no longer has that command.");
  const silent = makeTalon({ ...first.settings, command: ["true"] });
  expect(silent.commands()).toHaveLength(4); // from the file, before Talon answers
  await expect(silent.run(radio)).rejects.toMatchObject({ say: "Talon is not answering." });
});

test("with no command or no folder, Talon is left alone", async () => {
  const { settings } = standin();
  for (const off of [{ command: [] }, { folders: [] }]) {
    const talon = makeTalon({ ...settings, ...off });
    await talon.refresh();
    expect(talon.commands()).toEqual([]);
  }
});

test("rules and numbers are read as they are said", () => {
  expect(ways("a [b] (c | d e)")).toEqual(["a c", "a d e", "a b c", "a b d e"]);
  expect(digits("Twenty one, nineteen, one.")).toBe("21 19 1");
  const odd: Row[] = [
    [file, "say <user.text>", "user.say(text)"],
    [file, "boom", 'key("cmd-q")'],
    [file, "two things", "user.a()\nuser.b()"],
    [file, "open {user.apps}", "user.open()"],
    [file, "dim <number_small>", "user.dim()"],
  ];
  expect(build(odd)).toEqual([]);
});
