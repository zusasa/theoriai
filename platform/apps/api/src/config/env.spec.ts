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
});
