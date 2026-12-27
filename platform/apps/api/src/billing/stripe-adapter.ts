import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { assertAllowedProviderUrl } from "../connectors/ssrf";
import type { Transport } from "../connectors/google-adapter";

export const STRIPE_ALLOWED_HOSTS = new Set(["api.stripe.com"]);
const CheckoutSessionResponse = z.object({
  id: z.string().min(1), url: z.string().url().nullable().optional(),
  customer: z.string().nullable().optional(), subscription: z.string().nullable().optional(),
}).passthrough();
const StripeErrorBody = z.object({ error: z.object({
  message: z.string().optional(), code: z.string().optional(),
}).passthrough().optional() }).passthrough();

const fetchTransport: Transport = async (url, init) => {
  assertAllowedProviderUrl(url, STRIPE_ALLOWED_HOSTS);
  const res = await fetch(url, { method: init.method, headers: init.headers, body: init.body,
    redirect: "error", signal: AbortSignal.timeout(15000) });
  const text = await res.text();
  let body: unknown = null;
  try { body = text ? JSON.parse(text) : null; } catch { body = { raw: text.slice(0, 2000) }; }
  return { status: res.status, body, requestId: res.headers.get("request-id") ?? undefined };
};

export interface StripeResult {
  ok: boolean; sessionId?: string; url?: string | null;
  errorCode?: string; errorMessage?: string;
}

/**
 * Stripe adapter: Checkout Session creation for pilot/growth/multi-location
 * subscriptions. Prices are owner-set Stripe Price ids from env — no
 * amounts exist in code. Transport injectable for unit tests.
 */
/** Test-only mock (NODE_ENV=test + STRIPE_MOCK_TRANSPORT=1; rejected in prod). */
export const mockStripeTransport: Transport = async () =>
  ({ status: 200, body: { id: "cs_test_1", url: "https://checkout.stripe.com/test" } });
export class StripeAdapter {
  constructor(private transport: Transport =
    process.env.NODE_ENV === "test" && process.env.STRIPE_MOCK_TRANSPORT === "1"
      ? mockStripeTransport : fetchTransport) {}
  async createCheckoutSession(args: {
    secretKey: string; priceId: string; organizationId: string; plan: string;
    successUrl: string; cancelUrl: string; customerEmail?: string;
    trialDays?: number;
  }): Promise<StripeResult> {
    try {
      const form = new URLSearchParams({
        mode: "subscription",
        "line_items[0][price]": args.priceId,
        "line_items[0][quantity]": "1",
        success_url: args.successUrl, cancel_url: args.cancelUrl,
        client_reference_id: args.organizationId,
        "metadata[organization_id]": args.organizationId,
        "metadata[plan]": args.plan,
        "subscription_data[metadata][organization_id]": args.organizationId,
        "subscription_data[metadata][plan]": args.plan,
      });
      if (args.customerEmail) form.set("customer_email", args.customerEmail);
      if (args.trialDays && args.plan === "pilot")
        form.set("subscription_data[trial_period_days]", String(args.trialDays));
      const res = await this.transport("https://api.stripe.com/v1/checkout/sessions", {
        method: "POST",
        headers: { authorization: `Bearer ${args.secretKey}`,
          "content-type": "application/x-www-form-urlencoded",
          "idempotency-key": `checkout-${args.organizationId}-${args.plan}` },
        body: form.toString(),
      });
      const parsed = CheckoutSessionResponse.safeParse(res.body);
      if (res.status !== 200 || !parsed.success) {
        const err = StripeErrorBody.safeParse(res.body).data?.error;
        return { ok: false, errorCode: err?.code ?? `provider_http_${res.status}`,
          errorMessage: (err?.message ?? `Stripe checkout failed with HTTP ${res.status}`).slice(0, 500) };
      }
      return { ok: true, sessionId: parsed.data.id, url: parsed.data.url ?? null };
    } catch (e: any) {
      return { ok: false, errorCode: "adapter_error", errorMessage: String(e?.message ?? e).slice(0, 500) };
    }
  }
}

/** Stripe webhook signature: v1 = HMAC-SHA256(secret, `${t}.${payload}`). */
export function verifyStripeSignature(
  secret: string, rawPayload: string, header: string | undefined,
  toleranceSeconds = 300, nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => {
    const i = p.indexOf("="); return [p.slice(0, i).trim(), p.slice(i + 1).trim()];
  }));
  const t = Number(parts.t);
  if (!Number.isInteger(t) || Math.abs(nowSeconds - t) > toleranceSeconds) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${rawPayload}`, "utf8").digest("hex");
  const given = parts.v1 ?? "";
  const a = Buffer.from(expected), b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface StripeEvent {
  id: string; type: string;
  data: { object: Record<string, any> };
}
export const StripeEventSchema = z.object({
  id: z.string().min(1), type: z.string().min(1),
  data: z.object({ object: z.record(z.string(), z.unknown()) }).passthrough(),
}).passthrough();

/** Map a Stripe subscription status onto Sheszo's billing states. */
export function mapStripeStatus(status: string | undefined): "trial" | "active" | "past_due" | "canceled" | null {
  switch (status) {
    case "trialing": return "trial";
    case "active": return "active";
    case "past_due": case "unpaid": case "incomplete": return "past_due";
    case "canceled": case "incomplete_expired": return "canceled";
    default: return null;
  }
}
