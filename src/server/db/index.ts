import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type DbClient = PostgresJsDatabase<typeof schema>;

const globalForDb = globalThis as unknown as {
  __twiggyPgClient?: ReturnType<typeof postgres>;
  __twiggyDb?: DbClient;
};

/**
 * Lazily initializes Drizzle over `postgres.js`, supporting Supabase Postgres
 * (direct, session pooler, or transaction pooler on port 6543), Neon Postgres,
 * and local Postgres without throwing during builds when DATABASE_URL is absent.
 */
export function getDb(): DbClient {
  if (globalForDb.__twiggyDb) return globalForDb.__twiggyDb;

  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL is not set. Copy .env.example to .env and configure your Supabase (or Postgres) connection string.",
    );
  }

  const isLocal = /@(?:localhost|127\.0\.0\.1)(?::|\/)/i.test(url);
  const client = postgres(url, {
    // Required for Supabase Transaction Pooler (Supavisor, port 6543) & PgBouncer.
    prepare: false,
    // Keep serverless connection footprint small.
    max: process.env.VERCEL ? 1 : 5,
    // Recycle idle connections quickly so Supabase pooler doesn't drop them mid-request.
    idle_timeout: 10,
    max_lifetime: 180,
    connect_timeout: 15,
    keep_alive: 10,
    ...(isLocal ? {} : { ssl: "require" }),
  });

  const db = drizzle(client, { schema });
  globalForDb.__twiggyPgClient = client;
  globalForDb.__twiggyDb = db;
  return db;
}

export async function closeDb(): Promise<void> {
  if (globalForDb.__twiggyPgClient) {
    await globalForDb.__twiggyPgClient.end({ timeout: 5 });
    globalForDb.__twiggyPgClient = undefined;
    globalForDb.__twiggyDb = undefined;
  }
}

export { schema };
