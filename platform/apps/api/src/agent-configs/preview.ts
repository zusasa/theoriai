import type { AgentConfigDocument, AgentConfigOverrides, Language } from "@sheszo/contracts";

/** Platform guardrails a customer config can never remove (spec section 4). */
export const PLATFORM_GUARDRAILS = [
  "ai_disclosure",
  "opt_out_handling",
  "emergency_escalation",
  "never_claim_human_when_sincerely_asked",
  "human_approval_for_refunds_discounts_unusual_promises",
  "never_invent_prices_availability_licensing_arrival_times",
] as const;

export function formatPrice(price: { amountCents: number; maxAmountCents?: number; currency: string; kind: string }, language: Language): string {
  const fmt = new Intl.NumberFormat(language === "es" ? "es-US" : "en-US", { style: "currency", currency: price.currency });
  const base = fmt.format(price.amountCents / 100);
  if (price.kind === "from") return language === "es" ? `desde ${base}` : `from ${base}`;
  if (price.kind === "range" && price.maxAmountCents !== undefined) return `${base}–${fmt.format(price.maxAmountCents / 100)}`;
  return base;
}
function fill(text: string, doc: AgentConfigDocument): string {
  return text.replaceAll("{{businessName}}", doc.businessName).replaceAll("{{agentName}}", doc.agentName);
}

/** Deep-merge a per-location override document onto its base config. Arrays replace wholesale. */
export function mergeOverrides(base: AgentConfigDocument, overrides: AgentConfigOverrides): AgentConfigDocument {
  const out: Record<string, unknown> = { ...(base as unknown as Record<string, unknown>) };
  for (const [key, value] of Object.entries(overrides)) {
    if (value === undefined) continue;
    const current = out[key];
    if (current && typeof current === "object" && !Array.isArray(current) && typeof value === "object" && !Array.isArray(value)) {
      out[key] = { ...(current as object), ...(value as object) };
    } else {
      out[key] = value;
    }
  }
  return out as unknown as AgentConfigDocument;
}

/**
 * Deterministic test-preview: renders exactly what the published/draft config
 * says — greeting, disclosure, services, offers, qualification flow in order,
 * escalation, closing. No model call, no invented content.
 */
export function renderPreview(
  doc: AgentConfigDocument,
  language: Language,
  answers: Record<string, string | number | boolean> = {},
) {
  const questions = doc.qualificationQuestions.map((q, i) => ({
    step: i + 1,
    id: q.id,
    prompt: fill(q.prompt[language], doc),
    type: q.type,
    required: q.required,
    options: q.options?.map((o) => ({ value: o.value, label: o.label[language] })),
    answered: answers[q.id] !== undefined && answers[q.id] !== "",
  }));
  const next = questions.find((q) => q.required && !q.answered);
  return {
    language,
    businessName: doc.businessName,
    agentName: doc.agentName,
    tone: doc.tone,
    greeting: fill(doc.greeting[language], doc),
    disclosure: fill(doc.guardrails.disclosure[language], doc),
    businessHours: doc.businessHours,
    services: doc.services.map((s) => ({
      id: s.id,
      name: s.name[language],
      description: s.description?.[language],
      priceNote: s.priceNote?.[language],
      price: s.price ? { ...s.price, display: formatPrice(s.price, language) } : undefined,
      durationMinutes: s.durationMinutes,
      deposit: s.deposit ? { required: s.deposit.required, amountCents: s.deposit.amountCents, percent: s.deposit.percent, currency: s.deposit.currency, policyNote: s.deposit.policyNote?.[language] } : undefined,
      resourceSelection: s.resourceSelection ? { mode: s.resourceSelection.mode, label: s.resourceSelection.label?.[language] } : undefined,
      bookingQuestions: (s.bookingQuestions ?? []).map((q) => ({ id: q.id, prompt: fill(q.prompt[language], doc), type: q.type, required: q.required, options: q.options?.map((o) => ({ value: o.value, label: o.label[language] })) })),
    })),
    offers: doc.offers.map((o) => ({
      id: o.id,
      title: o.title[language],
      description: o.description[language],
      terms: o.terms?.[language],
    })),
    qualificationFlow: questions,
    nextQuestion: next ? { id: next.id, prompt: next.prompt } : null,
    qualificationComplete: !next,
    bookingRules: doc.rules.booking,
    followUpRules: doc.rules.followUp,
    escalation: {
      triggers: doc.escalation.triggers,
      alwaysEscalateTopics: doc.guardrails.alwaysEscalateTopics,
      handoffMessage: fill(doc.escalation.handoffMessage[language], doc),
      notifyRoles: doc.escalation.notifyRoles,
    },
    fallback: fill(doc.fallback[language], doc),
    closing: fill(doc.closing[language], doc),
    guardrails: { platform: [...PLATFORM_GUARDRAILS], neverSay: doc.guardrails.neverSay },
  };
}
