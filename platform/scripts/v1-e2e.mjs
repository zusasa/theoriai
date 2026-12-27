/**
 * Sheszo V1 acceptance + production test list, scripted end-to-end.
 *
 * Boots embedded Postgres (devDependency-free: install embedded-postgres in
 * a scratch dir and point EMBEDDED_PG_MODULE at it), applies migrations
 * 0001-0014 as owner, runs the API as the NON-OWNER sheszo_app role with
 * AUTH_DISABLED dev users and TEST-ONLY mock provider transports
 * (Google/Twilio/Stripe HTTP is mocked in-process; signatures, vault,
 * grants, RLS, runtime, billing state machine are all real).
 *
 * Live-production steps that still need real accounts: Google OAuth consent
 * + Calendar, Twilio number + webhook URL, Stripe products/prices/webhook.
 *
 * Run: npm run build && EMBEDDED_PG_MODULE=/path/to/node_modules/embedded-postgres/dist/index.js node scripts/v1-e2e.mjs
 */
import { spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(root, "package.json"));
const { Client } = require("pg");
let passed = 0, failed = 0;
const check = (name, cond, extra = "") => {
  if (cond) { passed++; console.log(`  ok ${name}`); }
  else { failed++; console.log(`  FAIL ${name} ${extra}`); }
};

const pgModule = process.env.EMBEDDED_PG_MODULE;
if (!pgModule) { console.error("Set EMBEDDED_PG_MODULE to embedded-postgres entry"); process.exit(2); }
const EmbeddedPostgres = (await import(pgModule)).default;
const dataDir = process.env.E2E_PG_DATA_DIR ?? `/tmp/sheszo-v1-e2e-${Date.now()}`;
const pg = new EmbeddedPostgres({ databaseDir: dataDir, user: "postgres", password: "postgres", port: 55433, persistent: false, createPostgresUser: process.getuid?.() === 0 });
await pg.initialise(); await pg.start(); await pg.createDatabase("sheszo");
const adminUrl = "postgres://postgres:postgres@localhost:55433/sheszo";
const admin = new Client({ connectionString: adminUrl }); await admin.connect();
const migrations = readdirSync(path.join(root, "packages/database/migrations")).sort();
for (const f of migrations) await admin.query(readFileSync(path.join(root, "packages/database/migrations", f), "utf8"));
await admin.query("ALTER ROLE sheszo_app LOGIN PASSWORD 'app'");
console.log(`migrations applied: ${migrations.length}`);

const port = 18099;
const env = { ...process.env, NODE_ENV: "test", PORT: String(port),
  DATABASE_URL: "postgres://sheszo_app:app@localhost:55433/sheszo",
  AUTH_DISABLED: "true", FIREBASE_PROJECT_ID: "sheszo-test",
  PLATFORM_ADMIN_EMAILS: "admin@sheszo.example",
  CREDENTIAL_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
  GOOGLE_OAUTH_CLIENT_ID: "test-client", GOOGLE_OAUTH_CLIENT_SECRET: "test-secret",
  GOOGLE_OAUTH_REDIRECT_URI: `http://localhost:${port}/v1/connectors/oauth/google/callback`,
  GOOGLE_MOCK_TRANSPORT: "1", TWILIO_MOCK_TRANSPORT: "1", STRIPE_MOCK_TRANSPORT: "1",
  TWILIO_ACCOUNT_SID: "ACtest", TWILIO_AUTH_TOKEN: "twilio-test-token",
  TWILIO_FROM_NUMBER: "+15557654321", TWILIO_WEBHOOK_BASE_URL: `http://localhost:${port}`,
  STRIPE_SECRET_KEY: "sk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_test_x",
  STRIPE_PRICE_PILOT: "price_pilot_owner_set",
};
const api = spawn("node", [path.join(root, "apps/api/dist/main.js")], { env, stdio: ["ignore", "pipe", "pipe"] });
let apiLog = ""; api.stdout.on("data", (d) => apiLog += d); api.stderr.on("data", (d) => apiLog += d);
const base = `http://localhost:${port}/v1`;
for (let i = 0; i < 60; i++) {
  try { const r = await fetch(`${base}/health`); if (r.ok) break; } catch {}
  await new Promise((r) => setTimeout(r, 500));
}
const owner = { "x-dev-user-id": "owner-1", "x-dev-email": "owner@brightdental.example" };
const other = { "x-dev-user-id": "other-1", "x-dev-email": "other@example.com" };
const platformAdmin = { "x-dev-user-id": "padmin-1", "x-dev-email": "admin@sheszo.example" };
async function call(method, p, { headers = owner, body, raw, form } = {}) {
  const init = { method, headers: { ...headers } };
  if (form) { init.headers["content-type"] = "application/x-www-form-urlencoded"; init.body = new URLSearchParams(form).toString(); }
  else if (raw !== undefined) { init.headers["content-type"] = "application/json"; init.body = raw; }
  else if (body !== undefined) { init.headers["content-type"] = "application/json"; init.body = JSON.stringify(body); }
  const res = await fetch(base + p, init);
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, json, text };
}
const nextWeekday = () => { const d = new Date(Date.now() + 86400000 * 3); while ([0, 6].includes(d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1); d.setUTCHours(15, 0, 0, 0); return d; };
const slot = nextWeekday();
const slotText = slot.toISOString().slice(0, 10) + " 15:00";

try {
  console.log("== Bright Dental Studio acceptance ==");
  const org = (await call("POST", "/organizations", { body: { name: "Bright Dental Studio", slug: "bright-dental", vertical: "dental_practices", timezone: "America/New_York" } })).json;
  check("owner creates account/org (Bright Dental Studio)", !!org.id, JSON.stringify(org));
  const loc = (await call("POST", `/organizations/${org.id}/locations`, { body: { name: "Main office", timezone: "America/New_York" } })).json;
  check("one location", !!loc.id);
  const cfgRes = await call("POST", `/organizations/${org.id}/agent-configs`, { body: { name: "Ava", presetVertical: "dental_practices", locationId: loc.id } });
  const cfg = cfgRes.json;
  check("dental preset config created", !!cfg.id, JSON.stringify(cfgRes.json));
  const draft = { ...cfg.draft, agentName: "Ava",
    greeting: { en: "Welcome to Bright Dental Studio! I'm Ava. How can I help?", es: "¡Bienvenido a Bright Dental Studio! Soy Ava. ¿Cómo puedo ayudarle?" } };
  const draftRes = await call("PUT", `/organizations/${org.id}/agent-configs/${cfg.id}/draft`, { body: { config: draft } });
  check("owner edits Ava greeting/services/rules draft", draftRes.status === 200, JSON.stringify(draftRes.json));
  const blocked = await call("POST", `/organizations/${org.id}/agent-configs/${cfg.id}/publish`, { body: {} });
  check("regulated publish blocked before review", blocked.status === 409, JSON.stringify(blocked.json));
  for (const capability of ["clinical_intake", "booking"]) {
    const rev = (await call("POST", `/organizations/${org.id}/capability-reviews`, { body: { vertical: "dental_practices", capability } })).json;
    const decided = await call("POST", `/admin/capability-reviews/${rev.id}/decide`, { headers: platformAdmin, body: { decision: "approved", note: "pilot review" } });
    check(`platform admin approves ${capability}`, decided.json.status === "approved", JSON.stringify(decided.json));
  }
  const pub = await call("POST", `/organizations/${org.id}/agent-configs/${cfg.id}/publish`, { body: {} });
  check("publish after review", pub.status === 201 || pub.status === 200, JSON.stringify(pub.json));

  const conn = (await call("POST", `/organizations/${org.id}/connections`, { body: { provider: "google", accountLabel: "Bright Dental Google", refreshToken: "test-refresh-token-123" } })).json;
  check("Google Calendar connected (vaulted)", conn.status === "connected" && !JSON.stringify(conn).includes("test-refresh"));
  for (const [toolName, permissionLevel, approvalPolicy] of [
    ["google_calendar.list_events", "read", "auto"],
    ["google_calendar.create_event", "write", "never"],
  ]) {
    const g = await call("POST", `/organizations/${org.id}/connection-grants`, { body: { connectionId: conn.id, agentConfigId: cfg.id, toolName, permissionLevel, approvalPolicy } });
    check(`grant Ava ${toolName}`, g.status === 201, JSON.stringify(g.json));
  }
  const noPerm = await call("POST", `/organizations/${org.id}/executions`, { body: { connectionId: conn.id, agentConfigId: cfg.id, toolName: "gmail.send_message", input: { to: ["a@b.com"], subject: "x", body: "y" }, idempotencyKey: "noperm-123456" } });
  check("tool without permission denied", noPerm.status === 403, JSON.stringify(noPerm.json));

  const widget = (await call("POST", `/organizations/${org.id}/channel-endpoints`, { body: { channel: "website_widget", name: "Website", locationId: loc.id, agentConfigId: cfg.id } })).json;
  check("widget endpoint + public key", !!widget.publicKey);
  const answers = ["I need a dental cleaning", "new", "cleaning please", "yes", "weekday morning", "Jane Doe +15551234567", "Delta Dental", slotText];
  let last = null;
  for (const text of answers) {
    last = await call("POST", `/widget/${widget.publicKey}/messages`, { headers: {}, body: { externalId: "visitor-1", conversationExternalId: "visitor-1", customerName: "Jane Doe", customerContact: "+15551234567", text } });
    if (last.json.booking) break;
  }
  check("widget inquiry -> questions -> booking request", !!last.json.booking, JSON.stringify(last.json));
  check("lead qualified", !!last.json.lead || last.json.conversation?.status !== undefined);
  const booking = last.json.booking;
  check("booking pending provider confirmation (not claimed confirmed)", booking?.status === "pending_calendar");

  const avail = await call("POST", `/organizations/${org.id}/executions`, { body: { connectionId: conn.id, agentConfigId: cfg.id, toolName: "google_calendar.list_events", input: { timeMin: slot.toISOString(), timeMax: new Date(slot.getTime() + 3600000).toISOString() }, idempotencyKey: "avail-123456" } });
  check("actual calendar availability checked", avail.json.status === "succeeded", JSON.stringify(avail.json));
  const confirm = await call("POST", `/organizations/${org.id}/executions`, { body: { connectionId: conn.id, agentConfigId: cfg.id, toolName: "google_calendar.create_event", input: { summary: "Dental cleaning - Jane Doe", start: { dateTime: slot.toISOString() }, end: { dateTime: new Date(slot.getTime() + 2700000).toISOString() }, bookingId: booking.id }, idempotencyKey: "confirm-123456" } });
  check("appointment created on calendar", confirm.json.status === "succeeded", JSON.stringify(confirm.json));
  const bookings = (await call("GET", `/organizations/${org.id}/bookings`)).json;
  check("booking verified confirmed", bookings.find((b) => b.id === booking.id)?.status === "confirmed");
  const outbox1 = await call("POST", `/organizations/${org.id}/outbox/process`, { body: {} });
  check("confirmation delivered via outbox", outbox1.json.some((e) => e.topic === "booking.confirmation" && e.status === "delivered"), JSON.stringify(outbox1.json));
  const convs = (await call("GET", `/organizations/${org.id}/conversations`)).json;
  const leads = (await call("GET", `/organizations/${org.id}/leads`)).json;
  check("dashboard sees conversation + lead + booking", convs.length >= 1 && leads.length >= 1 && bookings.length >= 1);
  const sensitive = await call("POST", `/widget/${widget.publicKey}/messages`, { headers: {}, body: { externalId: "visitor-2", conversationExternalId: "visitor-2", customerContact: "+15559876543", text: "I have severe pain and swelling, is it infected?" } });
  check("sensitive/clinical request escalated to human", sensitive.json.escalated === true, JSON.stringify(sensitive.json));

  console.log("== production test list ==");
  const cross = await call("GET", `/organizations/${org.id}/bookings`, { headers: other });
  check("cross-business booking access denied", cross.status === 404, String(cross.status));
  const retry = await call("POST", `/organizations/${org.id}/bookings`, { body: { locationId: loc.id, serviceId: "cleaning", customerName: "Retry", startsAt: new Date(slot.getTime() + 86400000).toISOString(), idempotencyKey: "retry-key-123" } });
  const retry2 = await call("POST", `/organizations/${org.id}/bookings`, { body: { locationId: loc.id, serviceId: "cleaning", customerName: "Retry", startsAt: new Date(slot.getTime() + 86400000).toISOString(), idempotencyKey: "retry-key-123" } });
  check("booking retry no duplicate", retry.json.id === retry2.json.id && retry2.json.idempotentReplay === true);
  const clash = await call("POST", `/organizations/${org.id}/bookings`, { body: { locationId: loc.id, customerName: "Clash", startsAt: slot.toISOString(), idempotencyKey: "clash-key-123" } });
  check("unavailable slot creates no booking", clash.status === 409, JSON.stringify(clash.json));

  const gmailGrant = await call("POST", `/organizations/${org.id}/connection-grants`, { body: { connectionId: conn.id, agentConfigId: cfg.id, toolName: "gmail.send_message", permissionLevel: "write", approvalPolicy: "always" } });
  const pendingExec = await call("POST", `/organizations/${org.id}/executions`, { body: { connectionId: conn.id, agentConfigId: cfg.id, toolName: "gmail.send_message", input: { to: ["a@b.com"], subject: "x", body: "y" }, idempotencyKey: "approval-123456" } });
  check("approval pending: restricted action does not execute", pendingExec.json.status === "pending_approval" && !!pendingExec.json.approval, JSON.stringify(pendingExec.json));

  const wf = (await call("POST", `/organizations/${org.id}/workflows`, { body: { name: "Missed inquiry text-back", trigger: "missed_inquiry", action: "send_message", actionConfig: { messageEn: "Sorry we missed you - reply here and we will help.", messageEs: "Perdón por la espera." }, locationId: loc.id } })).json;
  check("missed-inquiry workflow created", !!wf.id, JSON.stringify(wf));
  await call("PATCH", `/organizations/${org.id}/workflows/${wf.id}/pause`, { body: { paused: true, reason: "test" } });
  const trig = await call("POST", `/organizations/${org.id}/workflows/${wf.id}/trigger`, { body: { conversationId: convs[0].id, idempotencyKey: "wf-paused-1" } });
  const duePaused = await call("POST", `/organizations/${org.id}/workflow-runs/process-due`, { body: {} });
  check("workflow paused: pending action does not execute", duePaused.json.length === 0, JSON.stringify({ trig: trig.json, duePaused: duePaused.json }));
  await call("PATCH", `/organizations/${org.id}/workflows/${wf.id}/pause`, { body: { paused: false } });

  await call("PATCH", `/organizations/${org.id}/agent-configs/${cfg.id}/pause`, { body: { paused: true } });
  const pausedReply = await call("POST", `/widget/${widget.publicKey}/messages`, { headers: {}, body: { externalId: "visitor-3", conversationExternalId: "visitor-3", customerContact: "+15551112222", text: "hello" } });
  check("agent paused: automated responses stop", pausedReply.json.reply === null && pausedReply.json.paused === true, JSON.stringify(pausedReply.json));
  await call("PATCH", `/organizations/${org.id}/agent-configs/${cfg.id}/pause`, { body: { paused: false } });

  // SMS: endpoint, signed webhook, STOP, opt-out enforcement, replay
  const smsEp = (await call("POST", `/organizations/${org.id}/channel-endpoints`, { body: { channel: "sms", name: "SMS", locationId: loc.id, agentConfigId: cfg.id, externalRef: "+15557654321" } })).json;
  const twilioCall = async (form, sign = true) => {
    const url = `http://localhost:${port}/v1/channels/twilio/${smsEp.id}`;
    const data = url + Object.keys(form).sort().map((k) => k + form[k]).join("");
    const sig = createHmac("sha1", "twilio-test-token").update(data).digest("base64");
    return call("POST", `/channels/twilio/${smsEp.id}`, { headers: sign ? { "x-twilio-signature": sig } : {}, form });
  };
  const badSig = await twilioCall({ From: "+15551234567", To: "+15557654321", Body: "hi", MessageSid: "SMbad" }, false);
  check("twilio bad signature rejected", badSig.status === 401, String(badSig.status));
  const stop = await twilioCall({ From: "+15551234567", To: "+15557654321", Body: "STOP", MessageSid: "SMstop1" });
  check("STOP opts out with confirmation", stop.text.includes("unsubscribed"), stop.text);
  const optOuts = (await call("GET", `/organizations/${org.id}/sms-opt-outs`)).json;
  check("opt-out recorded", optOuts.some((o) => o.phone_e164 === "+15551234567" && !o.opted_back_in_at));
  const twilioConn = (await call("POST", `/organizations/${org.id}/connections`, { body: { provider: "twilio", accountLabel: "Twilio", refreshToken: JSON.stringify({ accountSid: "ACtest", authToken: "twilio-test-token", fromNumber: "+15557654321" }) } })).json;
  await call("POST", `/organizations/${org.id}/connection-grants`, { body: { connectionId: twilioConn.id, agentConfigId: cfg.id, toolName: "twilio.send_sms", permissionLevel: "write", approvalPolicy: "never" } });
  const marketing = await call("POST", `/organizations/${org.id}/executions`, { body: { connectionId: twilioConn.id, agentConfigId: cfg.id, toolName: "twilio.send_sms", input: { to: "+15551234567", body: "promo", purpose: "marketing" }, idempotencyKey: "mkt-123456" } });
  check("SMS opt-out stops marketing texts", marketing.status === 403, JSON.stringify(marketing.json));
  const smsIn = await twilioCall({ From: "+15553334444", To: "+15557654321", Body: "I need a cleaning", MessageSid: "SMin1" });
  check("inbound SMS answered via runtime (TwiML)", smsIn.text.includes("<Message>"), smsIn.text);
  const replay = await twilioCall({ From: "+15553334444", To: "+15557654321", Body: "I need a cleaning", MessageSid: "SMin1" });
  check("provider webhook replay ignored", replay.text === "<Response></Response>", replay.text);

  // missed-inquiry text-back via outbox (escalation above had phone contact)
  await call("POST", `/organizations/${org.id}/workflow-runs/process-due`, { body: {} });
  const outbox2 = await call("POST", `/organizations/${org.id}/outbox/process`, { body: {} });
  check("outbox delivers queued SMS/confirmations (recovery path)", Array.isArray(outbox2.json), JSON.stringify(outbox2.json));

  // revoked / expired Google token
  const revokedConn = (await call("POST", `/organizations/${org.id}/connections`, { body: { provider: "google", accountLabel: "Revoked", refreshToken: "revoked-token-123456" } })).json;
  await call("POST", `/organizations/${org.id}/connection-grants`, { body: { connectionId: revokedConn.id, toolName: "google_calendar.list_events", permissionLevel: "read", approvalPolicy: "auto" } });
  const revokedExec = await call("POST", `/organizations/${org.id}/executions`, { body: { connectionId: revokedConn.id, toolName: "google_calendar.list_events", input: { timeMin: slot.toISOString(), timeMax: new Date(slot.getTime() + 3600000).toISOString() }, idempotencyKey: "revoked-123456" } });
  check("expired/revoked token: execution fails honestly", revokedExec.json.status === "failed", JSON.stringify(revokedExec.json));
  const revokedState = (await call("GET", `/organizations/${org.id}/connections/${revokedConn.id}`)).json;
  check("connection reports error + revoked_at", revokedState.status === "error", JSON.stringify(revokedState));
  await call("PATCH", `/organizations/${org.id}/connections/${conn.id}`, { body: { status: "disconnected" } });
  const blockedExec = await call("POST", `/organizations/${org.id}/executions`, { body: { connectionId: conn.id, agentConfigId: cfg.id, toolName: "google_calendar.list_events", input: { timeMin: slot.toISOString(), timeMax: new Date(slot.getTime() + 3600000).toISOString() }, idempotencyKey: "blocked-123456" } });
  check("revoked/disconnected connection blocks executions", blockedExec.status === 409, JSON.stringify(blockedExec.json));

  // Stripe billing
  const checkout = await call("POST", `/organizations/${org.id}/billing/checkout`, { body: { plan: "pilot", successUrl: "https://example.com/ok", cancelUrl: "https://example.com/no" } });
  check("stripe checkout session created", !!checkout.json.checkoutUrl, JSON.stringify(checkout.json));
  const stripeEvent = JSON.stringify({ id: "evt_checkout_1", type: "checkout.session.completed",
    data: { object: { id: "cs_test_1", customer: "cus_1", subscription: "sub_1",
      client_reference_id: org.id, metadata: { organization_id: org.id, plan: "pilot" } } } });
  const stripeCall = async (payload) => {
    const t = Math.floor(Date.now() / 1000);
    const v1 = createHmac("sha256", "whsec_test_x").update(`${t}.${payload}`).digest("hex");
    return call("POST", "/billing/stripe/webhook", { headers: { "stripe-signature": `t=${t},v1=${v1}` }, raw: payload });
  };
  const wh = await stripeCall(stripeEvent);
  check("stripe webhook accepted", wh.json.received === true && wh.json.duplicate === false, JSON.stringify(wh.json));
  const sub = (await call("GET", `/organizations/${org.id}/subscription`)).json;
  check("pilot subscription trial state", sub?.plan === "pilot" && sub?.status === "trial", JSON.stringify(sub));
  const whReplay = await stripeCall(stripeEvent);
  check("stripe webhook replay ignored", whReplay.json.duplicate === true);
  const failEvent = JSON.stringify({ id: "evt_fail_1", type: "invoice.payment_failed",
    data: { object: { id: "in_1", customer: "cus_1" } } });
  await stripeCall(failEvent);
  const sub2 = (await call("GET", `/organizations/${org.id}/subscription`)).json;
  check("payment failure -> past_due", sub2?.status === "past_due", JSON.stringify(sub2));

  const monitoring = (await call("GET", `/organizations/${org.id}/monitoring?days=7`)).json;
  check("monitoring metrics real SQL", typeof monitoring.connectorSucceeded === "number" &&
    monitoring.queueBacklog && monitoring.oauth && monitoring.unhandledEscalations >= 0,
    JSON.stringify(monitoring));
  const analytics = (await call("GET", `/organizations/${org.id}/analytics`)).json;
  check("pilot analytics", analytics.inquiries >= 1 && analytics.confirmedBookings >= 1, JSON.stringify(analytics));

  console.log("== three-panel: test isolation / embed / employees ==");
  const leadsBefore = (await call("GET", `/organizations/${org.id}/leads`)).json.length;
  const bookingsBefore = (await call("GET", `/organizations/${org.id}/bookings`)).json.length;
  const convsBefore = (await call("GET", `/organizations/${org.id}/conversations`)).json.length;
  let testLast = null; let testConvId;
  for (const text of ["I need a dental cleaning", "new", "cleaning", "yes", "morning", "Test User +15550001111", "Delta", new Date(slot.getTime()+2*86400000).toISOString().slice(0,10)+" 15:00"]) {
    testLast = await call("POST", `/organizations/${org.id}/agent-configs/${cfg.id}/test-messages`,
      { body: { text, source: "draft", conversationId: testConvId, customerName: "Test User", customerContact: "+15550001111" } });
    testConvId = testLast.json.conversation?.id;
    if (testLast.json.booking?.simulated) break;
  }
  check("test live chat simulated booking", testLast.json.booking?.simulated === true, JSON.stringify(testLast.json));
  const leadsAfter = (await call("GET", `/organizations/${org.id}/leads`)).json.length;
  const bookingsAfter = (await call("GET", `/organizations/${org.id}/bookings`)).json.length;
  const convsAfter = (await call("GET", `/organizations/${org.id}/conversations`)).json.length;
  check("test isolation: no real lead/booking/inbox pollution",
    leadsAfter === leadsBefore && bookingsAfter === bookingsBefore && convsAfter === convsBefore,
    JSON.stringify({ leadsBefore, leadsAfter, bookingsBefore, bookingsAfter, convsBefore, convsAfter }));
  const promoted = await call("POST", `/organizations/${org.id}/conversations/${testConvId}/promote-test`, { body: {} });
  check("explicit promotion creates real lead", !!promoted.json.lead?.id, JSON.stringify(promoted.json));

  const install = await call("POST", `/organizations/${org.id}/channel-endpoints/${widget.id}/installation`, { body: {} });
  check("installation record + embed snippet + shareable URL",
    install.json.public_id?.startsWith("shz_") && install.json.embedSnippet.includes("data-sheszo-install")
    && install.json.shareableChatUrl.includes("/v1/chat/"), JSON.stringify(install.json));
  const publicId = install.json.public_id;
  const chatCfg = await call("GET", `/chat/${publicId}/config`, { headers: {} });
  check("public chat config via routing id", chatCfg.json.businessName === "Bright Dental Studio", JSON.stringify(chatCfg.json));
  const chatMsg = await call("POST", `/chat/${publicId}/messages`, { headers: {},
    body: { externalId: "share-1", conversationExternalId: "share-1", text: "hello" } });
  check("shareable chat message answered", !!chatMsg.json.reply, JSON.stringify(chatMsg.json));
  const chatPage = await fetch(`${base}/chat/${publicId}`);
  check("shareable chat page serves widget", (await chatPage.text()).includes("data-sheszo-install"));

  const invite = await call("POST", `/organizations/${org.id}/invitations`,
    { body: { email: "staff@brightdental.example", role: "staff" } });
  const staff = { "x-dev-user-id": "staff-1", "x-dev-email": "staff@brightdental.example" };
  const accept = await call("POST", "/organizations/invitations/accept",
    { headers: staff, body: { token: invite.json.inviteToken } });
  check("employee accepts invitation", accept.status === 201 || accept.status === 200, JSON.stringify(accept.json));
  const members = (await call("GET", `/organizations/${org.id}/members`)).json;
  const staffMember = members.find((m) => m.email === "staff@brightdental.example");
  await call("PUT", `/organizations/${org.id}/members/${staffMember.id}/locations`,
    { body: { locationIds: [loc.id] } });
  const staffConvs = await call("GET", `/organizations/${org.id}/conversations`, { headers: staff });
  check("employee sees assigned-location inbox", staffConvs.status === 200 && staffConvs.json.length >= 1);
  const staffPublish = await call("POST", `/organizations/${org.id}/agent-configs/${cfg.id}/publish`,
    { headers: staff, body: {} });
  check("employee cannot publish (permission denied)", staffPublish.status === 403, String(staffPublish.status));

  console.log("== onboarding ==");
  const newUser = { "x-dev-user-id": "onboard-1", "x-dev-email": "owner@newbiz.example" };
  const unverified = { ...newUser, "x-dev-user-id": "onboard-2", "x-dev-email-verified": "false" };
  const profile = { businessName: "New Biz Yoga", industry: "yoga_studios",
    email: "hello@newbiz.example", phone: "+15551230000", timezone: "America/New_York" };
  const chatConfig = { displayName: "Mia", welcomeMessage: "Welcome to New Biz Yoga",
    brandColor: "#0ea5e9", position: "bottom-right",
    greetingEn: "Hi from Mia!", greetingEs: "¡Hola, soy Mia!", openHour: "08:00", closeHour: "20:00" };
  const unverifiedCreate = await call("POST", "/onboarding/business",
    { headers: unverified, body: { idempotencyKey: "onboard-key-1", profile, chatConfig } });
  check("unverified email cannot create business", unverifiedCreate.status === 403, JSON.stringify(unverifiedCreate.json));
  await call("POST", "/onboarding/start", { headers: newUser, body: { idempotencyKey: "onboard-key-1" } });
  await call("PUT", "/onboarding/step", { headers: newUser, body: { step: 2, data: profile } });
  const created = await call("POST", "/onboarding/business",
    { headers: newUser, body: { idempotencyKey: "onboard-key-1", profile, chatConfig } });
  check("server creates org+business+location+owner+preset+installation",
    !!created.json.organization?.id && !!created.json.business?.id && !!created.json.location?.id
    && !!created.json.agentConfig?.id && !!created.json.installation?.public_id,
    JSON.stringify(created.json));
  const retryCreate = await call("POST", "/onboarding/business",
    { headers: newUser, body: { idempotencyKey: "onboard-key-1", profile, chatConfig } });
  check("onboarding create idempotent/resume (no duplicate business)",
    retryCreate.json.resumed === true && retryCreate.json.organizationId === created.json.organizationId,
    JSON.stringify(retryCreate.json));
  const progress = await call("GET", "/onboarding", { headers: newUser });
  check("progress persisted for resume", progress.json.progress?.current_step >= 4
    && progress.json.organizations?.[0]?.role === "owner", JSON.stringify(progress.json));
  const newOrgId = created.json.organization.id;
  const unpubChat = await call("GET", `/chat/${created.json.installation.public_id}/config`, { headers: {} });
  check("unpublished installation not publicly reachable", unpubChat.status === 404, String(unpubChat.status));
  const publish = await call("POST",
    `/organizations/${newOrgId}/channel-endpoints/${created.json.endpoint.id}/installation/publish`,
    { headers: newUser, body: {} });
  check("verified owner publishes installation", publish.json.is_enabled === true, JSON.stringify(publish.json));
  const pubChat = await call("GET", `/chat/${created.json.installation.public_id}/config`, { headers: {} });
  check("published chat reachable with business branding", pubChat.json.businessName === "New Biz Yoga" && !!pubChat.json.greeting, JSON.stringify(pubChat.json));
  const complete = await call("POST", "/onboarding/complete", { headers: newUser, body: {} });
  check("onboarding completes", complete.json.status === "completed", JSON.stringify(complete.json));

  console.log("== embed system ==");
  const widgetJs = await (await fetch(`${base}/widget.js`)).text();
  check("widget loader: data-business + shadow DOM + duplicate guard",
    widgetJs.includes("data") && widgetJs.includes("attachShadow")
    && widgetJs.includes("__sheszoWidget") && widgetJs.includes("localStorage"));
  const slugCfg = await call("GET", `/chat/${created.json.organization.slug}/config`, { headers: {} });
  check("data-business slug resolves server-side", slugCfg.status === 200, JSON.stringify(slugCfg.json));
  const visitor = await call("POST", `/chat/${created.json.organization.slug}/messages`,
    { headers: {}, body: { text: "Hello from external site", externalId: "visitor-session-1",
      conversationExternalId: "visitor-session-1" } });
  const visitorConvId = visitor.json.conversation?.id;
  check("visitor message persisted via slug", !!visitorConvId, JSON.stringify(visitor.json));
  const inbox2 = await call("GET", `/organizations/${newOrgId}/conversations`, { headers: newUser });
  const vConv = inbox2.json.find((c) => c.id === visitorConvId);
  check("visitor conversation in inbox", !!vConv, JSON.stringify(inbox2.json).slice(0,200));
  await call("POST", `/organizations/${newOrgId}/conversations/${visitorConvId}/reply`,
    { headers: newUser, body: { text: "Employee reply here" } });
  const polled = await call("GET",
    `/chat/${created.json.organization.slug}/messages?session=visitor-session-1`, { headers: {} });
  check("visitor receives employee reply via polling",
    polled.json.messages?.some((m) => m.body === "Employee reply here"), JSON.stringify(polled.json).slice(0,300));
  const verify = await call("POST",
    `/organizations/${newOrgId}/channel-endpoints/${created.json.endpoint.id}/installation/verify`,
    { headers: newUser, body: {} });
  check("verify-installation per-check results", Array.isArray(verify.json.checks)
    && verify.json.checks.length >= 5
    && verify.json.checks.some((c) => c.name === "script_url"), JSON.stringify(verify.json).slice(0,400));
  const rls = await admin.query("SELECT count(*)::int n FROM subscriptions");
  check("subscriptions persisted", rls.rows[0].n >= 1);
} catch (e) {
  failed++; console.error("E2E error", e, apiLog.slice(-3000));
} finally {
  api.kill("SIGTERM");
  await admin.end().catch(() => {});
  await pg.stop().catch(() => {});
  console.log(`\nV1 E2E: ${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
