// node:child_process, following each program that the page starts.
import * as programs from "node:child_process";
import { following } from "../programs.ts";

export * from "node:child_process";
export const spawn = following(programs.spawn);
export const execFile = following(programs.execFile);
