/* global process, console, setTimeout, fetch */
// `npm run test:e2e`: build, start the production server on a free port with a throw-away data
// directory, run Playwright against it, shut the server down. Works on Windows, macOS and Linux.
//   npm run test:e2e                 build + test
//   npm run test:e2e -- --no-build   reuse the existing dist folders
// Extra arguments are passed to Playwright (e.g. --headed, --debug).
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build as buildBundle } from 'tsup';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const extra = process.argv.slice(2);
const skipBuild = extra.includes('--no-build') || process.env.E2E_SKIP_BUILD === '1';
const playwrightArgs = extra.filter((a) => a !== '--no-build');

function freePort() {
  return new Promise((res, rej) => {
    const s = createServer();
    s.once('error', rej);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => res(port));
    });
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitForHealth(url, child) {
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) throw new Error('server exited early');
    try {
      if ((await fetch(`${url}/healthz`)).ok) return;
    } catch {
      /* not up yet */
    }
    await sleep(200);
  }
  throw new Error('server did not become healthy in 20 s');
}

if (!skipBuild) {
  console.log('Building (client + server)...');
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const r = spawnSync(npm, ['run', 'build'], {
    cwd: root,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

// Bundle the protocol helper bot into plain JS for the Playwright process (see smoke.spec.ts).
const botBundle = join(mkdtempSync(join(tmpdir(), 'catan-e2e-bot-')), 'bot-core.mjs');
await buildBundle({
  entry: [join(root, 'scripts/bot-core.ts')],
  format: ['esm'],
  platform: 'node',
  target: 'node20',
  outDir: dirname(botBundle),
  outExtension: () => ({ js: '.mjs' }),
  noExternal: [/.*/],
  clean: false,
  silent: true,
  config: false,
  // socket.io-client and friends are CommonJS: give the ESM bundle a require().
  banner: {
    js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);",
  },
});

const port = await freePort();
const dataDir = mkdtempSync(join(tmpdir(), 'catan-e2e-'));
const baseUrl = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [join(root, 'apps/server/dist/index.js')], {
  cwd: root,
  env: {
    ...process.env,
    NODE_ENV: 'production',
    PORT: String(port),
    HOST: '127.0.0.1',
    DATA_DIR: dataDir,
    LOG_LEVEL: 'warn',
  },
  stdio: ['ignore', 'inherit', 'inherit'],
});

let code = 1;
try {
  await waitForHealth(baseUrl, server);
  console.log(`Server up on ${baseUrl}; running Playwright...`);
  const cli = require.resolve('@playwright/test/cli');
  const result = spawnSync(process.execPath, [cli, 'test', ...playwrightArgs], {
    cwd: root,
    stdio: 'inherit',
    env: { ...process.env, E2E_BASE_URL: baseUrl, E2E_BOT_BUNDLE: botBundle },
  });
  code = result.status ?? 1;
} catch (err) {
  console.error(String(err));
} finally {
  server.kill('SIGTERM');
  await sleep(300);
  if (server.exitCode === null) server.kill('SIGKILL');
  try {
    rmSync(dataDir, { recursive: true, force: true });
    rmSync(dirname(botBundle), { recursive: true, force: true });
  } catch {
    /* sqlite may still hold the file on Windows; the OS temp cleaner will get it */
  }
}
process.exit(code);
