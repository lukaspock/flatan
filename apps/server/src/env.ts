// Environment variables (Plan section 13). Parsed once at start-up with sensible defaults.
import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  HOST: z.string().default('0.0.0.0'),
  PUBLIC_ORIGIN: z.string().optional(), // used for CORS and invite links
  DATA_DIR: z.string().default('./data'), // SQLite volume (persistence agent)
  MAX_ROOMS: z.coerce.number().int().min(1).default(100),
  ROOM_TTL_HOURS: z.coerce.number().min(0.01).default(24),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  ADMIN_TOKEN: z.string().optional(), // enables admin endpoints (later)
});

export type Env = z.infer<typeof envSchema>;

export function readEnv(source: Record<string, string | undefined> = process.env): Env {
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== ''));
  return envSchema.parse(cleaned);
}
