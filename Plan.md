# Plan.md: "Catan: Seas & Conquest" (working title)

Build plan for a coding agent starting from an empty repository. Read it fully before writing code.

Conventions used here:
- **[DEFAULT]** marks a decision made on the owner's behalf. Implement it, keep it behind config, and see §17 for the owner's open questions.
- **MUST / SHOULD / MAY** are used in the RFC sense.
- Every numeric value (costs, stats, map sizes) lives in one balance config file (§16), never hard-coded in logic.

---

## 1. Vision

A browser-based, turn-based multiplayer strategy game inspired by *Catan* (hex board, resource production by dice, trading, building) extended with:

- an **archipelago map** (many islands, wide seas), up to **8 players**
- **seafaring**: several ship types (scout, trade, transport, war)
- **armies**: multiple land unit types (scout, infantry, archer, cavalry, siege) that conquer other players' towns, roads and ships, on land and at sea
- **fog of war**: you only know what your buildings, units and ships can see; scouts explore
- **port cities** and **castles** as new structure types
- an **authoritative, internet-hostable server** (not just LAN), with rooms and reconnecting

The owner is a student; the project is for fun and learning. Code quality and readability matter more than cleverness.

---

## 2. What already exists (prototype v0)

A working but throwaway prototype was built in earlier conversation turns. **It is reference material only. Do not extend it; rebuild cleanly per this plan.** Its value is the rules it proved and the lessons it taught.

### 2.1 Prototype stack
- `server.js`: zero-dependency Node HTTP server, authoritative game logic, in-memory single game, 2 to 4 players, LAN only.
- Client: React + TypeScript + Vite, SVG board, polling `GET /state` every 700 ms, actions via `POST /act`.
- Files were: `server.js`, `index.html`, `main.tsx`, `App.tsx`, `BoardView.tsx`, `Panel.tsx`, `types.ts`, `api.ts`, `style.css`, `vite.config.ts`, `tsconfig.json`, `package.json`. Run with `npm install`, `npm run build`, `npm start`.

### 2.2 Prototype rules (to be preserved unless §8 changes them)
- **Board**: pointy-top hex grid (axial q,r), radius-4 disc (61 hexes). Outer ring plus a central row are sea, leaving two islands of 15 land hexes. Land: 6 wood (forest), 5 brick (hills), 6 wool (pasture), 6 grain (fields), 5 ore (mountains), 2 desert. 28 number tokens: `2,3,3,4,4,5,5,6,6,8,8,9,9,10,10,11,11,12,3,4,5,6,8,9,10,11,5,9` shuffled.
- **Geometry**: each hex has 6 corner vertices at angles `60k-30` degrees; vertices deduplicated by rounding pixel coordinates; edges are consecutive corner pairs deduplicated by sorted vertex ids. Each vertex knows its adjacent hexes and neighbours; each edge knows its adjacent hexes.
- **Setup**: snake order (`0..n-1` then `n-1..0`); each step = one settlement then one road/ship adjacent to it. The second round pays out one resource per adjacent land hex.
- **Turn**: roll 2d6 → production (settlement 1, city 2 per matching adjacent hex, not on the robber hex) → main phase → end turn. On a 7: players with more than 7 cards discard half (random), current player moves the robber and steals 1 random card from an adjacent player.
- **Costs**: road wood+brick; ship wood+wool; settlement wood+brick+wool+grain; city 2 grain+3 ore; soldier grain+wool+ore. Bank trade 4:1. Player trade: one open offer at a time, anyone can accept.
- **Placement**: settlements need land, the distance rule (no settlement on an adjacent vertex), and connection to the player's own road/ship (except in setup). Roads need an adjacent land hex, ships need an adjacent sea hex; roads connect to roads, ships to ships, and the two connect only at the player's own settlement or city.
- **Army (prototype)**: soldier stacks sit on vertices and march one step per turn along the player's own road/ship edges. Attack: `attackers + d6` versus `garrison + wall + d6`, where wall is 1 for a settlement and 2 for a city. Win captures the building and survivors become a stack; loss removes attackers and wounds the defender. A stack can also "raid" an adjacent enemy road/ship: wins if `d6 + n >= 6`, flipping it to the raider; a failed raid costs one soldier.
- **Victory**: 10★. Settlement 1, city 2, largest army (at least 3 soldiers, strictly largest) +2.
- **Left out of the prototype**: harbors, development cards, longest road, split stacks.

### 2.3 Lessons learned (avoid repeating these)
1. **Held-open streams (Server-Sent Events) never arrived** through the owner's dev setup, leaving the lobby stuck on "Connecting…". Use **Socket.IO** (WebSocket with automatic long-polling fallback) so it works behind proxies, and always test through the real deployment path.
2. **Files delivered individually lose folder structure.** Always provide a zip or a git repo; never rely on a `src/` folder surviving a download.
3. The owner develops on **Windows**: no bash-only scripts; npm scripts must be cross-platform (use `cross-env`, `concurrently`, `rimraf`); avoid very long paths.
4. CSS `display:flex` on an element **overrides the `hidden` attribute**; use conditional rendering in React instead.
5. Silent failures confused the owner. Every failed network call MUST surface a visible, plain-language error ("Cannot reach the server at …").
6. Verify before delivery: typecheck, build, and an end-to-end smoke test (join, start, act) MUST pass in CI and be run by the agent before handing over.

---

## 3. Requirements for v1

IDs are for traceability in tests and commits.

| ID | Requirement |
|----|-------------|
| R1 | 2 to 8 players per game; map and rules scale with player count. |
| R2 | Server-authoritative; clients are untrusted; all rules enforced server-side. |
| R3 | Internet-hostable: Docker image, single process, HTTPS via reverse proxy, multiple concurrent rooms with join codes. |
| R4 | Large archipelago map with wide seas, procedurally generated from a seed, fair for N players. |
| R5 | Fog of war enforced **server-side** (hidden data is never sent). |
| R6 | Each player's **first** starting settlement is revealed to everyone at game start; the second is hidden. |
| R7 | Structures: road, settlement, city, **port city**, **castle**. |
| R8 | Land units: scout, infantry, archer, cavalry, siege engine. |
| R9 | Ships: scout ship, trade ship, transport ship, frigate (warship), galleon (heavy warship). |
| R10 | Conquest: units capture enemy settlements, cities, ports, castles, and pillage/capture enemy roads; ships fight at sea and can blockade/bombard. |
| R11 | Scouts (land and sea) have extended vision and reveal terrain and enemy positions. |
| R12 | Resource trading: bank, harbor (port) ratios, player-to-player offers. |
| R13 | Reconnect after refresh or disconnect with the same identity; turn timer with AFK handling. |
| R14 | Proper frontend framework (React + TypeScript + Vite), responsive, usable at 8 players. |
| R15 | Automated tests: rules, fog no-leak, map generation, and an end-to-end smoke test. |

---

## 4. Architecture

### 4.1 Stack [DEFAULT]

| Layer | Choice | Why |
|-------|--------|-----|
| Language | TypeScript everywhere (strict) | Shared types/rules between client and server. |
| Monorepo | npm workspaces (owner uses npm) | `packages/shared`, `apps/server`, `apps/client`. |
| Server | Node 20+, Fastify (static files + health + REST), Socket.IO | Realtime with proxy-safe fallback. |
| Game engine | Pure functions in `packages/shared` (no I/O) | Testable, reusable for client-side move highlighting. |
| Client | React 18 + Vite + Zustand (state) | Standard, fast dev loop. |
| Board rendering | **PixiJS v8** (WebGL canvas) inside a React component | A 700+ hex map with fog, pan and zoom is too heavy for SVG DOM nodes. React renders the surrounding UI only. |
| Persistence | SQLite via `better-sqlite3` behind a `Repository` interface | Rooms survive server restarts; swappable later. |
| Validation | `zod` schemas for every inbound command | Never trust client payloads. |
| Tests | Vitest (unit), Playwright (e2e smoke) | |
| Lint/format | ESLint + Prettier, `tsc --noEmit` in CI | |

### 4.2 Repo layout

```
catan-seas/
  package.json              # workspaces, cross-platform scripts
  Dockerfile
  docker-compose.yml
  Plan.md
  config/balance.json       # §16, loaded by shared
  packages/shared/src/
    config.ts               # typed balance config
    coords.ts               # hex/vertex/edge ids and neighbours (§5)
    types.ts                # state, commands, events (§9)
    rules/                  # setup, production, build, move, combat, trade, victory
    fog.ts                  # visibility + per-player view (§7)
    rng.ts                  # seeded PRNG (mulberry32 or similar)
  apps/server/src/
    index.ts                # Fastify + Socket.IO bootstrap
    rooms.ts                # room lifecycle, join codes, settings
    mapgen.ts               # archipelago generator (§6)
    game.ts                 # applies commands via shared rules, turn timer
    persistence.ts          # SQLite repository (command log + snapshots)
    bots.ts                 # (stretch) simple AI
  apps/client/src/
    main.tsx, App.tsx
    net/socket.ts           # Socket.IO client, reconnect, error surfacing
    store/                  # Zustand stores
    board/                  # PixiJS renderer, camera, fog layer, minimap
    ui/                     # Lobby, HUD, ActionBar, Trade, Log, Scoreboard
  tests/                    # shared fixtures; e2e in apps/client/e2e
```

Root scripts (all cross-platform): `dev` (server with `tsx watch` + Vite via `concurrently`), `build`, `start`, `test`, `lint`, `typecheck`.

### 4.3 Authority and determinism
- The server owns the only true `GameState`. Clients send **commands**; the server validates, applies, and broadcasts **per-player views**.
- Randomness (dice, combat, robber steals, map) uses a **seeded PRNG stored in the game state**, so a game is reproducible from `seed + command log`. Persist the command log; rebuild state by replay on restart.
- Each applied command increments `rev`. Clients ignore out-of-order views.

### 4.4 Transport
- Socket.IO namespace `/game`. Client sends commands with an ack callback `{ok:true}` or `{ok:false, error:"plain-language message"}`.
- Server pushes `view` events. **v1: send the full per-player view after each command** (expected under 50 KB). If it grows, add diffs later; keep the `rev` field to make that possible.
- Identity: no accounts in v1 [DEFAULT]. Joining returns `{playerId, reconnectToken}` stored in `localStorage`; reconnect by token. Room join codes are 6 characters (A-Z, 2-9, no ambiguous letters), optional room password.

---

## 5. Coordinates and ids

Use axial coordinates `(q, r)` for hexes, **pointy-top**: `x = sqrt(3) * (q + r/2) * size`, `y = 1.5 * r * size`.

Ids MUST be derived from coordinates, not from array indices, so the client can compute geometry itself and the server never has to send it (important for fog):

- **Hex id**: `"q,r"`.
- **Vertex id**: the three hexes meeting at the vertex, including hexes outside the map, sorted lexicographically and joined: `"q1,r1|q2,r2|q3,r3"`.
- **Edge id**: the two hexes sharing the edge, sorted and joined: `"q1,r1|q2,r2"` (hexes outside the map allowed).

`coords.ts` MUST provide: `hexNeighbours`, `hexCorners(hex)`, `verticesOfHex`, `edgesOfHex`, `hexesOfVertex`, `hexesOfEdge`, `verticesOfEdge`, `edgesOfVertex`, `neighbourVertices(v)`, `hexDistance`, `hexesWithin(center, n)`, and conversion to pixel positions. Unit-test them heavily (a hex has 6 corners, each vertex touches 3 hexes, each interior edge touches 2 hexes, etc.).

---

## 6. Map generation

Server-side, seeded, in `mapgen.ts`. Output: terrain and number per hex; home-island assignment per player; nothing about fog.

### 6.1 Board size by player count [DEFAULT, tune with playtests]

| Players | Hex disc radius | Total hexes | Target land share |
|---------|-----------------|-------------|-------------------|
| 2 to 3 | 8 | 217 | ~35% |
| 4 | 10 | 331 | ~32% |
| 5 to 6 | 12 | 469 | ~30% |
| 7 to 8 | 15 | 721 | ~28% |

Hex count for radius R is `3R² + 3R + 1`. The outer ring is always sea.

### 6.2 Algorithm
1. **Place island centres** with Poisson-disc sampling inside the disc, with a **minimum sea gap of 3 hexes** between island coastlines (wide seas). Number of islands = `players` home islands + `ceil(players * 1.5)` neutral islands [DEFAULT].
2. **Grow islands** from each centre by randomised frontier growth until the target size: home islands 10 to 14 hexes, neutral islands 4 to 12 hexes (config). Reject growth that would come within the minimum gap of another island.
3. **Home islands**: one per player [DEFAULT], spread evenly around the disc (angular spacing plus jitter), roughly equal distance from the centre so no one is far closer to the middle.
4. **Terrain assignment**: distribute the five resource terrains and desert per island using weighted shuffle so every home island contains **at least 4 of the 5 resources** and at least one of wood, brick, grain. Desert count: 0 or 1 per island, never on a home island's only wood/brick.
5. **Number tokens**: assign from the standard pool scaled to the land count; no two of `6/8` adjacent; spread high-probability numbers across islands; total expected production per home island within ±15% of the mean (verify in a test).
6. **Validation**: every home island has at least 3 coastal vertices valid for a Port City and at least 2 valid starting settlement spots; sea is fully connected; no island touches the outer ring. Retry with a new sub-seed up to 50 times, then fail loudly.
7. **Neutral islands** are free to colonise (they hold the resources that make seafaring worthwhile).

Expose `generateMap(seed, playerCount, params)` returning `{ hexes, homeIslands }`. Property-test it over 200 seeds per player count.

---

## 7. Fog of war

### 7.1 Knowledge states per player, per hex
- **Unexplored**: never seen. Client shows nothing (dark parchment). Terrain/number NOT sent.
- **Explored**: seen before, not currently visible. Terrain and number are known (remembered); shown dimmed. Structures and units shown only as **last seen** snapshots ("ghosts"), flagged stale.
- **Visible**: currently inside a vision radius. Everything live.

### 7.2 Vision sources and radius
Vision radius is measured in hex rings from the source vertex: radius 1 reveals the (up to 3) hexes touching that vertex; radius `n` also reveals all hexes within hex distance `n-1` of those.

| Source | Radius |
|--------|--------|
| Settlement | 2 |
| City | 3 |
| Port (additional) | +1 |
| Castle | 4 |
| Road/edge piece | 0 (none) |
| Scout (land) | 3 |
| Infantry/Archer/Cavalry/Siege | 2 |
| Scout ship | 4 |
| Other ships | 2 |

Vision is recomputed after every command that moves or creates/destroys a source. The server stores each player's `explored` set and computes `visible` on demand.

### 7.3 Public information (R6)
At game start the **first starting settlement** of every player (the "beacon") is revealed to all players: its vertex, owner, and the hexes touching it are permanently **explored** for everyone, and the beacon is shown as live (visible) only while someone has vision there, otherwise as last seen. The second starting settlement is hidden.

[DEFAULT] The first starting settlement MUST be on a coastal vertex so the beacon invites seafaring.

### 7.4 What is hidden
- Terrain/numbers of unexplored hexes, all structures and units outside current vision (except as ghosts), other players' hands (only card **counts** shown, and only on the scoreboard), other players' pending build queues, and the event log lines for events outside your vision.
- [DEFAULT] Public: scoreboard victory points total per player, player names/colours, whose turn it is, dice results, trade offers (open offers are global), and the winner announcement.
- Battles you cannot see still happen; you only learn via ghosts being invalidated when you next see the location, or via a generic "unrest" notice [stretch].

### 7.5 Implementation requirements
- `fog.ts` exports `computeVisible(state, playerId)` and `buildView(state, playerId): PlayerView`. The server MUST only ever serialize `PlayerView`, never `GameState`.
- Ghost snapshots are stored per player: `ghosts: Record<vertexOrEdgeId, {owner, kind, level, seenAtRev}>`.
- **No-leak tests (mandatory)**: for random states and each player, serialize the view and assert it contains no unexplored terrain, no unseen unit/structure ids, no other players' resource counts, and no log entries for unseen events. Also a fuzz test that compares the view JSON against the omniscient state for forbidden substrings.
- Fog MAY be disabled by a host setting (`fog:false`) for debugging; default on.
- Moving into an unseen vertex is allowed; if an enemy occupies it, an **ambush** combat occurs (the move reveals the vertex first, then combat resolves).

---

## 8. Game rules (v1 specification)

### 8.1 Resources and terrain
Five resources: wood (forest), brick (hills), wool (pasture), grain (fields), ore (mountains). Desert produces nothing. Unlimited bank (no resource caps) [DEFAULT].

### 8.2 Lobby and setup
- Host creates a room, sets settings: max players (2 to 8), map seed (optional), VP target [DEFAULT 12], turn timer seconds [DEFAULT 90], fog on/off, password.
- Start requires **at least 1 player** [DEFAULT, for solo testing] up to the room cap; players may not join after start.
- Server generates the map, assigns home islands and colours.
- **Setup phase**: snake order. Each player places **2 settlements** (+ a road each) **on their own home island**. The **first** settlement MUST be coastal (§7.3) and becomes the public beacon. The second pays out one resource per adjacent land hex. After setup each player receives a **starting kit** [DEFAULT]: 1 land Scout, 1 Scout ship placed on a sea vertex adjacent to the first settlement, and 1 each of wood, brick, wool, grain.
- Setup is also subject to fog: a player sees only their own pieces plus beacons.

### 8.3 Turn structure
1. **Roll** 2d6 (mandatory first action).
2. Resolve: production for numbers 2 to 6 and 8 to 12; on **7**: players with more than 7 cards discard half (rounded down, **random** choice [DEFAULT]), then the active player moves the robber to a land hex and steals one random card from a player with a building on it.
3. **Main phase**: any number of actions in any order: build, recruit, move units/ships (each once per turn within its movement points), attack, trade, upgrade.
4. **End turn.** Turn timer applies (§8.12).

Units and ships regain movement points at the **start of their owner's turn**.

### 8.4 Production
Each hex with the rolled number (and no robber) pays every adjacent structure's owner: settlement 1, city/port city/castle city 2. Port and castle are **upgrades of settlement/city** (see 8.5) and keep the underlying production.

### 8.5 Structures

| Structure | Where | Cost | Effects |
|-----------|-------|------|---------|
| Road | Land edge, connected to own network | wood 1, brick 1 | Connects building network; unit road step costs half movement; can be pillaged. |
| Settlement | Land vertex, distance rule, connected to own road (setup exempt) | wood, brick, wool, grain | 1★, production 1, vision 2, supply +3, defense 1, can recruit basic units (scout, infantry, archer). |
| City | Upgrade own settlement | grain 2, ore 3 | 2★ total, production 2, vision 3, supply +2 more (5 total), defense 2, can recruit all land units. |
| **Port city** | Upgrade of own **coastal** settlement or city | wood 2, brick 1, ore 1 | Shipyard (only place to build ships), harbor trade 3:1 for any resource, fleet cap +3, vision +1, defense unchanged. Requires being adjacent to a sea vertex with a free berth. |
| **Castle** | Upgrade of own **city** | brick 3, ore 3, grain 1 | +1★, defense 6 total, supply +4, vision 4, garrison heals fully each turn, **cannot be captured unless the attacking stack includes at least one siege engine** (otherwise the attack only inflicts casualties on the garrison). |
| Colony (new settlement by sea) | Coastal vertex satisfying the distance rule, founded by a **Transport ship** docked there | Normal settlement cost | Lets expansion cross water (replaces v0's ship-edges, see §17 Q2). |

A single vertex holds one structure. Roads exist only on land edges; there is no "ship edge" piece in v1.

### 8.6 Units
**Supply cap [DEFAULT]**: the total supply of a player's land units cannot exceed the supply of their structures. Ships are limited by **fleet cap** (3 per Port city). Cost, stats and supply live in `balance.json`; values below are starting points.

| Land unit | Cost | ATK | DEF | MP | Vision | Supply | Recruit at |
|-----------|------|-----|-----|----|--------|--------|-----------|
| Scout | wool 1, grain 1 | 0 | 1 | 4 | 3 | 1 | settlement+ |
| Infantry | grain 1, wool 1 | 2 | 2 | 2 | 2 | 1 | settlement+ |
| Archer | wood 2, wool 1 | 3 | 1 | 2 | 2 | 1 | settlement+ |
| Cavalry | grain 2, wool 1, ore 1 | 4 | 1 | 4 | 2 | 2 | city+ |
| Siege engine | wood 2, brick 1, ore 2 | 1 (×4 vs structures) | 0 | 1 | 2 | 2 | city+ |

| Ship | Cost | ATK | DEF | MP | Vision | Cargo | Build at |
|------|------|-----|-----|----|--------|-------|----------|
| Scout ship | wood 1, wool 1 | 0 | 1 | 8 | 4 | 0 | port |
| Trade ship | wood 2, wool 1, brick 1 | 0 | 1 | 5 | 2 | trade route | port |
| Transport ship | wood 3, wool 1 | 0 | 1 | 5 | 2 | 4 supply of land units | port |
| Frigate | wood 2, wool 1, ore 1 | 3 | 2 | 6 | 2 | 0 | port |
| Galleon | wood 3, wool 2, ore 3 | 5 | 4 | 4 | 2 | 0 | port that is also a city |

Units are stacks per owner per vertex (one owner per vertex at a time). A stack may hold mixed unit types. Players can **split** a stack (move a subset) [DEFAULT: yes, this fixes the v0 limitation].

### 8.7 Movement
- Units and ships occupy **vertices** and move along **edges**, spending movement points (MP) per step.
- Land units may only traverse edges that touch at least one land hex; step cost 1, **0.5 on own road edges**; ships may only traverse edges that touch at least one sea hex, step cost 1. Allow half-point costs; MP is a number.
- **Embarking/disembarking**: a land stack at a vertex that is also a free coastal berth next to a friendly ship can load onto that ship (cost: all remaining MP). Unloading onto an adjacent land vertex costs 1 MP of the ship's turn and lets the land stack act next turn.
- A stack cannot enter a vertex holding a different owner's units or structure except by attacking.
- Stacks may stop on any vertex (including neutral ones). Moving reveals terrain per fog rules.

### 8.8 Combat
Triggered by moving into/attacking a vertex occupied by an enemy stack or structure, or by a ship attacking a coastal target. Pure function `resolveCombat(attackerStack, defenderStack, defenderStructure, terrain, rng)` in `shared`.

```
attackPower  = Σ over attacking units of  atk(unit) × counterMult(unit, defenderMix) × amphibiousPenalty
defensePower = Σ over defending units of  def(unit) × counterMult(unit, attackerMix)
             + terrainBonus(vertex) + structureDefense(structure)
attackRoll   = attackPower  + d6
defenseRoll  = defensePower + d6
attacker wins iff attackRoll > defenseRoll   (ties go to the defender)
```
- `defenderMix` weights counter multipliers by the share of each enemy unit type. `counterMult` matrix [DEFAULT]: cavalry ×1.5 vs archer and siege, ×0.75 vs infantry; infantry ×1.5 vs cavalry; archer ×1.5 vs infantry; siege ×4 vs structures (defense side ignores). Everything else ×1.
- `terrainBonus` is the maximum over land hexes touching the vertex: hills +1, mountains +2, forest +1, else 0. At sea: 0.
- `structureDefense`: settlement 1, city 2, castle 6 (port adds nothing).
- `amphibiousPenalty` ×0.75 when attackers attack from a ship onto land.
- **Outcome**: loser loses `ceil(0.7 × units)` (lowest-value units first), the winner loses `floor(units × defenseRoll / (attackRoll + defenseRoll) × 0.5)`. Surviving loser stack retreats to the nearest friendly vertex or is destroyed if none. If the attacker wins and the target had a structure and the castle rule (§8.5) is satisfied, the structure **changes owner** (keeps its level). Winning attackers occupy the vertex with their survivors.
- **Naval combat**: same engine, no terrain/structure; **frigates and galleons may bombard** an adjacent coastal structure for damage only (they never capture; attack ×0.5 and can reduce a garrison, not the structure).
- **Cargo**: if a transport sinks, its cargo is lost. If a transport defends, only the ship's DEF counts.
- **Blockade**: an enemy warship stack on a port's berth vertex disables that port's shipyard and harbor ratio and trade routes that touch it until removed.
- **Pillage/capture of roads**: a land stack at a vertex may attack an adjacent enemy road: success if `d6 + stack supply >= 6`, the road flips to the attacker's colour; failure costs one unit. Costs all MP.
- Players cannot be eliminated by losing all pieces unless they also have no settlements; a player with no structures and no units is out.

### 8.9 Trading
- **Bank 4:1**; with a Port city **3:1** (any resource) [DEFAULT].
- **Player offers**: any number of give/get quantities; one open offer per active player; any other player may accept; offerer can cancel. Out-of-turn acceptance allowed.
- **Trade route [DEFAULT]**: a Trade ship moved to a berth at a second **own** port (or a neutral/allied port) and "assigned" yields **+1 resource of the owner's choice at the start of each owner turn** as long as both ports and the sea path are unblockaded. Trade ships can be captured or sunk.

### 8.10 Robber
Same as v0, robber on land only. A **pirate** (sea equivalent, blocks a sea vertex) is a stretch goal.

### 8.11 Victory points [DEFAULT target 12]
Settlement 1, city 2 (replaces the settlement point), castle +1, Largest Army +2 (most land supply, at least 5), Master of the Seas +2 (most warship value, at least 3 frigates-equivalent) [stretch]. A game ends at the end of a turn in which any player reaches the target; if several, highest VP wins, then most structures.

### 8.12 Turns, timers, AFK
- Timer per turn (default 90 s, 0 = off). On timeout the server rolls (if needed) and ends the turn.
- After 3 consecutive timeouts the player is marked **idle**: the server auto-ends their turns and (stretch) a simple bot may take over.
- Disconnected players keep their seat for 10 minutes [DEFAULT]. Out-of-turn actions allowed: trade accept/offer/cancel, chat.

### 8.13 Explicit non-goals for v1
Development cards, longest road, pirates, diplomacy/alliances, accounts/login, ranking, mobile-native apps.

---

## 9. Data model (shared types)

```ts
type Res = 'wood'|'brick'|'wool'|'grain'|'ore';
type Terrain = Res|'desert'|'sea';        // mapping: wood=forest, brick=hills, wool=pasture, grain=fields, ore=mountains
type Bag = Partial<Record<Res, number>>;
type HexId = string; type VertexId = string; type EdgeId = string;

interface Hex { q:number; r:number; terrain:Terrain; number?:number; island:number }
type StructureKind = 'settlement'|'city';
interface Structure { owner:PlayerId; kind:StructureKind; port:boolean; castle:boolean; garrisonHeal?:boolean }
type LandUnit = 'scout'|'infantry'|'archer'|'cavalry'|'siege';
type ShipUnit = 'scoutShip'|'tradeShip'|'transport'|'frigate'|'galleon';
interface Stack { id:string; owner:PlayerId; vertex:VertexId; units:Partial<Record<LandUnit|ShipUnit,number>>;
                  cargo?:Partial<Record<LandUnit,number>>; mpLeft:number; lastActedTurn:number }
interface Road { owner:PlayerId }

interface GameState {
  id:string; seed:number; rngState:number; rev:number; settings:Settings;
  players:PlayerState[];  turn:{ index:number; phase:'setup'|'roll'|'robber'|'main'|'ended'; timerEndsAt?:number; n:number };
  setup?:{ order:PlayerId[]; step:number; sub:'settlement'|'road'; lastVertex?:VertexId };
  hexes:Record<HexId,Hex>;  robber:HexId;
  structures:Record<VertexId,Structure>; roads:Record<EdgeId,Road>;
  stacks:Record<string,Stack>;                // keyed by stack id, at most one owner per vertex
  tradeOffer?:{ from:PlayerId; give:Bag; get:Bag };
  tradeRoutes:{ owner:PlayerId; shipStack:string; portA:VertexId; portB:VertexId }[];
  knowledge:Record<PlayerId,{ explored:HexId[]; ghosts:Record<string,Ghost> }>;
  log:LogEntry[];  winner?:PlayerId;
}
interface PlayerState { id:PlayerId; name:string; colour:string; hand:Bag; connected:boolean; idle:boolean; homeIsland:number }
interface PlayerView { /* §7.5: only what this player may know; includes own hand, other hands as counts only */ }
```

Eight colour-blind-safe player colours [DEFAULT]: `#d94040, #3b82d9, #e8a21c, #3fae5a, #8e5bd4, #19b3b3, #e26bb0, #8a8f98` (also add shape/number markers).

---

## 10. Protocol (Socket.IO, namespace `/game`)

All payloads validated with zod. Commands return an ack `{ok}` or `{ok:false,error}`.

**Lobby**: `room:create {name, settings}` → `{code, playerId, token}`; `room:join {code, name, password?}`; `room:rejoin {code, token}`; `room:settings {…}` (host); `room:start` (host); `room:leave`.
**Game commands** (all include the room implicitly):
`setup:place {vertex|edge}`, `turn:roll`, `turn:end`, `robber:move {hex}`, `build:road {edge}`, `build:settlement {vertex}`, `upgrade:city {vertex}`, `upgrade:port {vertex}`, `upgrade:castle {vertex}`, `recruit {vertex, unit, count}`, `move {stackId, path[], split?:{...}}`, `attack {stackId, targetVertex}`, `pillage {stackId, edge}`, `load/unload {stackId, shipId}`, `colonize {transportId}`, `trade:bank {give,get}`, `trade:offer {give,get}`, `trade:accept`, `trade:cancel`, `route:assign {shipId, portA, portB}`, `chat {text}`.
**Server events**: `view {PlayerView, rev}` (after every applied command), `room {lobby info}`, `error {message}`, `notice {text}`.

Rate-limit commands (e.g. 20 per second per socket) and cap payload sizes.

---

## 11. Server modules

- `rooms.ts`: create/join/rejoin, join codes, host migration, room expiry (TTL [DEFAULT] 24 h idle), max rooms config.
- `mapgen.ts`: §6.
- `game.ts`: loads `GameState`, validates commands through `shared/rules`, applies, runs the turn timer, updates fog knowledge, then asks `fog.buildView` per player and emits.
- `persistence.ts`: SQLite tables `rooms`, `commands (room, seq, json)`, `snapshots (room, rev, json)`; snapshot every 50 commands; on boot, reload active rooms by snapshot + subsequent commands.
- `index.ts`: Fastify serving built client from `apps/client/dist`, `GET /healthz`, Socket.IO attached; reads env vars (§13); graceful shutdown (flush, close).
- `bots.ts` (stretch): greedy bot (settle best production, recruit, attack weak neighbours) to fill seats and drive tests.

All state mutations go through `shared/rules` pure functions `(state, command, rng) → {state, events} | Error`.

---

## 12. Client

### 12.1 Screens
1. **Landing/Lobby**: name, create room (settings form), join by code, list of players with colours, host Start button, copy-invite-link button (`/?room=ABC123`). Clear connection status and plain-language errors.
2. **Game**: full-viewport PixiJS board, with React overlays: top bar (turn, dice, timer, VP), left scoreboard, right action panel, bottom resource hand, event log, minimap, trade drawer.
3. **Game over** screen with final standings.

### 12.2 Board rendering
- PixiJS layers: terrain, fog (unexplored dark, explored dimmed), roads, structures, stacks, ghosts (semi-transparent), selection/hints, labels.
- Camera: drag to pan, wheel/pinch to zoom, "focus on my capital" button, minimap with fog.
- Terrain art: generated vector or simple textured fills (no copyrighted Catan art). Number tokens, robber, port icons, castle icons, unit icons (distinct silhouettes per type) drawn in-code or from a small SVG sprite set.
- Interaction: click a vertex/edge/stack to select; a **context action bar** lists legal actions only. The shared rules module exposes `legalActions(view, selection)` used both for highlighting and tooltips; the server still re-validates.
- Show path preview and remaining MP when moving; show a combat forecast ("likely win/lose") only from information the player can see.

### 12.3 UX requirements
- Usable on a laptop and a tablet; layout adapts; no horizontal page scroll.
- Everything that can fail shows a toast with a human message; connection loss shows a banner with automatic retry.
- Accessibility: colours plus shapes, keyboard shortcuts for End Turn, Roll, Escape to cancel selection.
- UI text is English with **i18n-ready strings** (a `t()` helper) so German can be added [DEFAULT: English only in v1].

---

## 13. Hosting and deployment

- **Docker** (multi-stage): build workspace, copy server `dist`, client `dist`, production deps. `HEALTHCHECK` hits `/healthz`. Runs as non-root.
- **Env vars**: `PORT` (default 3000), `HOST` (0.0.0.0), `PUBLIC_ORIGIN` (for CORS and invite links), `DATA_DIR` (SQLite volume), `MAX_ROOMS`, `ROOM_TTL_HOURS`, `LOG_LEVEL`, `ADMIN_TOKEN` (optional admin endpoints: list/kill rooms).
- **Reverse proxy** with TLS (e.g. Caddy) MUST forward WebSocket upgrades:
  ```
  game.example.com {
    reverse_proxy localhost:3000
  }
  ```
  (Caddy handles WebSockets automatically; for nginx add `Upgrade`/`Connection` headers.)
- Deployable on any VPS, or Fly.io/Render/Railway with a persistent volume. **v1 = single instance** (state in memory + SQLite). If scaling later: Socket.IO Redis adapter plus sticky sessions and room-to-instance affinity; document but do not build.
- LAN play still works: `npm run build && npm start`, share `http://<lan-ip>:3000`; print LAN addresses at startup.
- Security basics: zod validation, rate limits, payload size limits, no eval, CORS limited to `PUBLIC_ORIGIN`, helmet headers, no secrets in the client.

---

## 14. Testing and quality gates

CI (GitHub Actions) runs: `lint`, `typecheck`, `test`, `build`, Playwright smoke.

Must-have tests:
1. **coords**: neighbour counts, id canonicalisation, round-trip vertex/edge relations.
2. **mapgen**: property tests across seeds and player counts (gap ≥ 3, connectivity, fairness within ±15%, valid start spots).
3. **rules**: setup order, production incl. cities and robber, distance rule, connection rules, costs, trade, discard on 7, upgrade prerequisites (port needs coast, castle needs city), supply and fleet caps.
4. **movement**: MP accounting, roads half cost, embark/unload, stack split/merge, ambush.
5. **combat**: determinism with seeded RNG, counter multipliers, castle requires siege, capture, retreat, naval bombard, cargo loss.
6. **fog**: the no-leak tests (§7.5), beacon visibility, ghosts, vision radius calculations.
7. **persistence**: replay of command log reproduces identical state.
8. **E2E smoke (Playwright, 2 browsers)**: create room, join by code, start, finish setup, roll, build, end turn, one player reloads and reconnects.
9. **Load sanity**: 8 simulated clients (bots) play 100 turns without errors; view size stays under budget.

Definition of done for every milestone: all tests green, `npm run build && npm start` works from a clean clone on Windows and Linux, and a short README section is updated.

---

## 15. Milestones (build in this order; each should be demoable)

**M0 Scaffold.** Monorepo, tooling, CI, hello-world Socket.IO round trip, client served by server. *Accept*: two browser tabs see each other's names in a lobby.

**M1 Core Catan port.** `coords`, hex map (small fixed map), setup, dice, production, roads/settlements/cities, bank + player trade, robber, victory, PixiJS board with pan/zoom. *Accept*: 2 to 4 players finish a full normal Catan-style game.

**M2 Big archipelago.** `mapgen`, player-count scaling, 8 players, home islands, balanced numbers, minimap. *Accept*: property tests pass; 8 players can place starting pieces.

**M3 Fog of war.** Knowledge, vision, ghosts, beacons, `buildView`, no-leak tests, fog rendering. *Accept*: a player cannot obtain hidden data from network traffic (verified by test and by manual inspection).

**M4 Units and combat (land).** Recruit, stacks, movement, supply cap, combat engine, capture, pillage, splitting, ambush. *Accept*: scripted scenarios in tests; playable skirmish.

**M5 Ships.** Port city upgrade, shipyard, scout/transport/frigate/galleon, embark/unload, colonize, naval combat, bombard, blockade. *Accept*: an army can cross a sea and capture a town on another island.

**M6 Castles and economy polish.** Castle upgrade and rules, harbor ratios, trade ships and routes, largest army, victory tuning. *Accept*: full-feature 4-player test game via bots completes.

**M7 Rooms and hosting.** Join codes, passwords, persistence and restart recovery, reconnect, timers/AFK, Dockerfile, deployment guide. *Accept*: deployed to a public URL behind TLS; 8 real browsers complete a game; server restart mid-game recovers.

**M8 Polish.** Art pass, sound (optional), tutorials/tooltips, balance pass from playtests, bots to fill seats (stretch), i18n scaffolding, accessibility.

---

## 16. Balance config (`config/balance.json`, starting values)

```json
{
  "victoryPointsTarget": 12,
  "turnSeconds": 90,
  "discardThreshold": 7,
  "bankRatio": 4,
  "portRatio": 3,
  "startKit": { "wood": 1, "brick": 1, "wool": 1, "grain": 1, "units": ["scout", "scoutShip"] },
  "costs": {
    "road": { "wood": 1, "brick": 1 },
    "settlement": { "wood": 1, "brick": 1, "wool": 1, "grain": 1 },
    "city": { "grain": 2, "ore": 3 },
    "port": { "wood": 2, "brick": 1, "ore": 1 },
    "castle": { "brick": 3, "ore": 3, "grain": 1 },
    "scout": { "wool": 1, "grain": 1 }, "infantry": { "grain": 1, "wool": 1 },
    "archer": { "wood": 2, "wool": 1 }, "cavalry": { "grain": 2, "wool": 1, "ore": 1 },
    "siege": { "wood": 2, "brick": 1, "ore": 2 },
    "scoutShip": { "wood": 1, "wool": 1 }, "tradeShip": { "wood": 2, "wool": 1, "brick": 1 },
    "transport": { "wood": 3, "wool": 1 }, "frigate": { "wood": 2, "wool": 1, "ore": 1 },
    "galleon": { "wood": 3, "wool": 2, "ore": 3 }
  },
  "units": {
    "scout": { "atk": 0, "def": 1, "mp": 4, "vision": 3, "supply": 1 },
    "infantry": { "atk": 2, "def": 2, "mp": 2, "vision": 2, "supply": 1 },
    "archer": { "atk": 3, "def": 1, "mp": 2, "vision": 2, "supply": 1 },
    "cavalry": { "atk": 4, "def": 1, "mp": 4, "vision": 2, "supply": 2 },
    "siege": { "atk": 1, "def": 0, "mp": 1, "vision": 2, "supply": 2, "structureMult": 4 },
    "scoutShip": { "atk": 0, "def": 1, "mp": 8, "vision": 4 },
    "tradeShip": { "atk": 0, "def": 1, "mp": 5, "vision": 2 },
    "transport": { "atk": 0, "def": 1, "mp": 5, "vision": 2, "cargoSupply": 4 },
    "frigate": { "atk": 3, "def": 2, "mp": 6, "vision": 2 },
    "galleon": { "atk": 5, "def": 4, "mp": 4, "vision": 2 }
  },
  "structures": {
    "settlement": { "defense": 1, "vision": 2, "supply": 3, "vp": 1 },
    "city": { "defense": 2, "vision": 3, "supply": 5, "vp": 2 },
    "port": { "visionBonus": 1, "fleetCap": 3 },
    "castle": { "defense": 6, "vision": 4, "supplyBonus": 4, "vpBonus": 1 }
  },
  "combat": { "loserLossRatio": 0.7, "amphibiousMult": 0.75, "pillageThreshold": 6,
              "terrainBonus": { "hills": 1, "mountains": 2, "wood": 1 } },
  "map": {
    "bySize": [
      { "maxPlayers": 3, "radius": 8 }, { "maxPlayers": 4, "radius": 10 },
      { "maxPlayers": 6, "radius": 12 }, { "maxPlayers": 8, "radius": 15 }
    ],
    "minSeaGap": 3, "homeIslandHexes": [10, 14], "neutralIslandHexes": [4, 12],
    "neutralIslandsPerPlayer": 1.5
  }
}
```

---

## 17. Open questions for the owner, with assumed defaults

The agent MUST proceed with the defaults unless the owner answers otherwise.

1. **Movement model.** Units and ships move along the same vertex/edge graph as settlements and roads (assumed), versus moving tile-to-tile on hexes. Graph movement keeps Catan's structure placement and capture logic simple; hex movement feels more like a classic strategy game.
2. **Ships and colonies.** v0 had ships as route pieces on edges. v1 makes ships mobile units and expands overseas by **colonising from a transport ship**. OK to drop ship-edges?
3. **Turn order at 8 players.** Strictly sequential turns with a timer (assumed), or simultaneous planning/orders with a reveal step? Sequential is simpler; fog makes other turns less interesting to watch, so consider showing only visible events.
4. **Public information.** Victory-point totals public, hand sizes hidden (assumed). Should VP totals also be hidden, or should total unit counts be hidden?
5. **Home islands and teams.** One home island per player (assumed) versus shared islands, or team play (2v2, 4v4)?
6. **Unit limits.** Supply caps (assumed) so armies cannot snowball, or unlimited units limited only by cost? Also, should units have upkeep costs per turn?
7. **Hosting.** Where will it run (own VPS, Fly.io, Render, school server)? Is "name + room code" enough (assumed), or are accounts, persistence of results, or a public lobby list wanted?
8. **Scope extras.** Include development cards, longest road, or a pirate? Assumed no for v1. Is a 12★ target (assumed) right?
9. **Language.** English only (assumed) or German too?

---

## 18. Stretch goals (after M8, not required)

Pirate and sea monsters; neutral natives and treasure on unexplored islands; development cards; alliances and shared vision; spectator mode and replays from the command log; AI bots with difficulty levels; achievements; map editor; sound and music; mobile-optimised UI; Redis-backed multi-instance hosting; ranked accounts.

---

## 19. Agent working agreements

- Work milestone by milestone; commit often with clear messages; keep a `CHANGELOG.md`.
- Never ship code that has not passed typecheck, lint, tests and a real browser smoke run.
- Prefer small pure functions with unit tests over large stateful classes.
- Keep rules in `shared`, never duplicated in client and server.
- When something is ambiguous, pick the **[DEFAULT]**, document the decision in the README under "Decisions", and continue.
- Provide the final deliverable as a git repo or a zip that preserves folder structure, with a README that has exact commands for Windows and Linux.
