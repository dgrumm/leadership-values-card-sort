# Values Cards (v3)

A group card sort for leadership values. Each person sorts a deck of value cards down to the
few that matter most to them, reflects privately each round, and chooses whether to share
their final cards and why on a shared wall.

This is the v3 rebuild, on the `v3` branch. It is built in slices; each slice has locked
checks in [`checks/`](checks/). Slice 0 is the foundation: one-address build, the rules
table, the screen flow, sample looks and the test harness. Most game screens still show
"not built yet".

## Run it

You need Node 22+ and pnpm 9 (`corepack enable` gives you pnpm).

```bash
pnpm install
pnpm secret:local   # writes party/.dev.vars with a random token secret (once)
pnpm build
pnpm start
```

Then open http://localhost:8787. The page, the API (`/api/...`) and the live socket
(`/api/session/<code>/ws`) all come from that one address.

- Sample looks: http://localhost:8787/samples.html
- Health check: http://localhost:8787/api/health

If the secret is missing, `pnpm start` stops and says how to fix it.

## Check it

```bash
pnpm gate        # lock, typecheck, lint, token lint, unit tests, browser tests
pnpm test:unit   # unit tests only
pnpm test:e2e    # browser tests: desktop Chrome, desktop Safari, iPhone Safari
```

Browser tests need Playwright's browsers (`pnpm exec playwright install --with-deps chromium webkit`).
CI runs the whole gate on every pull request and every push to `v3`.

## Layout

```
app/       the page (React, Vite, Tailwind tokens)
party/     the Worker and the session Durable Object (one per session)
shared/    message schemas, the rules table, the reducer, the screen flow
decks/     bundled decks
checks/    locked checks per slice, plus LOCK.json
e2e/       journeys/ (locked, user-level only) and visual/ (sample looks)
scripts/   preflight, lock and verdict checkers, token lint
.claude/   builder/critic roles and the hook that guards locked files
```
