#!/usr/bin/env bun
// The commit rules: what a commit's message, file names and added text must hold to go in.
// The commit-msg hook checks the commit being made; CI checks each commit of a pull request for
// personal details. Usage: bun scripts/commit-rules.ts --message <file> [--private <config>]
// or bun scripts/commit-rules.ts --range <base>..<head>. Exits 1 when a commit is refused.
// See docs/decisions.md for why each rule is here.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

export type Rule = "no_private" | "test_with_fix" | "name_model";

export interface CommitFacts {
  message: string;
  files: string[];
  // the lines this commit adds, without the leading plus sign
  added: string;
  // true when an agent made the commit (it sets variables such as CLAUDECODE)
  agent: boolean;
  // the person's own words to keep out of commits, from the private settings only
  privateTerms: string[];
}

const ALL_RULES: Rule[] = ["no_private", "test_with_fix", "name_model"];

// Patterns for personal details: home folders, private network names and private addresses.
// Written so that this file does not match its own patterns.
const PERSONAL_PATTERNS: { what: string; pattern: RegExp }[] = [
  { what: "a home folder", pattern: /\/Users\/[A-Za-z0-9._-]+/ },
  { what: "a home folder", pattern: /\/home\/[a-z_][a-z0-9_-]*/ },
  { what: "a Windows home folder", pattern: /C:\\Users\\/i },
  { what: "a private network name", pattern: /\.ts\.net\b/ },
  { what: "a private network name", pattern: /\b[\w-]+\.local\b/ },
  { what: "a private address", pattern: /\b10\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/ },
  { what: "a private address", pattern: /\b192\.168\.\d{1,3}\.\d{1,3}\b/ },
  { what: "a private address", pattern: /\b172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}\b/ },
  {
    what: "a private address",
    pattern: /\b100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}\b/,
  },
];

// A test file: a *.test or *.spec file, or anything under test/ or e2e/.
const TEST_FILE = /(\.test\.|\.spec\.)[cm]?[jt]sx?$|^(test|e2e)\//;

export function checkCommit(facts: CommitFacts, rules: Rule[] = ALL_RULES): string[] {
  const problems: string[] = [];
  const type = facts.message.match(/^([a-z]+)(\([^)]*\))?!?:/)?.[1];

  if (rules.includes("no_private")) {
    const text = [facts.message, facts.files.join("\n"), facts.added].join("\n");
    const seen = new Set<string>();
    for (const { what, pattern } of PERSONAL_PATTERNS) {
      if (pattern.test(text) && !seen.has(what)) {
        seen.add(what);
        problems.push(`names ${what}`);
      }
    }
    const lower = text.toLowerCase();
    for (const term of facts.privateTerms) {
      if (term && lower.includes(term.toLowerCase()))
        problems.push("names a private detail from your settings");
    }
  }

  if (
    rules.includes("test_with_fix") &&
    type === "fix" &&
    !facts.files.some((f) => TEST_FILE.test(f))
  ) {
    problems.push("a fix must change a test (a *.test file, or something under test/ or e2e/)");
  }

  if (rules.includes("name_model") && facts.agent) {
    const namesModel =
      /^Model: \S/m.test(facts.message) ||
      /^Co-Authored-By: Claude (Fable|Opus|Sonnet|Haiku)\b/m.test(facts.message);
    if (!namesModel)
      problems.push("an agent's commit must name the model, as a line `Model: <name>`");
  }

  return problems;
}

function git(args: string[]): string {
  return execFileSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

function privateTermsFrom(configPath: string | undefined): string[] {
  if (!configPath || !existsSync(configPath)) return [];
  const config = JSON.parse(readFileSync(configPath, "utf8")) as { privateTerms?: unknown };
  return Array.isArray(config.privateTerms)
    ? config.privateTerms.filter((t): t is string => typeof t === "string")
    : [];
}

function addedLines(diff: string): string {
  return diff
    .split("\n")
    .filter((line) => line.startsWith("+") && !line.startsWith("+++"))
    .map((line) => line.slice(1))
    .join("\n");
}

function agentMade(): boolean {
  return Boolean(process.env.CLAUDECODE || process.env.CLAUDE_CODE_ENTRYPOINT);
}

function stagedMode(messageFile: string, privateConfig: string | undefined): number {
  const files = git(["diff", "--cached", "--name-only", "--diff-filter=ACMR"])
    .split("\n")
    .filter(Boolean);
  const facts: CommitFacts = {
    message: readFileSync(messageFile, "utf8"),
    files,
    added: addedLines(git(["diff", "--cached", "-U0"])),
    agent: agentMade(),
    privateTerms: privateTermsFrom(privateConfig),
  };
  const problems = checkCommit(facts);
  for (const p of problems) console.error(`error: this commit ${p}.`);
  return problems.length > 0 ? 1 : 0;
}

// CI: the patterns only. The private settings are not in the repository, so CI has no list.
function rangeMode(range: string): number {
  let failed = 0;
  const shas = git(["rev-list", "--reverse", range]).split("\n").filter(Boolean);
  for (const sha of shas) {
    const facts: CommitFacts = {
      message: git(["log", "-1", "--format=%B", sha]),
      files: git(["diff-tree", "--no-commit-id", "--name-only", "-r", "--root", sha])
        .split("\n")
        .filter(Boolean),
      added: addedLines(git(["show", "--format=", "-U0", sha])),
      agent: false,
      privateTerms: [],
    };
    const problems = checkCommit(facts, ["no_private"]);
    if (problems.length > 0) {
      failed++;
      for (const p of problems) console.error(`error: commit ${sha.slice(0, 12)} ${p}.`);
    }
  }
  return failed > 0 ? 1 : 0;
}

function option(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const range = option(argv, "--range");
  const messageFile = option(argv, "--message");
  if (range) process.exit(rangeMode(range));
  if (messageFile) process.exit(stagedMode(messageFile, option(argv, "--private")));
  console.error(
    "usage: bun scripts/commit-rules.ts --message <file> [--private <config>] | --range <base>..<head>",
  );
  process.exit(2);
}
