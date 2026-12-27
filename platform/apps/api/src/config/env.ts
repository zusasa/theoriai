export interface AppConfig { nodeEnv: string; port: number; databaseUrl: string; firebaseProjectId?: string; authDisabled: boolean; platformAdminEmails: string[] }
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnv = env.NODE_ENV ?? "development";
  const port = Number(env.PORT ?? 8080);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT must be an integer 1-65535");
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is required (non-owner app role; see README)");
  try { new URL(env.DATABASE_URL); } catch { throw new Error("DATABASE_URL must be a valid URL"); }
  const authDisabled = env.AUTH_DISABLED === "true";
  if (authDisabled && nodeEnv === "production") throw new Error("AUTH_DISABLED must never be true in production");
  if (!authDisabled && !env.FIREBASE_PROJECT_ID) throw new Error("FIREBASE_PROJECT_ID is required when auth is enabled");
  const platformAdminEmails = (env.PLATFORM_ADMIN_EMAILS ?? "").split(",").map(e=>e.trim().toLowerCase()).filter(Boolean);
  const invalid = platformAdminEmails.filter(e=>!EMAIL.test(e));
  if (invalid.length) throw new Error(`PLATFORM_ADMIN_EMAILS contains incomplete/invalid emails: ${invalid.join(", ")}`);
  return { nodeEnv, port, databaseUrl: env.DATABASE_URL, firebaseProjectId: env.FIREBASE_PROJECT_ID, authDisabled, platformAdminEmails };
}
