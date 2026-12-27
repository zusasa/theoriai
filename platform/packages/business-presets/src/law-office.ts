import type { BusinessPreset } from "./types.js";
/** Authoring preset; DB pilot vertical lawyers is runtime-authoritative. Intake/booking only, no legal advice. */
export const lawOfficePreset: BusinessPreset = {
  type: "law_office", label: "Law office",
  defaultGreeting: { en: "Hello, thank you for contacting us. I can help schedule a consultation.", es: "Hola, gracias por contactarnos. Puedo ayudarle a programar una consulta." },
  tone: "professional",
  services: [
    { id: "initial-consultation", name: "Initial consultation", durationMinutes: 30, bookingQuestions: ["What practice area does your matter involve?", "Is there an upcoming court date or deadline?"] },
    { id: "case-review", name: "Case review", durationMinutes: 60, bookingQuestions: ["What practice area does your matter involve?"] },
  ],
  escalationRules: ["Legal advice request", "Court deadline", "Arrest or detention", "Customer complaint"],
};
