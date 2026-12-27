/**
 * Agent runtime contracts (Phase 4 channels; runtime service separate from API).
 * Flow: customer channels -> Channel Gateway (normalize) -> Agent Runtime
 * (rules/language/intent/permissions) -> Permission & Execution Engine ->
 * calendar/CRM/email/payments. The runtime requests actions; it never holds
 * provider credentials and can never grant itself permissions.
 */
export type Channel = "phone" | "sms" | "web_chat" | "whatsapp" | "social_dm" | "email";
export type AgentLanguage = "en" | "es";
export interface NormalizedChannelEvent {
  organizationId: string; locationId?: string; channel: Channel;
  externalConversationId: string; senderRef: string;
  text: string; language?: AgentLanguage; receivedAt: string;
}
export interface AgentActionRequest {
  organizationId: string; agentConfigId: string; conversationId: string;
  toolName: string; input: Record<string, unknown>;
  reason: string; idempotencyKey: string;
}
export type AgentDecision =
  | { kind: "reply"; text: string }
  | { kind: "request_action"; action: AgentActionRequest }
  | { kind: "escalate"; reason: string; summary: string };
export const PLATFORM_GUARDRAILS = [
  "ai_disclosure", "opt_out_handling", "emergency_escalation",
  "never_claim_human_when_sincerely_asked",
  "human_approval_for_refunds_discounts_unusual_promises",
  "never_invent_prices_availability_licensing_arrival_times",
] as const;

/**
 * Model provider interface for later LLM-backed runtime. Phase 4 ships a
 * deterministic rule-based runtime (no model call, no fake AI); a provider
 * implementation must still return AgentDecision and route every external
 * action through the Permission & Execution Engine.
 */
export interface ModelProvider {
  readonly name: string;
  decide(input: {
    event: NormalizedChannelEvent;
    configSummary: string;
    conversationState: Record<string, unknown>;
  }): Promise<AgentDecision>;
}
