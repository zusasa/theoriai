/**
 * Business-preset authoring types (Romello section 4).
 *
 * One engine, configuration changes: a preset is data describing a business
 * type, never separate agent logic. These are the lightweight authoring
 * shapes; the authoritative runtime document is AgentConfigDocument in
 * @sheszo/contracts (localized EN/ES names, deposit policy, resource
 * selection, guardrails, escalation triggers). `presetToConfigFragment`
 * adapts a BusinessPreset into that richer shape.
 *
 * DB pilot verticals are unchanged: dental_practices, lawyers, yoga_studios,
 * home_services. Mapping to authoring BusinessType:
 *   dental_practices -> dental, lawyers -> law_office,
 *   home_services -> home_services, yoga_studios -> (no authoring type yet;
 *   remains a DB pilot vertical, added here when its preset is authored).
 */
export type BusinessType =
  | "dental" | "salon" | "restaurant" | "law_office" | "travel_agent"
  | "hotel" | "medical" | "real_estate" | "home_services";

export type PilotVerticalKey = "home_services" | "lawyers" | "yoga_studios" | "dental_practices";

export const PILOT_VERTICAL_TO_BUSINESS_TYPE: Partial<Record<PilotVerticalKey, BusinessType>> = {
  home_services: "home_services",
  lawyers: "law_office",
  dental_practices: "dental",
  // yoga_studios: intentionally unmapped until authored as a BusinessType.
};

export interface BusinessService {
  id: string;
  name: string;
  description?: string;
  durationMinutes?: number;
  /** Display price in major units (e.g. 99 = $99). Contracts store cents. */
  price?: number;
  requiresApproval?: boolean;
  bookingQuestions: string[];
}

export interface BusinessPreset {
  type: BusinessType;
  label: string;
  defaultGreeting: { en: string; es: string };
  tone: "warm" | "professional" | "direct";
  services: BusinessService[];
  escalationRules: string[];
}

/** Tone mapping: authoring "direct" == contracts "concise"; warm/professional pass through. */
export const TONE_TO_CONTRACTS = { warm: "warm", professional: "professional", direct: "concise" } as const;

/**
 * Adapt an authoring preset to an AgentConfigDocument fragment.
 * Localized fields: authoring names are single-language, so EN is used for
 * both slots until a translator/Admin Studio fills ES — flagged in the
 * fragment via `needsLocalization` ids rather than silently faking Spanish.
 */
export function presetToConfigFragment(preset: BusinessPreset) {
  const needsLocalization: string[] = [];
  const loc = (id: string, text: string) => { needsLocalization.push(id); return { en: text, es: text }; };
  return {
    greeting: preset.defaultGreeting,
    tone: TONE_TO_CONTRACTS[preset.tone],
    services: preset.services.map((s) => ({
      id: s.id,
      name: loc(s.id, s.name),
      ...(s.description ? { description: loc(`${s.id}:description`, s.description) } : {}),
      ...(s.durationMinutes ? { durationMinutes: s.durationMinutes } : {}),
      ...(s.price !== undefined
        ? { price: { amountCents: Math.round(s.price * 100), currency: "USD", kind: "fixed" as const } }
        : {}),
      bookingQuestions: s.bookingQuestions.map((q, i) => ({
        id: `${s.id}-q${i + 1}`,
        prompt: loc(`${s.id}-q${i + 1}`, q),
        type: "text" as const,
        required: true,
      })),
      // requiresApproval has no per-service field in contracts; it maps to
      // the connector grant approval policy at execution time. Surfaced here
      // so Admin Studio can set grant policy when the service books.
      ...(s.requiresApproval ? { requiresApproval: true } : {}),
    })),
    guardrails: { alwaysEscalateTopics: [...preset.escalationRules] },
    needsLocalization,
  };
}
