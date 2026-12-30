// The page's style, made by Tailwind from style.css and the classes the page uses. Made anew when a page file changes,
// so there is nothing to build beforehand.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compile } from "tailwindcss";
import { config } from "./config.ts";

const PAGE = `${config.frontend}/`;
const TAILWIND = fileURLToPath(import.meta.resolve("tailwindcss/index.css"));

async function load(id: string, base: string) {
  const path = id === "tailwindcss" ? TAILWIND : resolve(base, id);
  return { path, base: dirname(path), content: readFileSync(path, "utf8") };
}

/** Every word in the page's files that could be a class. Tailwind leaves out those that are none. */
const words = (text: string) => text.match(/[^\s"'`{}$]+/g) ?? [];

export async function makeStyle() {
  const css = readFileSync(`${PAGE}style.css`, "utf8");
  const { build } = await compile(css, { base: PAGE, loadStylesheet: load });
  const files = readdirSync(PAGE).filter((name) => /\.(html|ts)$/.test(name));
  return build(files.flatMap((name) => words(readFileSync(PAGE + name, "utf8"))));
}

let made: { of: string; style: Promise<string> } | undefined;
export function style() {
  const of = readdirSync(PAGE)
    .map((name) => statSync(PAGE + name).mtimeMs)
    .join();
  if (made?.of !== of) made = { of, style: makeStyle() };
  return made.style;
}
