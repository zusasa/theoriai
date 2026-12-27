/**
 * Business preset registry. Presets are data, not separate applications:
 * one configurable platform, business differences are configuration.
 * Canonical preset config documents are seeded in the database
 * (packages/database/migrations/0004_agent_configuration.sql, business_presets)
 * so they can be versioned/edited without a deploy; this registry mirrors
 * their identity/metadata for code and UI. Pilot verticals first; the wider
 * 35-preset catalog is added as data rows later, not built now.
 */
export type PilotVertical = "home_services" | "lawyers" | "yoga_studios" | "dental_practices";
export interface BusinessPresetMeta {
  vertical: PilotVertical; name: string; description: string; guardrailNote: string;
}
export const PILOT_PRESETS: readonly BusinessPresetMeta[] = [
  { vertical: "home_services", name: "Home Service Contractors", description: "Answer, qualify, and book repair/installation jobs.", guardrailNote: "Never invent price or arrival time; safety emergencies escalate." },
  { vertical: "lawyers", name: "Law Firms", description: "Intake, qualification, and consultation booking.", guardrailNote: "No legal advice; advice requests escalate." },
  { vertical: "yoga_studios", name: "Yoga Studios", description: "Class booking, intro offers, membership questions.", guardrailNote: "No medical advice; use real schedule availability." },
  { vertical: "dental_practices", name: "Dental Practices", description: "Scheduling, reminders, and intake.", guardrailNote: "No diagnosis/treatment advice; clinical questions escalate." },
] as const;

/**
 * Service-model examples (section 4): the same engine serves every business;
 * only configuration changes. A salon configures deposit + stylist selection,
 * a dental office configures insurance booking questions + provider selection.
 * These are illustrative fragments businesses edit in Admin Studio — prices
 * shown are examples, never preset defaults.
 */
export interface ServiceModelExample {
  businessType: string;
  services: readonly { id: string; durationMinutes: number; depositRequired: boolean; resourceLabel?: string; bookingQuestionIds: readonly string[] }[];
}
export const SERVICE_MODEL_EXAMPLES: readonly ServiceModelExample[] = [
  { businessType: "dental", services: [
    { id: "new-patient-exam", durationMinutes: 60, depositRequired: false, resourceLabel: "Provider", bookingQuestionIds: ["insurance-provider", "last-visit"] },
    { id: "cleaning", durationMinutes: 60, depositRequired: false, resourceLabel: "Hygienist", bookingQuestionIds: ["insurance-provider"] },
    { id: "consultation", durationMinutes: 30, depositRequired: false, resourceLabel: "Provider", bookingQuestionIds: ["consultation-topic", "insurance-provider"] },
  ]},
  { businessType: "salon", services: [
    { id: "haircut", durationMinutes: 45, depositRequired: false, resourceLabel: "Stylist", bookingQuestionIds: [] },
    { id: "coloring", durationMinutes: 120, depositRequired: true, resourceLabel: "Stylist", bookingQuestionIds: ["color-history"] },
    { id: "styling", durationMinutes: 60, depositRequired: true, resourceLabel: "Stylist", bookingQuestionIds: ["event-date"] },
  ]},
] as const;

export * from "./types.js";
export { dentalPreset } from "./dental.js";
export { homeServicesPreset } from "./home-services.js";
export { lawOfficePreset } from "./law-office.js";
export { salonPreset } from "./salon.js";
import { dentalPreset } from "./dental.js";
import { homeServicesPreset } from "./home-services.js";
import { lawOfficePreset } from "./law-office.js";
import { salonPreset } from "./salon.js";
import type { BusinessPreset, BusinessType } from "./types.js";
/** Authoring presets by type. DB pilot presets remain runtime-authoritative. */
export const BUSINESS_PRESETS: Partial<Record<BusinessType, BusinessPreset>> = {
  dental: dentalPreset, home_services: homeServicesPreset,
  law_office: lawOfficePreset, salon: salonPreset,
};
