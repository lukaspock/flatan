/* global process, console, setTimeout, Buffer */
// Headless bots (Plan 14.9 load sanity + seat filler).
//
//   npm run bots -- --players 8 --turns 100              load test against http://localhost:3000
//   npm run bots -- --url http://host:3000 --players 8   load test against another server
//   npm run bots -- --room ABC234 --fill 3               add 3 bots to an existing lobby and keep
//                                                        playing until the game ends (Ctrl-C stops)
//
// Options: --url --players --turns --seed --vp (victory points, default 30) --stall (seconds
// without any progress before the run fails, default 30) --timeout (overall seconds, default 600).
// Bots use only protocol events and PlayerViews. Exit code 1 when errors were seen.
//
// Run through tsx (the npm script does) because the shared package is TypeScript source.
import { Bot } from './bot-core.ts';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[key] = true;
    else {
      out[key] = next;
      i++;
    }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  console.log(
    'Usage: npm run bots -- [--url URL] [--players 8] [--turns 100] [--seed N] [--vp 30]',
  );
  console.log('       npm run bots -- --room CODE --fill N [--url URL]');
  process.exit(0);
}
const num = (v, d) => (v === undefined || v === true ? d : Number(v));
const url = String(args.url ?? 'http://localhost:3000');
const players = num(args.players, 8);
const targetTurns = num(args.turns, 100);
const baseSeed = num(args.seed, Math.floor(Math.random() * 1e9));
const stallMs = num(args.stall, 30) * 1000;
const overallMs = num(args.timeout, 600) * 1000;
const fillCode = typeof args.room === 'string' ? args.room.toUpperCase() : null;
const fillCount = num(args.fill, 1);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pct = (sorted, p) =>
  sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] : 0;
const fmt = (n) => n.toFixed(1);
const kb = (n) => (n / 1024).toFixed(1);

async function fillSeats() {
  const bots = [];
  for (let i = 0; i < fillCount; i++) {
    const bot = new Bot({ url, name: `Bot ${i + 1}`, seed: baseSeed + i });
    await bot.connect();
    await bot.join(fillCode);
    bot.play();
    bots.push(bot);
    console.log(
      `Bot ${i + 1} joined room ${fillCode}. It starts playing when the host starts the game.`,
    );
  }
  process.on('SIGINT', () => {
    bots.forEach((b) => b.stop());
    process.exit(0);
  });
  // Run until every bot saw a winner.
  for (;;) {
    await sleep(2000);
    if (bots.every((b) => b.view?.winner)) break;
  }
  console.log('Game over.');
  bots.forEach((b) => b.stop());
}

async function loadTest() {
  console.log(`Load test: ${players} bots, ~${targetTurns} turns, server ${url}, seed ${baseSeed}`);
  const bots = [];
  const mk = (i) => new Bot({ url, name: `Bot${i + 1}`, seed: baseSeed + i });
  const host = mk(0);
  bots.push(host);
  await host.connect();
  const settings = {
    maxPlayers: players,
    vpTarget: num(args.vp, 30),
    turnSeconds: 0,
    fog: true,
    seed: baseSeed % 0xffffffff,
  };
  const { code } = await host.create(settings);
  for (let i = 1; i < players; i++) {
    const b = mk(i);
    bots.push(b);
    await b.connect();
    await b.join(code);
  }
  console.log(`Room ${code}: ${bots.length} bots seated.`);

  let turns = 0;
  let lastProgress = Date.now();
  for (const b of bots) {
    b.onTurnEnded = () => {
      turns++;
      lastProgress = Date.now();
    };
    b.play();
  }
  const t0 = Date.now();
  const started = await host.start();
  if (!started.ok) throw new Error(`room:start failed: ${started.error}`);

  let outcome = 'turn target reached';
  for (;;) {
    await sleep(250);
    if (turns >= targetTurns) break;
    if (bots.some((b) => b.view?.winner)) {
      outcome = 'a bot won before the turn target';
      break;
    }
    // Setup turns do not call onTurnEnded, so treat any view as progress too.
    const rev = Math.max(...bots.map((b) => b.view?.rev ?? 0));
    if (rev !== (loadTest.lastRev ?? -1)) {
      loadTest.lastRev = rev;
      lastProgress = Date.now();
    }
    if (Date.now() - lastProgress > stallMs) {
      outcome = `STALLED: no progress for ${stallMs / 1000}s`;
      host.stats.errors.push(outcome);
      for (const b of bots) console.log('  ' + b.describe());
      break;
    }
    if (Date.now() - t0 > overallMs) {
      outcome = 'OVERALL TIMEOUT';
      host.stats.errors.push(outcome);
      break;
    }
  }
  const elapsed = (Date.now() - t0) / 1000;
  bots.forEach((b) => b.stop());
  await sleep(100);

  // ---------- report ----------
  const errors = bots.flatMap((b) => b.stats.errors.map((e) => `${b.name}: ${e}`));
  const rejected = bots.reduce((n, b) => n + b.stats.rejected, 0);
  const commands = bots.reduce((n, b) => n + b.stats.commands, 0);
  const ack = bots.flatMap((b) => b.stats.ackMs).sort((a, b) => a - b);
  const turnMs = bots.flatMap((b) => b.stats.turnMs).sort((a, b) => a - b);
  const BUDGET = 50 * 1024;
  console.log(`\nResult: ${outcome}`);
  console.log(
    `Player-turns completed: ${turns} in ${fmt(elapsed)} s; final rev ${Math.max(...bots.map((b) => b.view?.rev ?? 0))}`,
  );
  console.log(
    `Commands sent: ${commands}, refused by server: ${rejected}, hard errors: ${errors.length}`,
  );
  const samples = [...new Set(bots.flatMap((b) => b.stats.rejectedSamples))].slice(0, 5);
  if (samples.length) console.log(`  refused examples: ${samples.join(' | ')}`);
  console.log(
    `Command ack latency ms: p50 ${fmt(pct(ack, 50))}, p95 ${fmt(pct(ack, 95))}, max ${fmt(ack.at(-1) ?? 0)}`,
  );
  console.log(
    `Own turn duration ms (became active -> turn:end acked): p50 ${fmt(pct(turnMs, 50))}, p95 ${fmt(pct(turnMs, 95))}, max ${fmt(turnMs.at(-1) ?? 0)}`,
  );
  console.log(`\nView size per player (JSON bytes of each "view" event; budget ${kb(BUDGET)} KB):`);
  let overBudget = false;
  for (const b of bots) {
    const sizes = [...b.stats.viewBytes].sort((x, y) => x - y);
    const avg = sizes.reduce((s, n) => s + n, 0) / Math.max(1, sizes.length);
    const max = sizes.at(-1) ?? 0;
    if (max > BUDGET) overBudget = true;
    console.log(
      `  ${b.name.padEnd(6)} views ${String(sizes.length).padStart(4)}  avg ${kb(avg).padStart(6)} KB  p95 ${kb(pct(sizes, 95)).padStart(6)} KB  max ${kb(max).padStart(6)} KB ${max > BUDGET ? ' OVER BUDGET' : ''}`,
    );
  }
  const last = bots[0].view;
  if (last) {
    const parts = Object.entries(last)
      .map(([k, v]) => [k, Buffer.byteLength(JSON.stringify(v) ?? '')])
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);
    console.log(
      `Largest parts of the last view (Bot1): ${parts.map(([k, n]) => `${k} ${kb(n)} KB`).join(', ')}`,
    );
  }
  for (const e of errors.slice(0, 10)) console.log(`ERROR ${e}`);
  const failed =
    errors.length > 0 ||
    overBudget ||
    outcome.startsWith('STALLED') ||
    outcome.startsWith('OVERALL');
  console.log(failed ? '\nFAILED' : '\nPASSED');
  process.exit(failed ? 1 : 0);
}

(fillCode ? fillSeats() : loadTest()).catch((err) => {
  console.error('Bots failed:', err);
  process.exit(1);
});
