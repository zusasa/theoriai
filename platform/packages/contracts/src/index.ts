import { z } from "zod";
export const Role = z.enum(["owner","admin","staff","read_only"]);
export type Role = z.infer<typeof Role>;
export const ROLE_RANK: Record<Role, number> = { read_only: 0, staff: 1, admin: 2, owner: 3 };
export const hasRole = (actual: Role, required: Role) => ROLE_RANK[actual] >= ROLE_RANK[required];
export const PilotVertical = z.enum(["home_services","lawyers","yoga_studios","dental_practices","other"]);
export type PilotVertical = z.infer<typeof PilotVertical>;
export const Timezone = z.string().min(1).refine((v)=>{try{Intl.DateTimeFormat(undefined,{timeZone:v});return true}catch{return false}},"Invalid IANA timezone");
export const CreateOrganization = z.object({ name: z.string().trim().min(2).max(120), slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).min(2).max(63), vertical: PilotVertical.default("other"), timezone: Timezone.default("America/New_York") }).strict();
export type CreateOrganization = z.infer<typeof CreateOrganization>;
export const CreateLocation = z.object({ name: z.string().trim().min(1).max(120), timezone: Timezone.default("America/New_York"), address: z.string().trim().max(300).optional() }).strict();
export type CreateLocation = z.infer<typeof CreateLocation>;
export const InviteMember = z.object({ email: z.string().trim().toLowerCase().email(), role: Role.exclude(["owner"]).default("staff") }).strict();
export const AcceptInvitation = z.object({ token: z.string().regex(/^[a-f0-9]{64}$/) }).strict();
export type AcceptInvitation = z.infer<typeof AcceptInvitation>;
export type InviteMember = z.infer<typeof InviteMember>;
export const UpdateMemberRole = z.object({ role: Role }).strict();
export interface AuthUser { uid: string; email?: string; emailVerified?: boolean; name?: string }
export interface Organization { id: string; name: string; slug: string; vertical: PilotVertical; timezone: string; role: Role; createdAt: string }

// ---- Phase 2: Business Configuration Engine ----
export const Language = z.enum(["en", "es"]);
export type Language = z.infer<typeof Language>;
const Localized = z.object({ en: z.string().trim().min(1).max(1000), es: z.string().trim().min(1).max(1000) }).strict();
const SlugId = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(63);
export const Money = z.object({ amountCents: z.number().int().min(0).max(100000000), currency: z.string().regex(/^[A-Z]{3}$/).default("USD") }).strict();
export type Money = z.infer<typeof Money>;
export const ServicePrice = Money.extend({ kind: z.enum(["fixed","from","range"]).default("fixed"), maxAmountCents: z.number().int().min(0).max(100000000).optional() }).strict()
  .refine(v=>v.kind!=="range"||(v.maxAmountCents!==undefined&&v.maxAmountCents>=v.amountCents),"range price needs maxAmountCents >= amountCents");
export const DepositPolicy = z.object({
  required: z.boolean().default(false),
  amountCents: z.number().int().min(1).max(100000000).optional(),
  percent: z.number().min(1).max(100).optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).default("USD"),
  policyNote: Localized.optional(),
}).strict().refine(v=>!(v.amountCents&&v.percent),"deposit: amountCents or percent, not both")
  .refine(v=>!v.required||v.amountCents||v.percent||v.policyNote,"required deposit needs amount, percent, or policy note");
export const ResourceSelection = z.object({
  mode: z.enum(["none","optional","required"]).default("none"),
  label: Localized.optional(), // e.g. {en:"Stylist",es:"Estilista"} / {en:"Provider",es:"Proveedor"}
}).strict().refine(v=>v.mode==="none"||v.label,"resource selection needs a label");
export const QualificationQuestion = z.object({
  id: SlugId, prompt: Localized,
  type: z.enum(["text", "choice", "yes_no", "number", "date"]).default("text"),
  required: z.boolean().default(true),
  options: z.array(z.object({ value: SlugId, label: Localized }).strict()).max(20).optional(),
}).strict().refine((q) => q.type !== "choice" || (q.options && q.options.length >= 2), "choice questions need at least 2 options");
export const AgentService = z.object({
  id: SlugId, name: Localized, description: Localized.optional(),
  priceNote: Localized.optional(), price: ServicePrice.optional(),
  durationMinutes: z.number().int().min(5).max(1440).optional(),
  deposit: DepositPolicy.optional(),
  resourceSelection: ResourceSelection.optional(),
  bookingQuestions: z.array(QualificationQuestion).max(20).default([]),
}).strict().superRefine((v,ctx)=>{const seen=new Set<string>();for(const q of v.bookingQuestions){if(seen.has(q.id))ctx.addIssue({code:"custom",path:["bookingQuestions"],message:`duplicate booking question id ${q.id}`});seen.add(q.id);}});
export type AgentService = z.infer<typeof AgentService>;
export const AgentOffer = z.object({
  id: SlugId, title: Localized, description: Localized, terms: Localized.optional(),
}).strict();
export const EscalationTrigger = z.enum(["emergency", "explicit_human_request", "angry_customer", "low_confidence", "sensitive_or_financial", "clinical_or_legal_advice", "complaint"]);
const AgentConfigDocumentBase = z.object({
  businessName: z.string().trim().min(1).max(120),
  agentName: z.string().trim().min(1).max(60),
  tone: z.enum(["professional", "friendly", "warm", "concise"]).default("professional"),
  languages: z.array(Language).min(1).max(2).default(["en", "es"]),
  greeting: Localized, fallback: Localized, closing: Localized,
  businessHours: z.array(z.object({ day: z.enum(["mon","tue","wed","thu","fri","sat","sun"]), open: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), close: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), closed: z.boolean().default(false) }).strict()).max(7).default([]),
  services: z.array(AgentService).min(1).max(50),
  offers: z.array(AgentOffer).max(20).default([]),
  qualificationQuestions: z.array(QualificationQuestion).max(30).default([]),
  rules: z.object({
    booking: z.object({
      enabled: z.boolean().default(true),
      requireConfirmation: z.boolean().default(true),
      leadTimeHours: z.number().int().min(0).max(720).default(2),
      collectDeposit: z.boolean().default(false),
    }).strict(),
    followUp: z.object({
      enabled: z.boolean().default(true),
      maxAttempts: z.number().int().min(0).max(10).default(3),
      quietHoursStart: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default("21:00"),
      quietHoursEnd: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default("08:00"),
    }).strict(),
  }).strict(),
  guardrails: z.object({
    neverSay: z.array(z.string().trim().min(1).max(300)).max(50).default([]),
    alwaysEscalateTopics: z.array(z.string().trim().min(1).max(200)).max(50).default([]),
    disclosure: Localized,
  }).strict(),
  escalation: z.object({
    triggers: z.array(EscalationTrigger).min(1),
    handoffMessage: Localized,
    notifyRoles: z.array(Role).min(1).default(["owner", "admin"]),
  }).strict(),
}).strict();
export const AgentConfigDocument = AgentConfigDocumentBase.superRefine((doc, ctx) => {
  const dup = (items: { id: string }[], path: string) => {
    const seen = new Set<string>();
    for (const i of items) { if (seen.has(i.id)) ctx.addIssue({ code: "custom", path: [path], message: `duplicate id ${i.id}` }); seen.add(i.id); }
  };
  dup(doc.services, "services"); dup(doc.offers, "offers"); dup(doc.qualificationQuestions, "qualificationQuestions");
  if (new Set(doc.languages).size !== doc.languages.length) ctx.addIssue({ code: "custom", path: ["languages"], message: "duplicate language" });
});
export type AgentConfigDocument = z.infer<typeof AgentConfigDocument>;
export const AgentConfigOverrides = AgentConfigDocumentBase.partial().strict().refine((v) => Object.keys(v).length > 0, "overrides must change at least one field");
export type AgentConfigOverrides = z.infer<typeof AgentConfigOverrides>;
export const CreateAgentConfig = z.object({
  name: z.string().trim().min(1).max(120),
  locationId: z.string().uuid().optional(),
  presetVertical: PilotVertical.exclude(["other"]).optional(),
  config: AgentConfigDocument.optional(),
  baseConfigId: z.string().uuid().optional(),
  overrides: AgentConfigOverrides.optional(),
}).strict().superRefine((v, ctx) => {
  if (v.presetVertical && v.config) ctx.addIssue({ code: "custom", message: "provide presetVertical or config, not both" });
  if (v.baseConfigId && (v.presetVertical || v.config)) ctx.addIssue({ code: "custom", message: "override configs use baseConfigId + overrides only" });
  if (v.baseConfigId && !v.locationId) ctx.addIssue({ code: "custom", message: "override configs require locationId" });
  if (v.overrides && !v.baseConfigId) ctx.addIssue({ code: "custom", message: "overrides require baseConfigId" });
});
export type CreateAgentConfig = z.infer<typeof CreateAgentConfig>;
export const UpdateAgentConfig = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  locationId: z.string().uuid().nullable().optional(),
}).strict().refine((v) => Object.keys(v).length > 0, "nothing to update");
export const UpdateAgentConfigDraft = z.object({ config: z.union([AgentConfigDocument, AgentConfigOverrides]), expectedRevision: z.number().int().min(1).optional() }).strict();
export const SetLocationAssignments = z.object({ locationIds: z.array(z.string().uuid()).max(200) }).strict();
export const RollbackAgentConfig = z.object({ versionId: z.string().uuid() }).strict();
export const PreviewAgentConfig = z.object({
  language: Language.default("en"),
  source: z.enum(["draft", "published"]).default("draft"),
  answers: z.record(z.string(), z.union([z.string().max(1000), z.number(), z.boolean()])).default({}),
}).strict();
export type PreviewAgentConfig = z.infer<typeof PreviewAgentConfig>;
export const AgentConfigVersionStatus = z.enum(["draft", "published", "archived"]);
export type AgentConfigVersionStatus = z.infer<typeof AgentConfigVersionStatus>;

// ---- Phase 3: Connector Engine + Permission & Execution Engine ----
// KEY RULE: the agent never connects directly to Gmail/Calendar/CRM/Stripe.
// It requests an action; the backend checks grant + permission level +
// approval policy, retrieves the vaulted credential, executes the typed
// adapter, and records execution + approval + usage + audit.
export const PermissionLevel = z.enum(["read", "write", "destructive", "financial"]);
export type PermissionLevel = z.infer<typeof PermissionLevel>;
export const PERMISSION_RANK: Record<PermissionLevel, number> = { read: 0, write: 1, destructive: 2, financial: 3 };
export const ApprovalPolicy = z.enum(["auto", "always", "never"]);
export type ApprovalPolicy = z.infer<typeof ApprovalPolicy>;
export const ConnectionProvider = z.enum(["google","twilio"]);
export type ConnectionProvider = z.infer<typeof ConnectionProvider>;
export const ConnectionStatus = z.enum(["pending", "connected", "disconnected", "error"]);
export type ConnectionStatus = z.infer<typeof ConnectionStatus>;
export const ExecutionStatus = z.enum(["pending_approval", "approved", "executing", "succeeded", "failed", "rejected"]);
export type ExecutionStatus = z.infer<typeof ExecutionStatus>;
export const ToolName = z.string().regex(/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/).max(80);

const GoogleScope = z.string().regex(/^https:\/\/www\.googleapis\.com\/auth\/[a-z0-9._-]+$/);
export const CreateConnection = z.object({
  provider: ConnectionProvider.default("google"),
  accountLabel: z.string().trim().min(1).max(120),
  scopes: z.array(z.string().trim().min(1).max(300)).max(20).default([]),
  // Optional manually supplied refresh token (owner/admin only). Encrypted
  // into the vault envelope on write; never returned by any endpoint.
  // Normal path is the OAuth start/callback flow.
  refreshToken: z.string().min(10).max(2000).optional(),
}).strict();
export type CreateConnection = z.infer<typeof CreateConnection>;
export const UpdateConnection = z.object({
  accountLabel: z.string().trim().min(1).max(120).optional(),
  status: z.enum(["disconnected", "pending"]).optional(),
}).strict().refine((v) => Object.keys(v).length > 0, "nothing to update");
export const CreateConnectionGrant = z.object({
  connectionId: z.string().uuid(),
  agentConfigId: z.string().uuid().nullable().default(null),
  locationId: z.string().uuid().nullable().default(null),
  toolName: ToolName,
  permissionLevel: PermissionLevel,
  approvalPolicy: ApprovalPolicy.default("auto"),
  isEnabled: z.boolean().default(true),
}).strict();
export type CreateConnectionGrant = z.infer<typeof CreateConnectionGrant>;
export const UpdateConnectionGrant = z.object({
  permissionLevel: PermissionLevel.optional(),
  approvalPolicy: ApprovalPolicy.optional(),
  isEnabled: z.boolean().optional(),
}).strict().refine((v) => Object.keys(v).length > 0, "nothing to update");
export const ExecuteTool = z.object({
  connectionId: z.string().uuid(),
  agentConfigId: z.string().uuid().nullable().default(null),
  locationId: z.string().uuid().nullable().default(null),
  toolName: ToolName,
  input: z.record(z.string(), z.unknown()).default({}),
  idempotencyKey: z.string().min(8).max(200),
  reason: z.string().trim().max(500).optional(),
}).strict();
export type ExecuteTool = z.infer<typeof ExecuteTool>;
export const DecideApproval = z.object({
  decision: z.enum(["approved", "rejected"]),
  note: z.string().trim().max(500).optional(),
}).strict();
export type DecideApproval = z.infer<typeof DecideApproval>;
export const StartOAuth = z.object({
  provider: ConnectionProvider.default("google"),
  accountLabel: z.string().trim().min(1).max(120),
  scopes: z.array(GoogleScope).max(20).optional(),
}).strict();
export type StartOAuth = z.infer<typeof StartOAuth>;

// Per-tool input schemas — validated by the execution engine before any
// grant/approval check result is acted on, and again inside the adapter.
const IsoDateTime = z.string().datetime({ offset: true });
export const CalendarListEventsInput = z.object({
  calendarId: z.string().trim().min(1).max(200).default("primary"),
  timeMin: IsoDateTime, timeMax: IsoDateTime,
  maxResults: z.number().int().min(1).max(250).default(50),
}).strict().refine((v) => v.timeMin < v.timeMax, "timeMin must be before timeMax");
export const CalendarCreateEventInput = z.object({
  calendarId: z.string().trim().min(1).max(200).default("primary"),
  summary: z.string().trim().min(1).max(300),
  description: z.string().max(5000).optional(),
  location: z.string().trim().max(300).optional(),
  start: z.object({ dateTime: IsoDateTime, timeZone: Timezone.optional() }).strict(),
  end: z.object({ dateTime: IsoDateTime, timeZone: Timezone.optional() }).strict(),
  attendees: z.array(z.string().trim().toLowerCase().email()).max(50).default([]),
  bookingId: z.string().uuid().optional(), // links provider confirmation back to the booking
}).strict().refine((v) => v.start.dateTime < v.end.dateTime, "start must be before end");
export const GmailSearchMessagesInput = z.object({
  query: z.string().trim().min(1).max(500),
  maxResults: z.number().int().min(1).max(100).default(20),
}).strict();
export const GmailSendMessageInput = z.object({
  to: z.array(z.string().trim().toLowerCase().email()).min(1).max(50),
  cc: z.array(z.string().trim().toLowerCase().email()).max(50).default([]),
  subject: z.string().trim().min(1).max(300).refine((v) => !/[\r\n]/.test(v), "subject must not contain line breaks"),
  body: z.string().min(1).max(50000),
  threadId: z.string().trim().max(200).optional(),
}).strict();
export const TOOL_INPUT_SCHEMAS: Record<string, z.ZodTypeAny> = {
  "google_calendar.list_events": CalendarListEventsInput,
  "google_calendar.create_event": CalendarCreateEventInput,
  "gmail.search_messages": GmailSearchMessagesInput,
  "gmail.send_message": GmailSendMessageInput,
};

// ---- Phase 4: Channels, inbox, leads, bookings ----
export const ChannelKind = z.enum(["website_widget","sms","whatsapp","phone","email","social"]);
export type ChannelKind = z.infer<typeof ChannelKind>;
export const CreateChannelEndpoint = z.object({
  channel: ChannelKind, name: z.string().trim().min(1).max(120),
  locationId: z.string().uuid().nullable().default(null),
  agentConfigId: z.string().uuid().nullable().default(null),
  externalRef: z.string().trim().max(200).optional(),
}).strict();
export type CreateChannelEndpoint = z.infer<typeof CreateChannelEndpoint>;
export const InboundMessage = z.object({
  externalId: z.string().trim().min(1).max(200).optional(), // sender/session ref
  conversationExternalId: z.string().trim().min(1).max(200).optional(),
  customerName: z.string().trim().max(120).optional(),
  customerContact: z.string().trim().max(200).optional(),
  text: z.string().trim().min(1).max(4000),
  language: Language.optional(),
}).strict();
export type InboundMessage = z.infer<typeof InboundMessage>;
export const ReplyConversation = z.object({ text: z.string().trim().min(1).max(4000) }).strict();
export const UpdateConversation = z.object({
  status: z.enum(["open","escalated","resolved","closed"]).optional(),
  assignedUserId: z.string().uuid().nullable().optional(),
}).strict().refine(v=>Object.keys(v).length>0,"nothing to update");
export const UpdateLead = z.object({
  status: z.enum(["new","qualified","booked","lost","converted"]).optional(),
  name: z.string().trim().max(120).optional(), contact: z.string().trim().max(200).optional(),
}).strict().refine(v=>Object.keys(v).length>0,"nothing to update");
export const CreateBooking = z.object({
  locationId: z.string().uuid().nullable().default(null),
  conversationId: z.string().uuid().nullable().default(null),
  leadId: z.string().uuid().nullable().default(null),
  agentConfigId: z.string().uuid().nullable().default(null),
  serviceId: SlugId.optional(),
  customerName: z.string().trim().max(120).optional(),
  customerContact: z.string().trim().max(200).optional(),
  startsAt: z.string().datetime({ offset: true }),
  durationMinutes: z.number().int().min(5).max(1440).default(60),
  resourceLabel: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(1000).optional(),
  idempotencyKey: z.string().min(8).max(200).optional(),
}).strict();
export type CreateBooking = z.infer<typeof CreateBooking>;
export const CreateWorkflow = z.object({
  name: z.string().trim().min(1).max(120),
  trigger: z.enum(["missed_call","missed_inquiry","appointment_reminder","lead_qualified","booking_created","manual"]),
  conditions: z.record(z.string(), z.unknown()).default({}),
  delayMinutes: z.number().int().min(0).max(10080).default(0),
  action: z.enum(["send_message","escalate","create_task"]),
  actionConfig: z.object({
    messageEn: z.string().trim().max(1000).optional(), messageEs: z.string().trim().max(1000).optional(),
  }).strict().default({}),
  locationId: z.string().uuid().nullable().default(null),
  isActive: z.boolean().default(true),
}).strict();
export type CreateWorkflow = z.infer<typeof CreateWorkflow>;
export const TriggerWorkflow = z.object({
  conversationId: z.string().uuid().nullable().default(null),
  bookingId: z.string().uuid().nullable().default(null),
  leadId: z.string().uuid().nullable().default(null),
  idempotencyKey: z.string().min(8).max(200).optional(),
}).strict();
export const RescheduleBooking = z.object({
  startsAt: z.string().datetime({ offset: true }),
  durationMinutes: z.number().int().min(5).max(1440).optional(),
}).strict();

// ---- V1 completion: SMS, pause switches, billing, regulated review ----
export const PhoneE164 = z.string().regex(/^\+[1-9][0-9]{6,14}$/, "phone must be E.164 (+1...)");
export const TwilioSendSmsInput = z.object({
  to: PhoneE164,
  body: z.string().trim().min(1).max(1600),
  purpose: z.enum(["transactional","marketing","follow_up"]).default("transactional"),
}).strict();
export type TwilioSendSmsInput = z.infer<typeof TwilioSendSmsInput>;
TOOL_INPUT_SCHEMAS["twilio.send_sms"] = TwilioSendSmsInput;
export const SetPaused = z.object({
  paused: z.boolean(), reason: z.string().trim().max(300).optional(),
}).strict();
export type SetPaused = z.infer<typeof SetPaused>;
export const BillingPlan = z.enum(["pilot","growth","multi_location"]);
export type BillingPlan = z.infer<typeof BillingPlan>;
export const SubscriptionStatus = z.enum(["trial","active","past_due","canceled"]);
export type SubscriptionStatus = z.infer<typeof SubscriptionStatus>;
export const CreateCheckoutSession = z.object({
  plan: BillingPlan,
  successUrl: z.string().url(), cancelUrl: z.string().url(),
}).strict();
export type CreateCheckoutSession = z.infer<typeof CreateCheckoutSession>;
export const RequestCapabilityReview = z.object({
  vertical: PilotVertical.exclude(["other"]),
  capability: z.string().trim().min(2).max(80),
}).strict();
export const DecideCapabilityReview = z.object({
  decision: z.enum(["approved","rejected"]),
  note: z.string().trim().max(500).optional(),
}).strict();
export const SmsOptOutInput = z.object({ phone: PhoneE164 }).strict();

// ---- Three-panel: Test Live Chat + Developer embed ----
export const TestChatMessage = z.object({
  text: z.string().trim().min(1).max(4000),
  language: Language.optional(),
  source: z.enum(["draft","published"]).default("draft"),
  conversationId: z.string().uuid().optional(),
  customerName: z.string().trim().max(120).optional(),
  customerContact: z.string().trim().max(200).optional(),
}).strict();
export type TestChatMessage = z.infer<typeof TestChatMessage>;
export const CreateInstallation = z.object({
  allowedOrigins: z.array(z.string().url()).max(20).default([]),
}).strict();

// ---- Onboarding (7 steps, persisted + resumable) ----
export const OnboardingProfile = z.object({
  businessName: z.string().trim().min(2).max(120),
  website: z.string().url().optional().or(z.literal("")),
  industry: PilotVertical,
  email: z.string().trim().toLowerCase().email(),
  phone: PhoneE164,
  description: z.string().trim().max(1000).optional(),
  timezone: Timezone.default("America/New_York"),
}).strict();
export type OnboardingProfile = z.infer<typeof OnboardingProfile>;
export const OnboardingChatConfig = z.object({
  displayName: z.string().trim().min(1).max(60),
  welcomeMessage: z.string().trim().min(1).max(500),
  logoUrl: z.string().url().optional().or(z.literal("")),
  brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default("#0ea5e9"),
  position: z.enum(["bottom-right","bottom-left"]).default("bottom-right"),
  greetingEn: z.string().trim().min(1).max(500),
  greetingEs: z.string().trim().min(1).max(500),
  openHour: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default("09:00"),
  closeHour: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).default("17:00"),
  humanAvailability: z.string().trim().max(300).optional(),
}).strict();
export type OnboardingChatConfig = z.infer<typeof OnboardingChatConfig>;
export const OnboardingStep = z.object({
  step: z.number().int().min(1).max(8),
  data: z.record(z.string(), z.unknown()).default({}),
}).strict();
export const AccountTypeChoice = z.object({
  accountType: z.enum(["personal", "business"]),
}).strict();
export type AccountTypeChoice = z.infer<typeof AccountTypeChoice>;
export const PersonalProfile = z.object({
  displayName: z.string().trim().min(1).max(120),
  avatarUrl: z.string().trim().url().max(2048)
    .refine((u) => u.startsWith("https://"), "avatarUrl must be https")
    .nullable().optional(),
  interests: z.array(z.string().trim().min(1).max(60)).max(20).default([]),
}).strict();
export type PersonalProfile = z.infer<typeof PersonalProfile>;
export const CreateOnboardingBusiness = z.object({
  idempotencyKey: z.string().min(8).max(200),
  profile: OnboardingProfile,
  chatConfig: OnboardingChatConfig,
}).strict();
export type CreateOnboardingBusiness = z.infer<typeof CreateOnboardingBusiness>;
