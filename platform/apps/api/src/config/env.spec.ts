import { loadConfig } from "./env";
const base = { DATABASE_URL: "postgres://u:p@localhost:5432/db", FIREBASE_PROJECT_ID: "sheszo", PLATFORM_ADMIN_EMAILS: "sheszo@gmail.com,zedzure@gmail.com,mcculloughkenya65@gmail.com" } as NodeJS.ProcessEnv;
describe("config validation", () => {
  it("accepts locked admin list", () => { expect(loadConfig(base).platformAdminEmails).toHaveLength(3); });
  it("rejects missing database, prod auth bypass, incomplete admin email, bad port", () => {
    expect(() => loadConfig({ ...base, DATABASE_URL: "" })).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({ ...base, NODE_ENV: "production", AUTH_DISABLED: "true" })).toThrow(/AUTH_DISABLED/);
    expect(() => loadConfig({ ...base, PLATFORM_ADMIN_EMAILS: "zedure@gmail" })).toThrow(/incomplete/);
    expect(() => loadConfig({ ...base, PORT: "99999" })).toThrow(/PORT/);
  });
  it("validates vault key and Google OAuth config (Phase 3)", () => {
    expect(() => loadConfig({ ...base, CREDENTIAL_ENCRYPTION_KEY: "too-short" })).toThrow(/CREDENTIAL_ENCRYPTION_KEY/);
    expect(() => loadConfig({ ...base, NODE_ENV: "production" })).toThrow(/CREDENTIAL_ENCRYPTION_KEY is required/);
    expect(loadConfig({ ...base, CREDENTIAL_ENCRYPTION_KEY: "a".repeat(64) }).credentialKeyVersion).toBe(1);
    expect(() => loadConfig({ ...base, GOOGLE_OAUTH_CLIENT_ID: "only-id" })).toThrow(/Google OAuth requires/);
    expect(() => loadConfig({ ...base, EXECUTION_RATE_LIMIT_PER_MINUTE: "0" })).toThrow(/RATE_LIMIT/);
  });
});
