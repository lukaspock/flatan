# Catan: Seas & Conquest

Browser-based multiplayer strategy game inspired by Catan: archipelago map, ships, armies, fog of
war. See [Plan.md](Plan.md) for the full specification. Current state: **M0 scaffold** (lobby works,
no gameplay yet).

## Requirements

Node.js 20 or newer (developed on Node 24) and npm 11. Works on Windows, macOS and Linux.

## Commands

The same commands work in Windows PowerShell / cmd and in Linux or macOS terminals.

```
npm install          # once, installs all workspaces
npm run dev          # server (port 3000, auto-restart) + Vite client (http://localhost:5173)
npm run build        # builds the client (apps/client/dist) and the server (apps/server/dist)
npm start            # production: server on port 3000 also serves the built client
npm test             # Vitest (shared + server)
npm run lint         # ESLint
npm run typecheck    # tsc --noEmit in every workspace
npm run format       # Prettier
```

Play on a LAN: `npm run build && npm start`, then open the `http://<lan-ip>:3000` address that the
server prints at start-up. Invite link format: `http://<address>:3000/?room=ABC234`.

Environment variables (all optional): `PORT` (3000), `HOST` (0.0.0.0), `PUBLIC_ORIGIN`, `DATA_DIR`,
`MAX_ROOMS` (100), `ROOM_TTL_HOURS` (24), `LOG_LEVEL` (info), `ADMIN_TOKEN`.
Set them with `cross-env`, e.g. `npx cross-env PORT=4000 npm start` (works on Windows too).

## Testing

```
npm test             # Vitest unit tests (shared rules, server)
npm run test:e2e     # Playwright smoke: builds, starts the server on a free port, two browsers
npm run bots -- --players 8 --turns 100   # load sanity against a running server (npm start)
```

First time only: `npx playwright install chromium` (on Linux CI add `--with-deps`).
`npm run test:e2e -- --no-build` reuses the existing build; extra flags go to Playwright
(`--headed`, `--debug`). The e2e test drives lobby, roll and end turn through the real UI, places
pieces through the Socket.IO protocol (the board is a WebGL canvas) and checks the HUD text and
that the canvas is not blank.
`npm run bots` starts headless bots that only use protocol commands and PlayerViews. It prints
errors, command latency and the size of every player's view (budget 50 KB). To fill empty seats of a
real lobby: `npm run bots -- --room ABC234 --fill 3 --url http://localhost:3000`.

## Deployment

Docker (image runs as a non-root user, data in the `/data` volume, health check on `/healthz`):

```
docker compose up -d --build          # http://localhost:3000, games stored in volume "catan-data"
```

Set `PUBLIC_ORIGIN` (and optionally `ADMIN_TOKEN`) in a `.env` file next to `docker-compose.yml`.
Run exactly one instance. Reverse proxy examples: `Caddyfile.example`, `deploy/nginx.conf.example`
(both forward WebSocket upgrades). Step-by-step guides for LAN play, a VPS with Docker + Caddy,
Fly.io / Render / Railway and a cloudflared tunnel for a quick game with friends:
[docs/DEPLOY.md](docs/DEPLOY.md) (with a German summary at the top).

## Repository layout and who edits what

```
config/balance.json          all costs/stats/map sizes (never hard-code numbers in logic)
packages/shared/src          pure game code, no I/O, imported as "@catan/shared" (no build step)
  types.ts view.ts           data model (GameState = secret truth, PlayerView = what a client may see)
  protocol.ts                zod schemas: Command union, lobby messages, Ack, socket event types
  coords.ts rng.ts bag.ts    geometry, seeded PRNG, resource-bag helpers
  state.ts                   createInitialState(...)
  fog.ts                     computeVisible, buildView
  rules/index.ts             applyCommand(state, playerId, command) + registry
  rules/<area>.ts            one module per area, each exports `handlers`
apps/server/src              Fastify + Socket.IO: index.ts server.ts lobby.ts rooms.ts game.ts mapgen.ts
apps/client/src              React: net/ store/ ui/ board/ screens/
```

File ownership for parallel work (each agent edits only its own files; shared contracts change only
additively and are announced):

| Area                                                                         | Files                                                                                    |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Core rules (setup, turn, production, robber, build, upgrade, trade, victory) | `rules/setup.ts turn.ts production.ts robber.ts build.ts upgrade.ts trade.ts victory.ts` |
| Military and sea (units, movement, combat, ships, routes)                    | `rules/recruit.ts move.ts combat.ts ships.ts routes.ts`                                  |
| Fog and views                                                                | `fog.ts`, `rules/legal.ts`                                                               |
| Mapgen                                                                       | `apps/server/src/mapgen.ts` (+ tests)                                                    |
| Server rooms and game loop                                                   | `rooms.ts lobby.ts game.ts server.ts index.ts` (timers, persistence)                     |
| Board renderer                                                               | `apps/client/src/board/*`                                                                |
| UI overlays                                                                  | `apps/client/src/ui/*` (except Lobby/Toasts/ConnectionBanner), `screens/Game.tsx`        |
| Contracts (change additively)                                                | `types.ts view.ts protocol.ts config.ts coords.ts rng.ts rules/types.ts rules/index.ts`  |

How rules plug in: a handler is `(state, playerId, command, ctx) => Result`. It must not mutate its
input (use `structuredClone`), takes randomness only from `ctx.rng`, and returns
`{ok:true,state,events}` or `{ok:false,error}` with a plain-language error. `applyCommand` bumps
`rev`, stores the PRNG state, and turns events into log entries. Registering the same command in two
modules throws at start-up. Commands nobody handles answer "Not implemented yet".

## Decisions

Decisions taken by default (Plan section 17); change them behind config where noted.

- Stack: npm workspaces, Fastify, Socket.IO, zod 4, React 18, Vite, Zustand, Vitest, PixiJS v8
  (installed, not used yet).
- `@catan/shared` is consumed as TypeScript source (`main: src/index.ts`), so no build step in dev.
  The server is bundled with tsup (shared included) into `apps/server/dist/index.js`; the balance
  config is baked into that bundle at build time (rebuild after editing `config/balance.json`).
- Join codes: 6 characters from `A-Z` and `2-9` without `I`, `L`, `O`.
- Room names inside a room are unique (case-insensitive). Seats are kept when a socket drops so a
  player can rejoin with the stored token; before the game starts, "Leave room" frees the seat.
- Passwords are a room concern (`room:create {name, settings, password}`), never part of game settings.
- Default room: 4 max players, 12 VP, 90 s turns, fog on. Solo start (1 player) is allowed for testing.
- `rooms.leave` migrates the host to the next player. Rooms expire after `ROOM_TTL_HOURS` idle.
- Protocol: lobby events are named `room:*`; every game command is one Socket.IO event called
  `command` carrying the `Command` union. Rate limit: 20 requests per second per socket; max payload 100 kB.
- `hexCorners` returns vertex ids ordered by corner angle; pixel helpers are `hexCornerPixels`,
  `vertexToPixel`, `edgeToPixel`. A vertex is the centroid of its three hexes.
- Vertex/edge ids are sorted by plain string comparison of `"q,r"` parts.
- `PlayerView` lives in `view.ts` (not `types.ts`) so the fog agent can extend it without touching the
  core model.
- Helmet CSP is disabled until the PixiJS renderer has been tested against a strict policy.
- Seat colours come from the 8-colour palette in order; the UI adds a shape marker per colour.
- Not built yet (later milestones): mapgen, game rules, fog, PixiJS board, persistence, Docker, timers.

## Security model

The server is authoritative. Clients only ever receive a `PlayerView` (built by `buildView`), never
the `GameState`. What stays hidden, and the test that guards it:

| Hidden from clients                                                                                           | Where it is enforced                                                   | Test                                                                |
| ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Unexplored terrain, enemy pieces and the robber out of sight                                                  | `fog.ts` `buildView`                                                   | `packages/shared/src/fog/noLeak.test.ts`                            |
| Terrain behind an id the player probes with `robber:move` (unexplored, sea, missing hex: one identical error) | `rules/robber.ts`                                                      | `fogProbe.test.ts` "same plain answer for unexplored land, ..."     |
| Hidden pieces and unexplored spots in the error text of build, upgrade, setup, recruit, move, attack ...      | `hideErrorDetails` in `apps/server/src/game.ts` (one generic sentence) | `security.test.ts` "answers every probe ... with the same sentence" |
| Map seed: sent only to the host, only in the lobby (`room` event); never after start, never in a view         | `toRoomInfo(room, viewerId)`, `lobby.ts` sends one copy per player     | `security.test.ts` "shows the map seed only to the host ..."        |
| Secret PRNG seed (`rngSeed`), `rngState`: never sent                                                          | not part of `PlayerView` / `RoomInfo`                                  | same test (scans every packet for the numbers and for the keys)     |
| Other players' hands (only a card count)                                                                      | `buildView`                                                            | `noLeak.test.ts`                                                    |
| Reconnect tokens, room passwords                                                                              | never in `RoomInfo`; passwords only set by the host                    | `security.test.ts` "changes the room password only for the host"    |

Other rules of the protocol:

- Every inbound payload is validated with the zod schemas; 20 requests/s per socket, 100 kB payload cap.
- `trade:accept` may carry `offerId` (the `tradeOffer.id` of the view); a stale id is refused.
- `room:rejoin` (and join) of a started game answers with a fresh full `view` carrying the current
  `rev`, which may equal the rev the client already has. Clients must accept an equal rev.
- If a setup or turn timer runs out the server plays for the player: random legal setup placement
  (`randomSetupCommand`), roll, robber to an explored land hex, end turn. Discards are applied
  automatically on a 7, so no pending state can block a turn.
- Error text may describe only what the player can see. Out of fog, `robber:move` steals from a
  random building owner if any, so a probe reveals nothing but its own success.
