// Entry point: read env vars, start the server, print where to connect.
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { readEnv } from './env';
import { SqliteRepository } from './persistence';
import { createServer } from './server';

function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((i): i is NonNullable<typeof i> => Boolean(i) && i!.family === 'IPv4' && !i!.internal)
    .map((i) => i.address);
}

async function main() {
  const env = readEnv();
  const repository = new SqliteRepository(join(env.DATA_DIR, 'catan.db'));
  const server = await createServer({ ...env, deps: { repository } });
  const port = await server.listen();

  console.log(`\nFlatan: Seas & Conquest server is running.`);
  console.log(`  This computer:  http://localhost:${port}`);
  for (const ip of lanAddresses()) console.log(`  On your network: http://${ip}:${port}`);
  if (env.PUBLIC_ORIGIN) console.log(`  Public address:  ${env.PUBLIC_ORIGIN}`);
  console.log('');

  let closing = false;
  const shutdown = async () => {
    if (closing) return;
    closing = true;
    console.log('Shutting down...');
    await server.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Could not start the server:', err);
  process.exit(1);
});
