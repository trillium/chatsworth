# Your own words for commands

## Purpose

Add words for the page's commands.

## Behavior

1. `alsoSay` in the settings names a command by id and lists more words.
2. An id that does not exist is ignored.

## Example

`{ "quiet": ["hush"] }`

## Where it lives

- Backend: `backend/bun/commands.ts`, `backend/bun/config.ts`
- Tests: `backend/bun/test/also-say.test.ts`
