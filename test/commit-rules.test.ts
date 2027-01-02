// The commit rules refuse what they name and let through what they keep, each shown once; main stays locked.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type CommitFacts, checkCommit } from "../scripts/commit-rules.ts";

const root = join(import.meta.dir, "..");

// Fixture text is built from pieces so that this file does not name personal details itself.
const homeFolder = `/${"Users"}/alice/notes`;
const privateAddress = `${"192."}168.1.20`;

const facts = (over: Partial<CommitFacts> = {}): CommitFacts => ({
  message: "chore(rules): tidy the notes",
  files: ["src/notes.ts"],
  added: "const count = 1;",
  agent: false,
  privateTerms: [],
  ...over,
});

describe("no_private", () => {
  test("refuses a home folder in added text", () => {
    expect(checkCommit(facts({ added: `const p = "${homeFolder}";` }), ["no_private"])).not.toEqual(
      [],
    );
  });
  test("refuses a private address in the message", () => {
    expect(
      checkCommit(facts({ message: `fix(x): reach ${privateAddress}` }), ["no_private"]),
    ).not.toEqual([]);
  });
  test("refuses a private detail from the settings, in a file name", () => {
    const f = facts({ files: ["notes/Dana.md"], privateTerms: ["dana"] });
    expect(checkCommit(f, ["no_private"])).not.toEqual([]);
  });
  test("lets a clean commit through", () => {
    expect(checkCommit(facts(), ["no_private"])).toEqual([]);
  });
});

describe("test_with_fix", () => {
  test("refuses a fix that changes no test", () => {
    expect(
      checkCommit(facts({ message: "fix(cart): keep the total" }), ["test_with_fix"]),
    ).not.toEqual([]);
  });
  test("lets a fix through that changes a test", () => {
    const f = facts({
      message: "fix(cart): keep the total",
      files: ["src/cart.ts", "test/cart.test.ts"],
    });
    expect(checkCommit(f, ["test_with_fix"])).toEqual([]);
  });
});

describe("name_model", () => {
  test("refuses an agent's commit that names no model", () => {
    expect(checkCommit(facts({ agent: true }), ["name_model"])).not.toEqual([]);
  });
  test("lets an agent's commit through that names its model", () => {
    const f = facts({ agent: true, message: "chore(rules): tidy\n\nModel: Haiku 5.5" });
    expect(checkCommit(f, ["name_model"])).toEqual([]);
  });
});

describe("main_locked", () => {
  // The ruleset is applied on GitHub; these checks keep its file whole.
  const jobNames = [
    ...readFileSync(join(root, ".github/workflows/ci.yml"), "utf8").matchAll(/^ {4}name: (.+)$/gm),
  ].map((m) => m[1] ?? "");
  const problems = (ruleset: { rules: { type: string; parameters?: unknown }[] }): string[] => {
    const out: string[] = [];
    const pr = ruleset.rules.find((r) => r.type === "pull_request") as
      | { parameters: { required_approving_review_count: number } }
      | undefined;
    if (!pr) out.push("no pull request rule: a direct push would pass");
    else if (pr.parameters.required_approving_review_count !== 0)
      out.push("asks for an approving review");
    const checks = ruleset.rules.find((r) => r.type === "required_status_checks") as
      | { parameters: { required_status_checks: { context: string }[] } }
      | undefined;
    const contexts = checks?.parameters.required_status_checks.map((c) => c.context) ?? [];
    for (const name of jobNames)
      if (!contexts.includes(name)) out.push(`CI job "${name}" is not required`);
    return out;
  };
  test("refuses a ruleset that lets a direct push to main through", () => {
    expect(problems({ rules: [{ type: "non_fast_forward" }] })).not.toEqual([]);
  });
  test("keeps the ruleset that locks main", () => {
    const ruleset = JSON.parse(readFileSync(join(root, ".github/rulesets/main.json"), "utf8"));
    expect(problems(ruleset)).toEqual([]);
  });
});
