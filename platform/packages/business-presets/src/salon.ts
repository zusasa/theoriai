import type { BusinessPreset } from "./types.js";
/** Authoring preset (section 4 example): deposit rules + stylist selection live in the richer contracts service model. */
export const salonPreset: BusinessPreset = {
  type: "salon", label: "Salon",
  defaultGreeting: { en: "Hi, thanks for contacting us. Would you like to book an appointment?", es: "Hola, gracias por contactarnos. ¿Le gustaría reservar una cita?" },
  tone: "warm",
  services: [
    { id: "haircut", name: "Haircut", durationMinutes: 45, bookingQuestions: ["Do you have a preferred stylist?"] },
    { id: "coloring", name: "Coloring", durationMinutes: 120, bookingQuestions: ["What color service are you looking for?", "Do you have a preferred stylist?"] },
    { id: "styling", name: "Styling", durationMinutes: 60, bookingQuestions: ["What is the occasion and date?", "Do you have a preferred stylist?"] },
  ],
  escalationRules: ["Customer complaint", "Refund request", "Allergic reaction concern"],
};
