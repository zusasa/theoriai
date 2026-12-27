import { createHmac, timingSafeEqual } from "node:crypto";
import { TwilioSendSmsInput } from "@sheszo/contracts";
import { z } from "zod";
import { assertAllowedProviderUrl } from "./ssrf";
import type { AdapterResult, Transport } from "./google-adapter";

export const TWILIO_ALLOWED_HOSTS = new Set(["api.twilio.com"]);
const TwilioMessageResponse = z.object({
  sid: z.string().min(1), status: z.string().optional(),
  error_code: z.number().nullable().optional(), error_message: z.string().nullable().optional(),
}).passthrough();

export interface TwilioCredentials { accountSid: string; authToken: string; fromNumber: string }

const fetchTransport: Transport = async (url, init) => {
  assertAllowedProviderUrl(url, TWILIO_ALLOWED_HOSTS);
  const res = await fetch(url, { method: init.method, headers: init.headers, body: init.body,
    redirect: "error", signal: AbortSignal.timeout(15000) });
  const text = await res.text();
  let body: unknown = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = { raw: text.slice(0, 2000) }; }
  return { status: res.status, body, requestId: res.headers.get("x-request-id") ?? undefined };
};

/** Twilio request signature: HMAC-SHA1(authToken, url + sorted k/v pairs), base64. */
export function twilioSignature(authToken: string, url: string, params: Record<string, string>): string {
  const data = url + Object.keys(params).sort().map((k) => k + params[k]).join("");
  return createHmac("sha1", authToken).update(data, "utf8").digest("base64");
}
export function verifyTwilioSignature(
  authToken: string, url: string, params: Record<string, string>, signature: string | undefined,
): boolean {
  if (!signature) return false;
  const expected = Buffer.from(twilioSignature(authToken, url, params));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** STOP-family keywords (Twilio advanced opt-out defaults). */
export const SMS_STOP_KEYWORDS = new Set(["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT"]);
export const SMS_START_KEYWORDS = new Set(["START", "UNSTOP", "YES"]);
export function smsKeyword(text: string): "stop" | "start" | null {
  const word = text.trim().toUpperCase().replace(/[^A-Z]/g, "");
  if (SMS_STOP_KEYWORDS.has(word)) return "stop";
  if (SMS_START_KEYWORDS.has(word)) return "start";
  return null;
}

/**
 * Twilio SMS adapter. Real HTTP; credentials come from the vaulted
 * connection (JSON {accountSid,authToken,fromNumber}) or platform env for
 * the pilot number — never from the agent/frontend. Unconfigured or
 * provider failure returns a structured honest failure, never fake sends.
 */
/** Test-only mock (NODE_ENV=test + TWILIO_MOCK_TRANSPORT=1; rejected in prod). */
export const mockTwilioTransport: Transport = async () =>
  ({ status: 201, body: { sid: "SMtest123", status: "queued" } });
export class TwilioAdapter {
  constructor(private transport: Transport =
    process.env.NODE_ENV === "test" && process.env.TWILIO_MOCK_TRANSPORT === "1"
      ? mockTwilioTransport : fetchTransport) {}
  async sendSms(rawInput: unknown, creds: TwilioCredentials): Promise<AdapterResult> {
    try {
      const input = TwilioSendSmsInput.parse(rawInput);
      const url = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(creds.accountSid)}/Messages.json`;
      const res = await this.transport(url, {
        method: "POST",
        headers: {
          authorization: `Basic ${Buffer.from(`${creds.accountSid}:${creds.authToken}`).toString("base64")}`,
          "content-type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({ To: input.to, From: creds.fromNumber, Body: input.body }).toString(),
      });
      const parsed = TwilioMessageResponse.safeParse(res.body);
      if ((res.status !== 200 && res.status !== 201) || !parsed.success)
        return { ok: false, errorCode: `provider_http_${res.status}`,
          errorMessage: (parsed.success && parsed.data.error_message) || `Twilio send failed with HTTP ${res.status}`,
          providerRequestId: res.requestId };
      return { ok: true, providerRequestId: res.requestId,
        output: { messageSid: parsed.data.sid, status: parsed.data.status ?? "queued" } };
    } catch (e: any) {
      return { ok: false, errorCode: "adapter_error", errorMessage: String(e?.message ?? e).slice(0, 500) };
    }
  }
}
