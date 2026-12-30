// node:fs/promises, taking note of each file of this folder that the page reads.
import * as fs from "node:fs/promises";
import { noting } from "../core.ts";

export * from "node:fs/promises";
export const readFile = noting(fs.readFile);
