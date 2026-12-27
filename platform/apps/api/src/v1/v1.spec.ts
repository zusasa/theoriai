import { createHmac } from "node:crypto";
import {
  TwilioAdapter, smsKeyword, twilioSignature, verifyTwilioSignature,
} from "../connectors/twilio-adapter";
import {
  StripeAdapter, mapStripeStatus, verifyStripeSignature,
} from "../billing/stripe-adapter";

describe("Twilio SMS", () => {
  it("verifies request signatures and rejects tampering", () => {
    const params = { From: "+15551234567", To: "+15557654321", Body: "hello", MessageSid: "SM1" };
    const url = "https://api.example.com/v1/channels/twilio/abc";
    const sig = twilioSignature("auth-token", url, params);
    expect(verifyTwilioSignature("auth-token", url, params, sig)).toBe(true);
    expect(verifyTwilioSignature("auth-token", url, { ...params, Body: "changed" }, sig)).toBe(false);
    expect(verifyTwilioSignature("auth-token", url, params, undefined)).toBe(false);
  });
  it("detects STOP/START keywords only as whole messages", () => {
    expect(smsKeyword("STOP")).toBe("stop");
    expect(smsKeyword(" stop ")).toBe("stop");
    expect(smsKeyword("UNSUBSCRIBE")).toBe("stop");
    expect(smsKeyword("START")).toBe("start");
    expect(smsKeyword("please stop by tomorrow")).toBeNull();
  });
  it("sends via real HTTP shape (mocked transport) and fails honestly", async () => {
    const calls: any[] = [];
    const ok = new TwilioAdapter(async (url, init) => {
      calls.push({ url, init });
      return { status: 201, body: { sid: "SM123", status: "queued" } };
    });
    const sent = await ok.sendSms({ to: "+15551234567", body: "hi", purpose: "follow_up" },
      { accountSid: "AC1", authToken: "tok", fromNumber: "+15557654321" });
    expect(sent.ok).toBe(true);
    expect((sent.output as any).messageSid).toBe("SM123");
    expect(calls[0].url).toContain("/Accounts/AC1/Messages.json");
    expect(calls[0].init.body).toContain("To=%2B15551234567");
    const bad = new TwilioAdapter(async () => ({ status: 401, body: { message: "Authenticate" } }));
    const failed = await bad.sendSms({ to: "+15551234567", body: "hi" },
      { accountSid: "AC1", authToken: "bad", fromNumber: "+15557654321" });
    expect(failed.ok).toBe(false);
    expect(failed.errorCode).toBe("provider_http_401");
  });
});

describe("Stripe billing", () => {
  it("verifies webhook signatures with timestamp tolerance", () => {
    const payload = JSON.stringify({ id: "evt_1", type: "checkout.session.completed" });
    const t = 1_800_000_000;
    const v1 = createHmac("sha256", "whsec_test").update(`${t}.${payload}`).digest("hex");
    expect(verifyStripeSignature("whsec_test", payload, `t=${t},v1=${v1}`, 300, t)).toBe(true);
    expect(verifyStripeSignature("whsec_test", payload + "x", `t=${t},v1=${v1}`, 300, t)).toBe(false);
    expect(verifyStripeSignature("whsec_test", payload, `t=${t},v1=${v1}`, 300, t + 1000)).toBe(false);
  });
  it("maps subscription statuses", () => {
    expect(mapStripeStatus("trialing")).toBe("trial");
    expect(mapStripeStatus("active")).toBe("active");
    expect(mapStripeStatus("past_due")).toBe("past_due");
    expect(mapStripeStatus("canceled")).toBe("canceled");
    expect(mapStripeStatus("paused")).toBeNull();
  });
  it("creates checkout sessions with owner price id (mocked transport)", async () => {
    let body = "";
    const stripe = new StripeAdapter(async (_url, init) => {
      body = init.body ?? "";
      return { status: 200, body: { id: "cs_1", url: "https://checkout.stripe.com/x" } };
    });
    const r = await stripe.createCheckoutSession({
      secretKey: "sk_test", priceId: "price_owner_set", organizationId: "org-1", plan: "pilot",
      successUrl: "https://example.com/ok", cancelUrl: "https://example.com/no", trialDays: 30,
    });
    expect(r.ok).toBe(true);
    expect(body).toContain("price_owner_set");
    expect(body).toContain("trial_period_days");
    expect(body).not.toMatch(/amount|unit_amount/); // no invented prices
  });
});
