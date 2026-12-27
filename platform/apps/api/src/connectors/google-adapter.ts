import {
  CalendarCreateEventInput, CalendarListEventsInput, GmailSearchMessagesInput,
  GmailSendMessageInput,
} from "@sheszo/contracts";
import { z } from "zod";
import { assertAllowedProviderUrl, GOOGLE_ALLOWED_HOSTS } from "./ssrf";

// Provider responses are untrusted input: parse with Zod, never cast.
const TokenResponse = z.object({ access_token: z.string().min(1) }).passthrough();
const CodeExchangeResponse = z.object({ access_token: z.string().min(1), refresh_token: z.string().optional(), scope: z.string().optional() }).passthrough();
const UserInfoResponse = z.object({ sub: z.string().min(1), email: z.string().optional() }).passthrough();
const CalendarListResponse = z.object({ items: z.array(z.object({
  id: z.string(), summary: z.string().nullable().optional(), status: z.string().nullable().optional(),
  start: z.unknown().optional(), end: z.unknown().optional(), htmlLink: z.string().nullable().optional(),
}).passthrough()).default([]) }).passthrough();
const CalendarEventResponse = z.object({ id: z.string(), htmlLink: z.string().nullable().optional(), status: z.string().nullable().optional() }).passthrough();
const GmailSearchResponse = z.object({
  messages: z.array(z.object({ id: z.string(), threadId: z.string() }).passthrough()).default([]),
  resultSizeEstimate: z.number().optional(),
}).passthrough();
const GmailSendResponse = z.object({ id: z.string(), threadId: z.string().nullable().optional() }).passthrough();
const ProviderErrorBody = z.object({ error: z.union([z.string(), z.object({ message: z.string().optional() }).passthrough()]).optional() }).passthrough();

/**
 * Typed Google connector adapter (Calendar + Gmail). Real HTTP client code:
 * refreshes the vaulted refresh token, then calls the provider API.
 * Without real credentials / OAuth client config it fails honestly with a
 * structured error — it never fabricates provider data. Transport is
 * injectable so unit tests can mock HTTP; production uses fetch with
 * timeout, redirect refusal, and the SSRF host allowlist.
 */
export interface TransportResponse { status: number; body: unknown; requestId?: string }
export type Transport = (url: string, init: {
  method: string; headers: Record<string, string>; body?: string;
}) => Promise<TransportResponse>;

export const fetchTransport: Transport = async (url, init) => {
  assertAllowedProviderUrl(url, GOOGLE_ALLOWED_HOSTS);
  const res = await fetch(url, {
    method: init.method, headers: init.headers, body: init.body,
    redirect: "error", signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  let body: unknown = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = { raw: text.slice(0, 2000) }; }
  return { status: res.status, body, requestId: res.headers.get("x-request-id") ?? undefined };
};

export interface AdapterResult {
  ok: boolean; output?: Record<string, unknown>;
  errorCode?: string; errorMessage?: string; providerRequestId?: string;
}
export interface GoogleCredentials { refreshToken: string; clientId: string; clientSecret: string }

const TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_DEFAULT_SCOPES = [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.send",
  "https://www.googleapis.com/auth/userinfo.email",
];

function providerError(res: TransportResponse, what: string): AdapterResult {
  const err = ProviderErrorBody.safeParse(res.body).data?.error;
  const message = typeof err === "string" ? err : err?.message ?? `${what} failed with HTTP ${res.status}`;
  return { ok: false, errorCode: `provider_http_${res.status}`, errorMessage: String(message).slice(0, 500), providerRequestId: res.requestId };
}

/** Test-only in-memory Google transport (acceptance E2E). Enabled only
 *  with NODE_ENV=test + GOOGLE_MOCK_TRANSPORT=1; config rejects it in
 *  production. Production always uses real HTTP above. */
export const mockGoogleTransport: Transport = async (url, init) => {
  if (url.includes("oauth2.googleapis.com/token")) {
    if ((init.body ?? "").includes("revoked-token"))
      return { status: 400, body: { error: "invalid_grant", error_description: "Token has been expired or revoked." } };
    return { status: 200, body: { access_token: "test-access", refresh_token: "test-refresh", scope: "" } };
  }
  if (url.includes("/userinfo"))
    return { status: 200, body: { sub: "test-google-sub", email: "owner@brightdental.example" } };
  if (init.method === "GET" && url.includes("/events"))
    return { status: 200, body: { items: [] } };
  if (init.method === "POST" && url.includes("/events"))
    return { status: 201, body: { id: "test-event-1", status: "confirmed",
      htmlLink: "https://calendar.google.com/test-event-1" } };
  if (url.includes("/messages/send"))
    return { status: 200, body: { id: "test-msg-1", threadId: "test-thread-1" } };
  if (url.includes("/messages"))
    return { status: 200, body: { messages: [], resultSizeEstimate: 0 } };
  return { status: 404, body: { error: { message: "mock: unknown url" } } };
};
export class GoogleAdapter {
  constructor(private transport: Transport =
    process.env.NODE_ENV === "test" && process.env.GOOGLE_MOCK_TRANSPORT === "1"
      ? mockGoogleTransport : fetchTransport) {}

  async refreshAccessToken(creds: GoogleCredentials): Promise<{ accessToken: string } | AdapterResult> {
    const res = await this.transport(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token", refresh_token: creds.refreshToken,
        client_id: creds.clientId, client_secret: creds.clientSecret,
      }).toString(),
    });
    const parsed = TokenResponse.safeParse(res.body);
    if (res.status !== 200 || !parsed.success) return providerError(res, "Google token refresh");
    return { accessToken: parsed.data.access_token };
  }

  /** Authorization-code exchange for the OAuth callback. */
  async exchangeCode(code: string, clientId: string, clientSecret: string, redirectUri: string):
    Promise<{ refreshToken: string; accessToken: string; scopes: string[] } | AdapterResult> {
    const res = await this.transport(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code", code,
        client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri,
      }).toString(),
    });
    const parsed = CodeExchangeResponse.safeParse(res.body);
    if (res.status !== 200 || !parsed.success) return providerError(res, "Google code exchange");
    const b = parsed.data;
    if (typeof b.refresh_token !== "string")
      return { ok: false, errorCode: "no_refresh_token",
        errorMessage: "Google did not return a refresh token; revoke prior access and reconnect with consent" };
    return { refreshToken: b.refresh_token, accessToken: b.access_token,
      scopes: b.scope ? b.scope.split(" ") : [] };
  }

  async userInfo(accessToken: string): Promise<{ sub: string; email?: string } | AdapterResult> {
    const res = await this.transport("https://www.googleapis.com/oauth2/v3/userinfo", {
      method: "GET", headers: { authorization: `Bearer ${accessToken}` },
    });
    const parsed = UserInfoResponse.safeParse(res.body);
    if (res.status !== 200 || !parsed.success) return providerError(res, "Google userinfo");
    return { sub: parsed.data.sub, email: parsed.data.email };
  }

  async execute(toolName: string, rawInput: unknown, creds: GoogleCredentials): Promise<AdapterResult> {
    try {
      const refreshed = await this.refreshAccessToken(creds);
      if (!("accessToken" in refreshed)) return refreshed;
      const auth = { authorization: `Bearer ${refreshed.accessToken}` };
      switch (toolName) {
        case "google_calendar.list_events": {
          const input = CalendarListEventsInput.parse(rawInput);
          const qs = new URLSearchParams({ timeMin: input.timeMin, timeMax: input.timeMax,
            maxResults: String(input.maxResults), singleEvents: "true", orderBy: "startTime" });
          const res = await this.transport(
            `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(input.calendarId)}/events?${qs}`,
            { method: "GET", headers: auth });
          if (res.status !== 200) return providerError(res, "Calendar list events");
          const parsed = CalendarListResponse.safeParse(res.body);
          if (!parsed.success) return { ok: false, errorCode: "provider_bad_response", errorMessage: "Calendar list response failed validation" };
          return { ok: true, providerRequestId: res.requestId, output: { events: parsed.data.items.map((e) => ({
            id: e.id, summary: e.summary ?? null, status: e.status ?? null,
            start: e.start ?? null, end: e.end ?? null, htmlLink: e.htmlLink ?? null })) } };
        }
        case "google_calendar.create_event": {
          const input = CalendarCreateEventInput.parse(rawInput);
          const res = await this.transport(
            `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(input.calendarId)}/events`,
            { method: "POST", headers: { ...auth, "content-type": "application/json" },
              body: JSON.stringify({ summary: input.summary, description: input.description,
                location: input.location, start: input.start, end: input.end,
                attendees: input.attendees.map((email) => ({ email })) }) });
          if (res.status !== 200 && res.status !== 201) return providerError(res, "Calendar create event");
          const parsed = CalendarEventResponse.safeParse(res.body);
          if (!parsed.success) return { ok: false, errorCode: "provider_bad_response", errorMessage: "Calendar create response failed validation" };
          return { ok: true, providerRequestId: res.requestId,
            output: { eventId: parsed.data.id, htmlLink: parsed.data.htmlLink ?? null, status: parsed.data.status ?? null } };
        }
        case "gmail.search_messages": {
          const input = GmailSearchMessagesInput.parse(rawInput);
          const qs = new URLSearchParams({ q: input.query, maxResults: String(input.maxResults) });
          const res = await this.transport(
            `https://gmail.googleapis.com/gmail/v1/users/me/messages?${qs}`,
            { method: "GET", headers: auth });
          if (res.status !== 200) return providerError(res, "Gmail search");
          const parsed = GmailSearchResponse.safeParse(res.body);
          if (!parsed.success) return { ok: false, errorCode: "provider_bad_response", errorMessage: "Gmail search response failed validation" };
          return { ok: true, providerRequestId: res.requestId, output: {
            messages: parsed.data.messages.map((m) => ({ id: m.id, threadId: m.threadId })),
            resultSizeEstimate: parsed.data.resultSizeEstimate ?? parsed.data.messages.length } };
        }
        case "gmail.send_message": {
          const input = GmailSendMessageInput.parse(rawInput);
          const headers = [`To: ${input.to.join(", ")}`];
          if (input.cc.length) headers.push(`Cc: ${input.cc.join(", ")}`);
          headers.push(`Subject: ${input.subject}`, "Content-Type: text/plain; charset=utf-8", "", input.body);
          const raw = Buffer.from(headers.join("\r\n"), "utf8").toString("base64url");
          const res = await this.transport(
            "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
            { method: "POST", headers: { ...auth, "content-type": "application/json" },
              body: JSON.stringify({ raw, threadId: input.threadId }) });
          if (res.status !== 200) return providerError(res, "Gmail send");
          const parsed = GmailSendResponse.safeParse(res.body);
          if (!parsed.success) return { ok: false, errorCode: "provider_bad_response", errorMessage: "Gmail send response failed validation" };
          return { ok: true, providerRequestId: res.requestId,
            output: { messageId: parsed.data.id, threadId: parsed.data.threadId ?? null } };
        }
        default:
          return { ok: false, errorCode: "unknown_tool", errorMessage: `No Google adapter for tool ${toolName}` };
      }
    } catch (e: any) {
      return { ok: false, errorCode: "adapter_error", errorMessage: String(e?.message ?? e).slice(0, 500) };
    }
  }
}
