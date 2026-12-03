# Changelog

## 0.1.0 - M0 scaffold (Wave 0)

- Monorepo with npm workspaces: `packages/shared`, `apps/server`, `apps/client`.
- Strict TypeScript, ESLint (flat config), Prettier, Vitest, GitHub Actions CI.
- `config/balance.json` (Plan section 16) with a typed `balance` export.
- Shared: seeded RNG (mulberry32), full hex/vertex/edge geometry (`coords.ts`), data model
  (`types.ts`, `view.ts`), zod protocol (`protocol.ts`), rules plug-in registry with empty
  modules, fog stub (`buildView`), `createInitialState`.
- Server: Fastify (static client + `/healthz`) and Socket.IO namespace `/game` with a working
  lobby (create, join, rejoin, leave, settings), join codes, reconnect tokens, rate limiting.
- Client: React + Vite + Zustand lobby, connection banner, error toasts, game screen placeholder.
- M0 acceptance test: two Socket.IO clients create/join a room and see each other's names.
