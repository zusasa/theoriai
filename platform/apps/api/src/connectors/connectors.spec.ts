import { randomBytes } from "node:crypto";
import { CredentialVault } from "./vault";
import { assertAllowedProviderUrl, GOOGLE_ALLOWED_HOSTS } from "./ssrf";
import { GoogleAdapter, type Transport } from "./google-adapter";

const vaultEnv = {
  DATABASE_URL: "postgres://app:secret@localhost:5432/sheszo",
  FIREBASE_PROJECT_ID: "sheszo",
  CREDENTIAL_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
} as NodeJS.ProcessEnv;

describe("credential vault", () => {
  it("round-trips AES-256-GCM and binds envelope to org+connection (AAD)", () => {
    const vault = new CredentialVault(vaultEnv);
    const env = vault.encrypt("refresh-token-value", "org-1", "conn-1");
    expect(env.ciphertext).not.toContain("refresh-token-value");
    expect(vault.decrypt(env, "org-1", "conn-1")).toBe("refresh-token-value");
    expect(() => vault.decrypt(env, "org-2", "conn-1")).toThrow();
    expect(() => vault.decrypt(env, "org-1", "conn-2")).toThrow();
    const tampered = { ...env, ciphertext: Buffer.from("tampered!!").toString("base64") };
    expect(() => vault.decrypt(tampered, "org-1", "conn-1")).toThrow();
  });
  it("fails clearly when no key is configured", () => {
    const vault = new CredentialVault({ DATABASE_URL: vaultEnv.DATABASE_URL, FIREBASE_PROJECT_ID: "sheszo" } as NodeJS.ProcessEnv);
    expect(vault.configured).toBe(false);
    expect(() => vault.encrypt("x", "o", "c")).toThrow(/CREDENTIAL_ENCRYPTION_KEY/);
  });
});

describe("SSRF guard", () => {
  it("allows exact provider hosts over https only", () => {
    expect(assertAllowedProviderUrl("https://www.googleapis.com/calendar/v3/x", GOOGLE_ALLOWED_HOSTS).hostname)
      .toBe("www.googleapis.com");
    for (const bad of [
      "http://www.googleapis.com/x",
      "https://169.254.169.254/latest/meta-data",
      "https://www.googleapis.com.evil.com/x",
      "https://user:pass@www.googleapis.com/x",
      "https://localhost/x",
    ]) expect(() => assertAllowedProviderUrl(bad, GOOGLE_ALLOWED_HOSTS)).toThrow();
  });
});

describe("google adapter (mocked transport, tests only)", () => {
  const creds = { refreshToken: "rt", clientId: "cid", clientSecret: "secret" };
  it("refreshes token then lists calendar events, normalized", async () => {
    const calls: string[] = [];
    const transport: Transport = async (url) => {
      calls.push(url);
      if (url.includes("oauth2.googleapis.com")) return { status: 200, body: { access_token: "at" } };
      return { status: 200, body: { items: [{ id: "e1", summary: "Job", start: { dateTime: "2026-12-28T10:00:00Z" } }] } };
    };
    const result = await new GoogleAdapter(transport).execute("google_calendar.list_events",
      { timeMin: "2026-12-28T00:00:00Z", timeMax: "2026-12-29T00:00:00Z" }, creds);
    expect(result.ok).toBe(true);
    expect((result.output?.events as any[])[0].id).toBe("e1");
    expect(calls[1]).toContain("calendars/primary/events");
  });
  it("sends gmail as base64url raw and rejects header injection via schema", async () => {
    let sentBody = "";
    const transport: Transport = async (url, init) => {
      if (url.includes("oauth2.googleapis.com")) return { status: 200, body: { access_token: "at" } };
      sentBody = init.body ?? "";
      return { status: 200, body: { id: "m1", threadId: "t1" } };
    };
    const adapter = new GoogleAdapter(transport);
    const ok = await adapter.execute("gmail.send_message",
      { to: ["a@example.com"], subject: "Hi", body: "Hello" }, creds);
    expect(ok.ok).toBe(true);
    const raw = JSON.parse(sentBody).raw as string;
    expect(Buffer.from(raw, "base64url").toString()).toContain("Subject: Hi");
    const bad = await adapter.execute("gmail.send_message",
      { to: ["a@example.com"], subject: "Hi\r\nBcc: evil@example.com", body: "x" }, creds);
    expect(bad.ok).toBe(false);
  });
  it("fails honestly when provider rejects the refresh token", async () => {
    const transport: Transport = async () => ({ status: 400, body: { error: "invalid_grant" } });
    const result = await new GoogleAdapter(transport).execute("gmail.search_messages",
      { query: "invoice" }, creds);
    expect(result.ok).toBe(false);
    expect(result.errorCode).toBe("provider_http_400");
  });
});

import { ConnectorRegistry, GmailConnector, GoogleCalendarConnector, TOOL_ALIASES } from "./connector";
describe("connector framework", () => {
  const client = async () => ({ execute: async () => ({ ok: true, output: { events: [] } }) });
  it("registry resolves provider/tool/alias; UNKNOWN_TOOL for bad tools", async () => {
    const reg = new ConnectorRegistry()
      .register(new GoogleCalendarConnector(client)).register(new GmailConnector(client));
    expect(reg.resolve("google_calendar")?.provider).toBe("google_calendar");
    expect(reg.resolve("gmail.send_message")?.provider).toBe("gmail");
    expect(TOOL_ALIASES["calendar.check_availability"]).toBe("google_calendar.list_events");
    const cal = reg.resolve("google_calendar")!;
    expect(cal.getTools().map((t) => t.permission)).toEqual(["READ", "WRITE"]);
    const bad = await cal.execute("calendar.delete_everything", {}, { organizationId: "o", businessId: "b", connectionId: "c" });
    expect(bad.success).toBe(false); expect(bad.error?.code).toBe("UNKNOWN_TOOL");
    const ok = await cal.execute("calendar.check_availability", {}, { organizationId: "o", businessId: "b", connectionId: "c" });
    expect(ok.success).toBe(true);
  });
});
