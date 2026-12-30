# Project instructions

Built on [canon](https://github.com/trillium/canon), without the parts for Next.js, React and Supabase. TypeScript strict, Biome, Bun runtime, pnpm packages. No framework and no build step. The server makes the style with Tailwind v4 as it is asked for, from `src/web/style.css` and the classes in `src/web`; prefer utilities in the markup, and keep `@layer components` for widgets with many states.

## Commands

- `pnpm start` runs the page, and `pnpm start:map` runs it with the code map
- `pnpm run type-check` runs `tsc --noEmit`
- `pnpm run lint` runs Biome, the only linter and formatter
- `pnpm test` runs the unit tests with `bun test`
- `pnpm test:calls` and `pnpm test:page` hold real calls; they need the speech program, and Playwright's Chromium for the page
- `pnpm run check:enforcement` checks the table of rules below

## Layout

- `src/server` serves the page and carries a call; `src/speech` hears and speaks; `src/web` runs in the browser
- `src/shared` holds the types that both sides use
- `src/codemap` is the Files tab's view of all of this: see `docs/code-map.md`

## Conventions

- Every file opens with a comment that says what it is for. The Files tab shows it.
- The browser gets each file of `src/web` with its types taken out, so a new one needs a line in `PAGES` in `src/server/main.ts`.
- Nothing personal goes into the repository: settings live in `chatsworth.config.json`, and `data/` holds notes and downloads. Git ignores both.

## Enforcement

@ENFORCEMENT.md

Every binding rule in this project is enforced by a mechanism, named in `ENFORCEMENT.md`. The hooks and CI jobs there are the rules, so do not work around them with `--no-verify`.

## When corrected

When you are corrected, do not add a sentence to this file. Fix the class of mistake at the highest rung that works: code structure, then lint, hook, test or CI, and only then prose. Then add a row to `ENFORCEMENT.md`.
