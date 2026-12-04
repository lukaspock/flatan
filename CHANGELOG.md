# Changelog

Milestones follow Plan.md section 15.

## Structure ladder and archetypes

- Settlement -> Village -> City -> Capital (one per player). Choosing a village fixes an archetype:
  Port (shipyard, harbour trade, fleet cap by level; capital port trades 2:1), Fortress (defence
  3/5/8, supply, siege engines needed from a city), Trade (protects 2/4/6 cards from the robber and
  from the 7 discard; development cards draw 1/2/3 and keep the best) and Gathering (+1/+1/+2 per
  producing hex). The old Port-city and Castle upgrades are gone; their values live in
  `config/balance.json` under `archetypes`.
- Commands: `upgrade:village` (with archetype), `upgrade:city` (village only), `upgrade:capital`.
  A captured capital becomes a city when its new owner already has one.
- Board art per level and archetype (`drawStructure` in `board/pieces.ts`); structure panel, build
  menu, help table, tutorial and bots follow the ladder. Fog ghosts carry kind and archetype only
  for structures that were actually seen.

## Interactive tutorial (client)

- The passive 7 step overlay is replaced by an offline, hands-on tutorial of about 40 steps. It runs
  with no server: `TutorialSession` drives the real shared rules engine (`applyCommand`,
  `updateKnowledge`, `buildView`) on a scripted world and plugs into the Game screen through the
  existing transport seam (`setTransport`) plus an `offline` mode of the session store. The normal
  Board, ActionBar, panels and HUD are reused. A scripted Bot takes simple turns.
- Coach layer: pure step engine (`tutorial/engine.ts`, unit-tested), speech-bubble card with spotlight
  and board hints, advance by doing the thing, friendly refusals for unrelated actions, Back, Skip
  step, Exit, "step n of N", aria-live text, keyboard (arrows, Esc), reduced motion.
- Covers goal, board, setup, fog, dice, building, trading, robber, ports and ships, land units, moving,
  sailing and colonising, combat, siege, pillage, naval combat, caps and the bonus titles.
- First run: a "New here?" offer (Start / Maybe later / Don't ask again, flag `catan.tutorial`). The
  tutorial stays on the landing screen (Tutorial button) and in the Help menu (`?`).
- Completion screen with a recap and "Create a lobby" / "Back to menu". English and German texts.

## M8 - Polish (client)

- Board art: shoreline foam on coastal sea hexes (shared vector contexts, no per-frame work), tiles
  with gradients and decorations, harbour with boat, castle with towers, owner shape badges.
  Camera tween, hover highlight and selection pulse are switched off with `prefers-reduced-motion`.
- Full German translation with a language switcher (lobby and game top bar), saved in `localStorage`,
  default from `navigator.language`. German tables are typed, so a missing key fails the build.
  Known server errors, log lines, notices and action labels are translated by pattern
  (`i18n.serverText.ts`), unknown text falls back to the raw server text.
- Onboarding: 7 step tutorial (opens in the first game, reopen with `?`), rules cheat sheet generated
  from `config/balance.json` (costs, unit stats, combat basics, keys), tooltips with cost and
  prerequisites on every action button.
- Accessibility: visible focus rings, skip link, focus trap and Esc in dialogs, aria labels on board
  controls and minimap, shape markers beside every player colour, better muted-text contrast, reduced
  motion.
- Docs: README (How to play, Architecture, Decisions rewritten), `docs/PLAYING.md` (German guide).

## M7 - Rooms and hosting

- Join codes, passwords, SQLite persistence (command journal plus snapshots) with restart recovery,
  reconnect by token, turn and setup timers, idle handling, Dockerfile, compose file, Caddy and nginx
  examples, `docs/DEPLOY.md`.
- Playwright smoke test and bot-based load check (`npm run test:e2e`, `npm run bots`).

## M6 - Castles and economy polish

- Castle upgrade and rules (siege needed), harbour ratios, trade ships and routes, Largest Army and
  Master of the Seas, victory tuning.

## M5 - Ships

- Port city upgrade and shipyard, scout/trade/transport/frigate/galleon, embark, unload, colonize,
  naval combat, bombard, blockade.

## M4 - Units and combat (land)

- Recruit, stacks, movement, supply cap, combat engine, capture, pillage, splitting, ambush; unit UI
  with path preview and combat forecast.

## M3 - Fog of war

- Knowledge, vision, ghosts, beacons, `buildView`, no-leak tests, fog rendering, probe-proof errors.

## M2 - Big archipelago

- Seeded map generator with player scaling up to 8 players, home islands, balanced numbers, minimap.

## M1 - Core Catan port

- Setup, dice, production, roads, settlements, cities, bank and player trade, robber, victory, the
  PixiJS board with pan and zoom, game UI.

## M0 - Scaffold (0.1.0)

- Monorepo with npm workspaces: `packages/shared`, `apps/server`, `apps/client`.
- Strict TypeScript, ESLint (flat config), Prettier, Vitest, GitHub Actions CI.
- `config/balance.json` (Plan section 16) with a typed `balance` export.
- Shared: seeded RNG, hex/vertex/edge geometry, data model, zod protocol, rules registry, fog stub.
- Server: Fastify and Socket.IO lobby (create, join, rejoin, leave, settings), join codes, reconnect
  tokens, rate limiting. Client lobby with connection banner and error toasts.
