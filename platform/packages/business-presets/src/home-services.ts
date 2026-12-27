import type { BusinessPreset } from "./types.js";
/** Authoring preset; DB pilot vertical home_services is runtime-authoritative. */
export const homeServicesPreset: BusinessPreset = {
  type: "home_services", label: "Home service contractors",
  defaultGreeting: { en: "Hi, thanks for contacting us. How can we help with your home today?", es: "Hola, gracias por contactarnos. ¿Cómo podemos ayudarle con su hogar hoy?" },
  tone: "professional",
  services: [
    { id: "repair", name: "Repair", durationMinutes: 60, bookingQuestions: ["What needs repair?", "What is the service address or ZIP code?", "How urgent is this?"] },
    { id: "installation", name: "Installation", durationMinutes: 240, bookingQuestions: ["What would you like installed?", "What is the service address or ZIP code?"] },
    { id: "maintenance", name: "Maintenance", durationMinutes: 60, bookingQuestions: ["What equipment should we service?"] },
    { id: "emergency-service", name: "Emergency service", durationMinutes: 60, requiresApproval: true, bookingQuestions: ["What is happening right now?", "What is the service address?"] },
  ],
  escalationRules: ["Safety hazard", "Gas leak or flooding", "Customer complaint", "Refund request"],
};
