import type { BusinessPreset } from "./types.js";

/**
 * Authoring preset for dental. Runtime authority remains the richer DB
 * `dental_practices` preset (migration 0004 + 0006: localized services,
 * insurance booking questions, provider/hygienist resource selection,
 * clinical escalation). Mapping: dental -> dental_practices.
 */
export const dentalPreset: BusinessPreset = {
  type: "dental",
  label: "Dental studio",
  defaultGreeting: {
    en: "Hello, thank you for contacting us. How can we help you today?",
    es: "Hola, gracias por contactarnos. ¿En qué podemos ayudarle hoy?",
  },
  tone: "professional",
  services: [
    {
      id: "new-patient-exam",
      name: "New patient exam",
      durationMinutes: 60,
      bookingQuestions: [
        "Have you visited our office before?",
        "Do you have dental insurance?",
        "Are you experiencing pain or discomfort?",
      ],
    },
    {
      id: "cleaning",
      name: "Dental cleaning",
      durationMinutes: 45,
      bookingQuestions: [
        "When was your last cleaning?",
        "Do you have dental insurance?",
      ],
    },
  ],
  escalationRules: [
    "Medical emergency",
    "Customer complaint",
    "Refund request",
    "Unusual medical question",
  ],
};
