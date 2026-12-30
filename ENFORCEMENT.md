# Enforcement

Every binding rule names the mechanism that enforces it. `pnpm run check:enforcement` (pre-commit and CI) verifies that
every named file exists and that no rule rests on `convention`, `review` or `audit` alone.

Kinds: `structure` (the mistake cannot be written), `lint`, `hook`, `ci`, `test`.

| Rule                                                                     | Kind      | Enforcer                                                    | Exception |
| ------------------------------------------------------------------------ | --------- | ----------------------------------------------------------- | --------- |
| Biome is the only linter and formatter; staged files are fixed on commit | hook      | `package.json` (lint-staged), `biome.json`                  | -         |
| Lint passes before merge                                                 | ci        | `.github/workflows/ci.yml`                                  | -         |
| TypeScript strict; types check before merge                              | structure | `tsconfig.json`, `.github/workflows/ci.yml`                 | -         |
| Only types that can be erased, so there is no build step                 | structure | `tsconfig.json`                                             | -         |
| Unit tests pass before merge                                             | ci        | `.github/workflows/ci.yml`                                  | -         |
| The code map serves page code exactly as Bun would, line for line        | test      | `backend/bun/test/erase.test.ts`                            | -         |
| No raw emoji in source; use Lucide                                       | hook      | `scripts/check-no-emoji.mjs`                                | -         |
| Commit messages follow `type(scope): description`                        | hook      | `.husky/commit-msg`                                         | -         |
| No direct pushes to `main` or `master`                                   | hook      | `.husky/pre-push`                                           | -         |
| pnpm is the only package manager; no foreign lock files                  | hook      | `.husky/pre-commit`                                         | -         |
| No secrets in a commit                                                   | hook      | `.husky/pre-commit`                                         | -         |
| Settings, certificates, notes and recordings stay out of git             | structure | `./.gitignore`                                              | -         |
| Prose is spell-checked                                                   | lint      | `cspell.json`, `.github/workflows/ci.yml`                   | -         |
| A frontend and a backend share only `contract/`                          | test      | `test/layout.test.ts`                                       | -         |
| A `feat` commit adds or changes an ability in `.capabilities`            | hook      | `.husky/commit-msg`                                         | -         |
| Every ability file is whole, listed, and names files that exist          | test      | `test/capabilities.test.ts`                                 | -         |
| Every rule above has an enforcer that exists; no exception has expired   | ci        | `scripts/check-enforcement.mjs`, `.github/workflows/ci.yml` | -         |
