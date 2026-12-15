# Values Cards v3

Group card sort for leadership values. Work happens on the `v3` branch. Never push to `main`
or merge; the owner does that.

## How work is done: planner, builder, critic

- **Planner** writes a slice's checks and its journey tests before any code. The owner
  approves them, then they are locked (`checks/`, `e2e/journeys/`, `checks/LOCK.json`).
- **Builder** writes code until every check passes. It cannot change locked files: the
  `protect-locked` hook blocks it, and `pnpm verify:lock` fails CI on any unapproved change.
  If a check can't be met as written, stop and ask the owner with the reason.
- **Critic** plays the built app like a user and writes a verdict per check
  (`node scripts/verify-verdict.mjs`). It cannot change code; the hook blocks every edit and
  every shell write outside `/tmp/critic`. A pass with no screenshot, trace or log is rejected.

Changing a locked file needs the owner's approval, then
`node scripts/verify-lock.mjs --relock --approved-by "<owner>" --note "<why>"`, run by a person.

## Tenets

1. **One writer.** The session Durable Object owns shared state. Clients send intents.
2. **Every message is checked** against its schema on both ends. State carries a version; a
   gap asks for a fresh snapshot.
3. **The rules table is data** (`shared/src/protocol/intent-table.ts`). The reducer reads it.
4. **Screens come from one player state** (`shared/src/flow/player-flow.ts`). No saved flags;
   only `app/src/session/credentials.ts` touches storage.
5. **Tokens or it doesn't merge.** Colours, fonts and radii come from `app/src/theme/`.
   The look is Evening (picked Dec 14). A picker for more looks may come after the 12-player
   test, so nothing may hard-code a colour or font. Reference pictures live in
   `e2e/visual/reference.spec.ts-snapshots/`; only a change to `e2e/visual/picked-style.txt`
   re-takes them.
6. **Privacy.** Unrevealed choices stay on the device; reveals carry deck indices only.
7. **One address.** The Worker serves the page, the API and the socket.

## Gate

`pnpm gate` runs the lock check, typecheck, lint, token lint, unit tests and browser tests
(desktop Chrome, desktop Safari, iPhone Safari). Journey tests may only use the UI: no API
calls, test hooks, test ids or dev-only buttons (lint enforces this).
