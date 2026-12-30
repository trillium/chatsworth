// node:fs, taking note of each file of this folder that the page reads.
import * as fs from "node:fs";
import { noting } from "../core.ts";

export * from "node:fs";
export const readFileSync = noting(fs.readFileSync);
export const readFile = noting(fs.readFile);
export const createReadStream = noting(fs.createReadStream);
