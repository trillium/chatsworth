// The gate in front of every hosted start. Claude Code is started only through `startHosted`, which refuses while the
// switch is off; `setBrain` in call.ts decides once which brain a call gets. Switching off ends every hosted chat that
// is open, at once.
import { type ChildProcess, type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { config } from "./config.ts";
import { onPicks, picks } from "./picks.ts";

export const HOSTED_OFF = "Hosted models are off. Say hosted on.";
/** A hosted start was asked for while the switch was off. */
export class HostedOff extends Error {
  constructor() {
    super(HOSTED_OFF);
  }
}

export const hostedOn = () => picks().hosted;

const open = new Set<ChildProcess>();
/** Every program of a hosted model begins here. */
export function startHosted(args: string[], options: { cwd: string; env: NodeJS.ProcessEnv }) {
  if (!hostedOn()) throw new HostedOff();
  const child: ChildProcessWithoutNullStreams = spawn(config.claude.command, args, {
    ...options,
    stdio: ["pipe", "pipe", "pipe"],
  });
  open.add(child);
  child.once("close", () => open.delete(child));
  return child;
}

let was = hostedOn();
let offs = 0;
/** How many times the switch has gone off. A hosted chat made before the latest one is dead. */
export const hostedEpoch = () => offs;
onPicks((now) => {
  if (was && !now.hosted) {
    offs++;
    for (const child of open) child.kill();
  }
  was = now.hosted;
});

type Tags = { models?: { name: string; size?: number }[] };
/** The largest model Ollama holds: its size on disk stands for its strength until they are compared. */
export const largest = (tags: Tags) =>
  tags.models?.reduce<{ name: string; size?: number } | undefined>(
    (best, one) => ((one.size ?? 0) > (best?.size ?? -1) ? one : best),
    undefined,
  )?.name;

let known: string | undefined;
export const look = () =>
  fetch(`${config.ollama.url}/api/tags`, { signal: AbortSignal.timeout(3000) })
    .then((r) => r.json() as Promise<Tags>)
    .then((tags) => {
      known = largest(tags) ?? known;
    })
    .catch(() => {});
/** The strongest local model, for the planner and the stand-in while hosted models are off. Ollama is asked as the
 * server starts, and again at each use so a model pulled later is found. */
export function strongestLocal() {
  void look();
  return config.smart.local ?? known ?? config.ollama.models[0] ?? config.base.model;
}

void look();
