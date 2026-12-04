# Flatan: Seas & Conquest

**Play it now: [flatan.lukaspock.dev](https://flatan.lukaspock.dev)**

![Flatan demo: landing page, creating a room, the game screen](docs/screenshots/demo.gif)

Flatan is a browser-based multiplayer strategy game inspired by Catan: a procedurally generated
archipelago, ships and armies, fog of war and the classic build-trade-expand loop. No installation,
no account: open the link, type a name and play.

## Play online with friends

The game is live at **[flatan.lukaspock.dev](https://flatan.lukaspock.dev)**.

1. Open the page, type your name and press **Create room**. Pick the rules (players, victory
   points, turn timer, fog of war, optional password) and press **Open room**.
2. Send the invite link (or the 6 character room code) to your friends. They press **Join room**,
   type the code and are in. Up to 8 players; a solo start works too.
3. The host presses **Start game**. If you have never played, the **Tutorial** on the start page
   walks you through every rule in about 5 minutes, offline and without a room.

The UI is available in English and German (language switcher in the top right).

> **Cold start:** the game server is hosted on [Render](https://render.com) on the free plan, which
> puts the service to sleep after about 15 minutes without traffic. The first visit after a pause
> therefore takes up to a minute while the server wakes up (the page shows a "server is waking up"
> screen and connects on its own). Rooms live in memory, so a room is gone when the server restarts or
> goes back to sleep; start the game right after everybody has joined.

## Screenshots

| Start page                                   | Create a room                                          |
| -------------------------------------------- | ------------------------------------------------------ |
| ![Start page](docs/screenshots/landing.png)  | ![Create room popup](docs/screenshots/create-room.png) |
| **Lobby** with invite link and live settings | **Game screen** with board, actions and hand           |
| ![Lobby](docs/screenshots/lobby.png)         | ![Game screen](docs/screenshots/game.png)              |

See [Plan.md](Plan.md) for the full specification. Current state: **M0 to M8 implemented** (rules,
archipelago map, fog, land and sea war, rooms, Docker, bots, polish). A short German guide for friends
is in [docs/PLAYING.md](docs/PLAYING.md).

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

## How to play

Short version (the full German guide is [docs/PLAYING.md](docs/PLAYING.md); inside the game the
`?` button offers the interactive offline tutorial (about 40 guided steps, also offered on first visit) and the book button a rules cheat sheet generated from
`config/balance.json`).

1. One person creates a room (name, settings), shares the invite link or the 6 character code; the
   others join. The host presses Start. 1 to 8 players; solo start works for testing.
2. **Setup:** in snake order everybody places 2 settlements, each with a road, on their own home
   island. The first settlement must be on the coast and is shown to everyone as a beacon; the second
   pays out resources. Then you get 1 wood, brick, wool, grain, a scout and a scout ship.
3. **A turn:** roll (R), then do anything in any order: build, recruit, move, attack, trade. End the
   turn with E. On a 7 everybody with more than 7 cards loses half (random) and the roller moves the
   robber and steals a card.
4. **Build:** road, settlement, city, port city (shipyard, 3:1 trade), castle (needs a city, defence 6,
   only siege engines can take it). Costs are on the cheat sheet and in every button's tooltip.
5. **Armies and ships:** recruit land units in settlements and cities (supply limits their number),
   ships in port cities (fleet cap 3 per port). Select a stack, press M to move, A to attack. Transports
   carry armies across the sea and found colonies. Combat is `power + d6` against `defence + d6`; ties go
   to the defender.
6. **Fog:** you see only what your buildings, units and ships see. Remembered hexes are dimmed,
   remembered enemy pieces are pale ghosts.
7. You win by reaching the victory point target (default 12) at the end of a turn.

Keys: `R` roll, `E` end turn, `M` move, `A` attack, `Esc` cancel, `Tab` between buttons.

## Architecture

```mermaid
flowchart LR
  subgraph Client [apps/client: React + PixiJS + Zustand]
    UI[ui/ overlays + t&#40;&#41; i18n]
    Board[board/ PixiJS renderer]
    Store[store/ session, game, toasts]
    Net[net/socket.ts]
    UI --> Store
    Board --> Store
    Store --> Net
  end
  subgraph Server [apps/server: Fastify + Socket.IO]
    Lobby[lobby.ts / rooms.ts]
    Game[game.ts: journal, timers, fog filter]
    DB[(SQLite: command log + snapshots)]
    Lobby --> Game --> DB
  end
  subgraph Shared [packages/shared: pure TypeScript, no I/O]
    Rules[rules/: applyCommand]
    Fog[fog.ts: buildView]
    Cfg[config/balance.json]
  end
  Net -- "command (zod validated) + ack" --> Lobby
  Game -- "applyCommand" --> Rules
  Game -- "buildView per player" --> Fog
  Game -- "view + rev, room, notice" --> Net
  Rules --- Cfg
```

What lives where:

- **`packages/shared`**: the rules. Everything is a pure function `(state, playerId, command, ctx) ->
{state, events} | error`; randomness only from the seeded PRNG in the state. Also the coordinate
  maths, the zod protocol, the balance config, fog (`computeVisible`, `buildView`) and `legalActions`
  (used by the server for validation and by the client for highlights and tooltips). No rule is
  duplicated in client or server.
- **`apps/server`**: rooms and lobby, the map generator, the game loop (applies commands, runs turn
  and setup timers, plays for idle or timed-out players), persistence (command journal plus snapshots
  every 50 commands, replayed on start-up) and the optional bots that fill empty seats.
- **`apps/client`**: lobby, game screen, the PixiJS board (imperative renderer, React only creates it),
  Zustand stores, the `t()` catalogue (en/de) and the help overlays. The client never computes game
  outcomes; it only previews (path, combat forecast) from what is in its own view.

How a command flows: a click becomes a `Command` -> `socket.emit('command')` with an ack -> the server
validates it with zod, rate-limits it, calls `applyCommand` on the single true `GameState` and appends
it to the journal -> for every seat `buildView(state, player)` produces a `PlayerView` which is sent as
a `view` event with the new `rev` (clients ignore older revs) -> the stores update, React and PixiJS
re-render. A refused command comes back as `{ok:false, error}` and becomes a toast.

How fog and views work: the server keeps per player an `explored` hex set and ghost snapshots.
`buildView` turns the secret state into what that player may know: terrain only for explored hexes,
live pieces only inside the current vision (settlement 2, city 3, castle 4, port +1, scout 3, scout
ship 4, others 2), ghosts for remembered pieces, other hands as card counts, log lines only for events
the player saw. Error texts of location-based commands are one generic sentence when the target is
out of sight, so probing leaks nothing. Tests in `packages/shared/src/fog/noLeak.test.ts` and
`apps/server/src/security.test.ts` guard this.

Translations: the client UI is in `apps/client/src/i18n.ts` and `ui/text.ts` (English and German, the
German tables are typed so a missing key does not compile). Text written by the server (errors, log
lines) is English; `i18n.serverText.ts` maps the known sentences to German and falls back to the raw
text for anything it does not know.

## Decisions

Everything the Plan marks `[DEFAULT]` was implemented as written unless it is listed under
"Deviations". Values live in `config/balance.json`.

### Defaults used (Plan section 17 and `[DEFAULT]` markers)

- Stack: TypeScript strict, npm workspaces, Fastify + Socket.IO (namespace `/game`), zod 4, React +
  Vite + Zustand, PixiJS v8, SQLite persistence, Vitest, Playwright, ESLint + Prettier.
- Movement on the vertex/edge graph (not tile to tile); ships are mobile units and colonies are founded
  from a transport (no ship edges).
- Strictly sequential turns with a timer (default 90 s, 0 = off); 3 timeouts mark a player idle and the
  server then plays their turns; a seat is held for 10 minutes after a disconnect.
- Victory points are public, hand sizes are hidden (only a card count); target 12; a game ends at
  the end of a turn in which someone reaches the target.
- One home island per player; supply caps for land units, fleet cap 3 per port city; no upkeep.
- No accounts: name plus room code, optional room password, reconnect token in `localStorage`.
- Bank 4:1, port city 3:1; unlimited bank; random discard of half the hand above 7 cards.
- Board radius 8/10/12/15 for 2-3/4/5-6/7-8 players, island counts and sizes as in Plan 6.
- Colour-blind palette of 8 colours plus a shape marker per seat (circle, square, triangle, diamond,
  star, cross, pentagon, hexagon), also drawn on every structure on the board.
- Largest Army (2 VP, at least 5 supply) and Master of the Seas (2 VP) are in; development cards,
  longest road, pirates and diplomacy are not (non-goals).
- Room defaults: 4 max players, 12 VP, 90 s timer, fog on; a solo start is allowed for testing.

### Deviations and implementation choices

- `@catan/shared` is consumed as TypeScript source (no build step); the server is bundled with tsup
  and bakes `config/balance.json` in (rebuild after editing it).
- A settlement needs one of your roads at its corner **or one of your ships lying there**, so a ship
  that reaches a free coast can settle where it landed (transports can also use "Found colony").
- After a 7, players over the limit choose their own discards (random for offline players and when
  the turn timer runs out); the robber waits until everybody has discarded.
- Join codes: 6 characters from `A-Z` and `2-9` without `I`, `L`, `O`. Names in a room are unique.
- Passwords belong to the room (`room:create`), never to the game settings, and can only be set at
  creation.
- Every game command is one Socket.IO event called `command` carrying the `Command` union (the Plan
  lists one event per command). Rate limit 20 requests per second per socket, 100 kB payloads.
- Helmet CSP is disabled until the PixiJS renderer has been tested against a strict policy.
- The map seed and the PRNG seed are never sent to clients after the lobby; only the host sees the map
  seed in the lobby. Hence the settings form has no seed field.
- Discards on a 7 are random and applied by the server automatically (no discard dialog; the client
  only explains what happened), so no pending state can block a turn.
- Timed-out setup placements are random legal ones; a timed-out turn rolls, moves the robber to an
  explored land hex and ends.
- Error text only describes what the player can see; out of fog the server answers with one generic
  sentence ("You cannot do that there.").
- `trade:accept` may carry an `offerId` so a late click never accepts a newer offer.
- Joining or rejoining a started game sends a fresh full view whose `rev` may equal the client's.
- The first starting settlement must be coastal (beacon); the second is hidden.
- Combat counters, bombard multiplier (0.5), the winner loss factor (0.5), trade route income (1 per
  route per turn) and the Largest Army / Master of the Seas thresholds are in `balance.json`, so the
  balance pass can change them without code edits.
- Language: English or German, chosen by the language switcher (saved as `catan.lang`), default from
  `navigator.language`. Log lines written by the server are translated on the client by pattern, so a
  sentence the table does not know stays English.
- Board art is generated in code (no image assets, no copyrighted art); resources keep emoji icons.
  The camera animation and the pulsing outlines are switched off when the OS asks for reduced motion.
- Not built (stretch): sound, pirates, spectators/replays, multi-instance hosting, accounts.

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
