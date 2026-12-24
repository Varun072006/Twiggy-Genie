import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { getDb, schema } from "@/server/db";

type AuthInstance = ReturnType<typeof createAuth>;
let cachedAuth: AuthInstance | null = null;

function resolveBaseUrl(): string {
  if (process.env.BETTER_AUTH_URL) {
    return process.env.BETTER_AUTH_URL.replace(/\/$/, "");
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }
  return "http://localhost:3000";
}

function resolveTrustedOrigins(baseURL: string): string[] {
  const origins = new Set<string>([baseURL]);
  if (process.env.VERCEL_URL) {
    origins.add(`https://${process.env.VERCEL_URL}`);
  }
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    origins.add(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`);
  }
  return [...origins];
}

function createAuth() {
  const secret = process.env.BETTER_AUTH_SECRET;
  const isProd = process.env.NODE_ENV === "production";
  if (isProd && (!secret || secret.length < 32)) {
    throw new Error(
      "BETTER_AUTH_SECRET must be set to at least 32 characters in production.",
    );
  }

  const baseURL = resolveBaseUrl();

  return betterAuth({
    database: drizzleAdapter(getDb(), {
      provider: "pg",
      schema: {
        user: schema.users,
        session: schema.sessions,
        account: schema.accounts,
        verification: schema.verifications,
      },
    }),
    secret: secret || "dev-only-better-auth-secret-change-in-production-32bytes",
    baseURL,
    trustedOrigins: resolveTrustedOrigins(baseURL),
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
    },
    advanced: {
      useSecureCookies: baseURL.startsWith("https://"),
    },
    plugins: [nextCookies()],
  });
}

export function getAuth(): AuthInstance {
  if (!cachedAuth) {
    cachedAuth = createAuth();
  }
  return cachedAuth;
}
