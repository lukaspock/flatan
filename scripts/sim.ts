// Bot simulation (M6 acceptance, M8 balance). Plays complete games in-process: no sockets, no
// timers, seeded, so a run can be repeated exactly.
//
//   npm run sim -- --games 20 --players 4
//   npm run sim -- --games 30 --players 4 --styles balanced,turtle,army --seed 100
//
// Options: --games N (10)  --players N (4)  --seed N (1, game g uses seed+g)  --max-turns N
// (default 60 per player)  --vp N (12)  --styles a,b,c (balanced; seats are rotated per game)
// --json (machine readable)  --verbose (one line per game).  Exit code 1 when a game threw, broke
// an invariant, got a bot stuck, or (with --require-finish) did not finish.
import { runGame, type GameResult } from '../apps/server/src/bots/sim';
import { BOT_STYLES, type BotStyle } from '../apps/server/src/bots';

function parseArgs(argv: string[]): Record<string, string | true> {
  const out: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (!a.startsWith('--')) continue;
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[a.slice(2)] = true;
    else {
      out[a.slice(2)] = next;
      i++;
    }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const num = (v: string | true | undefined, d: number): number =>
  v === undefined || v === true ? d : Number(v);
const games = num(args.games, 10);
const players = num(args.players, 4);
const seed = num(args.seed, 1);
const maxTurns = num(args['max-turns'], 60 * players);
const vp = num(args.vp, 12);
const styles = (typeof args.styles === 'string' ? args.styles.split(',') : ['balanced']).map(
  (s) => {
    if (!(BOT_STYLES as readonly string[]).includes(s)) {
      console.error(`Unknown style "${s}". Use: ${BOT_STYLES.join(', ')}`);
      process.exit(2);
    }
    return s as BotStyle;
  },
);

const results: GameResult[] = [];
for (let g = 0; g < games; g++) {
  const r = runGame({ seed: seed + g, players, maxTurns, vpTarget: vp, styles, styleShift: g });
  results.push(r);
  if (args.verbose) {
    console.log(
      `game ${g} seed ${r.seed}: ${r.finished ? `winner ${r.winner} (${r.winnerStyle})` : 'UNFINISHED'} ` +
        `turns ${r.turns} vp [${r.vps.join(',')}] rejected ${r.rejected}/${r.commands} ${r.ms}ms` +
        (r.errors.length ? ` ERRORS ${r.errors.length}` : ''),
    );
  }
}

const finished = results.filter((r) => r.finished);
const avg = (xs: number[]): number => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const sum = (f: (r: GameResult) => number): number => results.reduce((a, r) => a + f(r), 0);
const built: Record<string, number> = {};
for (const r of results)
  for (const [k, n] of Object.entries(r.built)) built[k] = (built[k] ?? 0) + n;
const winnerVps = finished.map((r) => Math.max(...r.vps));
const vpHist: Record<number, number> = {};
for (const v of winnerVps) vpHist[v] = (vpHist[v] ?? 0) + 1;
const winsByStyle: Record<string, { wins: number; seats: number }> = {};
for (const r of results) {
  for (const s of r.styles) {
    winsByStyle[s] ??= { wins: 0, seats: 0 };
    (winsByStyle[s] as { wins: number; seats: number }).seats++;
  }
  if (r.winnerStyle) (winsByStyle[r.winnerStyle] as { wins: number }).wins++;
}
const winsBySeat: number[] = Array.from({ length: players }, () => 0);
for (const r of finished) {
  const seat = r.winner ? Number(r.winner.slice(1)) - 1 : -1;
  if (seat >= 0) winsBySeat[seat] = (winsBySeat[seat] ?? 0) + 1;
}
const capturesByStyle: Record<string, number> = {};
for (const r of results)
  for (const [k, n] of Object.entries(r.capturesByStyle))
    capturesByStyle[k] = (capturesByStyle[k] ?? 0) + n;
const rejectedBy: Record<string, number> = {};
for (const r of results)
  for (const [k, n] of Object.entries(r.rejectedByError)) rejectedBy[k] = (rejectedBy[k] ?? 0) + n;
const errors = results.flatMap((r) => r.errors.map((e) => `seed ${r.seed}: ${e}`));
const turnsFinished = finished.map((r) => r.turns).sort((a, b) => a - b);

const summary = {
  games,
  players,
  vpTarget: vp,
  maxTurns,
  finished: finished.length,
  avgTurns: Math.round(avg(finished.map((r) => r.turns)) * 10) / 10,
  avgRounds: Math.round(avg(finished.map((r) => r.turns / players)) * 10) / 10,
  medianTurns: turnsFinished[Math.floor(turnsFinished.length / 2)] ?? 0,
  turnsUnder150: finished.filter((r) => r.turns <= 150).length,
  winnerVp: vpHist,
  winsByStyle,
  winsBySeat,
  built,
  captures: sum((r) => r.captures),
  capturesByStyle,
  battles: sum((r) => r.battles),
  navalBattles: sum((r) => r.navalBattles),
  commands: sum((r) => r.commands),
  rejected: sum((r) => r.rejected),
  rejectedRate:
    Math.round(
      (sum((r) => r.rejected) /
        Math.max(
          1,
          sum((r) => r.commands),
        )) *
        10000,
    ) / 100,
  topRejections: Object.entries(rejectedBy)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8),
  exceptions: errors.length,
  avgGameMs: Math.round(avg(results.map((r) => r.ms))),
};

if (args.json) {
  console.log(JSON.stringify({ summary, errors: errors.slice(0, 10) }, null, 2));
} else {
  console.log(
    `\nSimulation: ${games} games, ${players} players, VP target ${vp}, turn cap ${maxTurns}`,
  );
  console.log(`finished        ${summary.finished}/${games}`);
  console.log(
    `turns (avg/med) ${summary.avgTurns} / ${summary.medianTurns}  (rounds ${summary.avgRounds}; <=150 turns: ${summary.turnsUnder150})`,
  );
  console.log(`winner VP       ${JSON.stringify(vpHist)}`);
  console.log(
    `wins by style   ${Object.entries(winsByStyle)
      .map(([s, v]) => `${s} ${v.wins}/${v.seats} seats`)
      .join(', ')}`,
  );
  console.log(
    `built           ${Object.entries(built)
      .sort()
      .map(([k, n]) => `${k}=${n}`)
      .join(' ')}`,
  );
  console.log(
    `captures ${summary.captures}, land battles ${summary.battles} (captures by style ${JSON.stringify(capturesByStyle)}), sea battles ${summary.navalBattles}`,
  );
  console.log(
    `commands ${summary.commands}, rejected ${summary.rejected} (${summary.rejectedRate}%), avg ${summary.avgGameMs} ms/game`,
  );
  for (const [k, n] of summary.topRejections) console.log(`  rejected x${n}: ${k}`);
  console.log(`exceptions/invariant failures: ${summary.exceptions}`);
  for (const e of errors.slice(0, 5)) console.log(`  ${e}`);
}
const hardFail = errors.length > 0 || (args['require-finish'] && finished.length < games);
process.exit(hardFail ? 1 : 0);
