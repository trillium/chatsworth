// The click detector: a program of your own, named in the settings, that hears the microphone and says which sound
// it was. It reads 16 kHz 16-bit mono sound and prints one JSON object per line.
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { config } from "./config.ts";

/** `t` counts seconds of sound. `near` names a sound that was almost clear enough. */
export type Heard = { t: number; sound?: string; near?: string; power?: number; prob?: number };

function louder(pcm: Buffer, boost: number) {
  if (boost === 1) return pcm;
  const out = Buffer.from(pcm);
  for (let i = 0; i + 1 < out.length; i += 2)
    out.writeInt16LE(Math.max(-32768, Math.min(32767, out.readInt16LE(i) * boost)), i);
  return out;
}

/** Nothing when the settings name no detector. `lost` is called if the program can't run or ends by itself. */
export function openDetector(tell: (heard: Heard) => void, lost: () => void) {
  const [command, ...args] = config.clicks.command;
  if (!command) return undefined;
  const child = spawn(command, args, { stdio: ["pipe", "pipe", "ignore"] });
  let open = true;
  const gone = () => {
    if (open) lost();
    open = false;
  };
  child.on("error", gone);
  child.on("exit", gone);
  child.stdin.on("error", () => {});
  createInterface({ input: child.stdout }).on("line", (line) => {
    try {
      const heard: Heard = JSON.parse(line);
      if (heard.sound || heard.near) tell(heard);
    } catch {
      /* not one of its lines */
    }
  });
  return {
    hear(pcm: Buffer, boost: number) {
      if (open) child.stdin.write(louder(pcm, boost));
    },
    close() {
      open = false;
      child.kill();
    },
  };
}
