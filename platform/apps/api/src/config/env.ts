export interface GoogleOAuthConfig { clientId?: string; clientSecret?: string; redirectUri?: string }
export interface TwilioConfig { accountSid?: string; authToken?: string; fromNumber?: string; webhookBaseUrl?: string }
export interface StripeConfig { secretKey?: string; webhookSecret?: string;
  /** Owner-set Stripe Price ids per plan; no invented prices in code. */
  priceIds: Partial<Record<"pilot"|"growth"|"multi_location", string>> }
export interface AppConfig {
  nodeEnv: string; port: number; databaseUrl: string; firebaseProjectId?: string;
  authDisabled: boolean; platformAdminEmails: string[];
  /** Base64 (44 chars) or hex (64 chars) 32-byte AES-256 vault key.
   * Production: injected from Secret Manager; envelope data keys are
   * wrapped by Cloud KMS in the connector-worker deployment. Required in
   * production; optional locally (credential writes then fail with a clear
   * config error instead of storing anything plaintext). */
  credentialEncryptionKey?: string;
  credentialKeyVersion: number;
  googleOAuth: GoogleOAuthConfig;
  twilio: TwilioConfig;
  stripe: StripeConfig;
  executionRateLimitPerMinute: number;
}
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function parseVaultKey(raw: string | undefined): Buffer | null {
  if (!raw) return null;
  if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, "hex");
  const buf = Buffer.from(raw, "base64");
  return buf.length === 32 ? buf : null;
}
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
  const credentialEncryptionKey = env.CREDENTIAL_ENCRYPTION_KEY || undefined;
  if (credentialEncryptionKey && !parseVaultKey(credentialEncryptionKey))
    throw new Error("CREDENTIAL_ENCRYPTION_KEY must be a 32-byte key (base64 or 64-char hex); generate with: openssl rand -base64 32");
  if (nodeEnv === "production" && !credentialEncryptionKey)
    throw new Error("CREDENTIAL_ENCRYPTION_KEY is required in production (Secret Manager/KMS; see README)");
  const credentialKeyVersion = Number(env.CREDENTIAL_KEY_VERSION ?? 1);
  if (!Number.isInteger(credentialKeyVersion) || credentialKeyVersion < 1)
    throw new Error("CREDENTIAL_KEY_VERSION must be a positive integer");
  const googleOAuth: GoogleOAuthConfig = {
    clientId: env.GOOGLE_OAUTH_CLIENT_ID || undefined,
    clientSecret: env.GOOGLE_OAUTH_CLIENT_SECRET || undefined,
    redirectUri: env.GOOGLE_OAUTH_REDIRECT_URI || undefined,
  };
  const oauthParts = [googleOAuth.clientId, googleOAuth.clientSecret, googleOAuth.redirectUri].filter(Boolean).length;
  if (oauthParts > 0 && oauthParts < 3)
    throw new Error("Google OAuth requires GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET and GOOGLE_OAUTH_REDIRECT_URI together (or none)");
  if (googleOAuth.redirectUri) {
    let u: URL;
    try { u = new URL(googleOAuth.redirectUri); } catch { throw new Error("GOOGLE_OAUTH_REDIRECT_URI must be a valid URL"); }
    if (nodeEnv === "production" && u.protocol !== "https:") throw new Error("GOOGLE_OAUTH_REDIRECT_URI must be https in production");
  }
  const executionRateLimitPerMinute = Number(env.EXECUTION_RATE_LIMIT_PER_MINUTE ?? 60);
  if (!Number.isInteger(executionRateLimitPerMinute) || executionRateLimitPerMinute < 1 || executionRateLimitPerMinute > 10000)
    throw new Error("EXECUTION_RATE_LIMIT_PER_MINUTE must be an integer 1-10000");
  if (nodeEnv === "production" &&
      (env.GOOGLE_MOCK_TRANSPORT === "1" || env.TWILIO_MOCK_TRANSPORT === "1" || env.STRIPE_MOCK_TRANSPORT === "1"))
    throw new Error("Mock provider transports are test-only and must never run in production");
  const twilio: TwilioConfig = {
    accountSid: env.TWILIO_ACCOUNT_SID || undefined,
    authToken: env.TWILIO_AUTH_TOKEN || undefined,
    fromNumber: env.TWILIO_FROM_NUMBER || undefined,
    webhookBaseUrl: env.TWILIO_WEBHOOK_BASE_URL || undefined,
  };
  const twilioParts = [twilio.accountSid, twilio.authToken, twilio.fromNumber].filter(Boolean).length;
  if (twilioParts > 0 && twilioParts < 3)
    throw new Error("Twilio requires TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM_NUMBER together (or none)");
  if (twilio.fromNumber && !/^\+[1-9][0-9]{6,14}$/.test(twilio.fromNumber))
    throw new Error("TWILIO_FROM_NUMBER must be E.164 (+1...)");
  const stripe: StripeConfig = {
    secretKey: env.STRIPE_SECRET_KEY || undefined,
    webhookSecret: env.STRIPE_WEBHOOK_SECRET || undefined,
    priceIds: {
      pilot: env.STRIPE_PRICE_PILOT || undefined,
      growth: env.STRIPE_PRICE_GROWTH || undefined,
      multi_location: env.STRIPE_PRICE_MULTI_LOCATION || undefined,
    },
  };
  if ((stripe.secretKey && !stripe.webhookSecret) || (!stripe.secretKey && stripe.webhookSecret))
    throw new Error("Stripe requires STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET together (or none)");
  return { nodeEnv, port, databaseUrl: env.DATABASE_URL, firebaseProjectId: env.FIREBASE_PROJECT_ID,
    authDisabled, platformAdminEmails, credentialEncryptionKey, credentialKeyVersion,
    googleOAuth, twilio, stripe, executionRateLimitPerMinute };
}
