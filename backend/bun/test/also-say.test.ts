import { expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const file = join(mkdtempSync(join(tmpdir(), "chatsworth-")), "config.json");
writeFileSync(file, JSON.stringify({ alsoSay: { quiet: ["Hush!"], nothing: ["never"] } }));

test("your own words reach the page's commands", () => {
  // The settings are read once, so this asks a page with settings of its own.
  const ask = `import { commandFor } from "./backend/bun/commands.ts";
    console.log(["hush", "be quiet", "never"].map((said) => commandFor(said)?.id ?? "none").join());`;
  const run = Bun.spawnSync([process.execPath, "-e", ask], {
    cwd: join(import.meta.dir, "../../.."),
    env: { ...process.env, CHATSWORTH_CONFIG: file },
  });
  expect(run.stdout.toString().trim()).toBe("quiet,quiet,none");
});
