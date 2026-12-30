# Install it as an app

## Purpose

Open the page from the home screen.

## Behavior

1. The browser can install the page.
2. When the server can't be reached, the installed page opens and says so.

## Example

Stop the server, then open the app.

## Where it lives

- Backend: `backend/bun/main.ts`
- Frontend: `frontend/web/sw.ts`, `frontend/web/app.webmanifest`, `frontend/web/unreachable.html`
- Tests: `e2e/page.ts`
