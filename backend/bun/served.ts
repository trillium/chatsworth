// Which files of the chosen frontend a browser may ask for, and at which path. Its served.json lists them.
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Where a listed file is served. A file of a frontend beside this one, like "../web/app.ts", gets the path it has
 * there, so its own imports still work. Other files from outside keep the path they have in the repository.
 */
export const pathOf = (file: string) =>
  new URL(file.replace(/^\.\.\/[^./][^/]*\//, ""), "http://page/").pathname;

/** The files that a frontend's folder lists. */
export const listed = (folder: string): string[] =>
  JSON.parse(readFileSync(join(folder, "served.json"), "utf8"));

/** Each path a browser may ask for, with its file. "/" is the frontend's index.html. */
export const pagesOf = (folder: string) =>
  new Map([["/", "index.html"], ...listed(folder).map((file) => [pathOf(file), file] as const)]);
