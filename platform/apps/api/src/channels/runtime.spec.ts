import { AgentConfigDocument } from "@sheszo/contracts";
import { detectLanguage, initialState, runtimeStep } from "./runtime";
const doc = AgentConfigDocument.parse({
  businessName: "Acme HVAC", agentName: "Alex",
  greeting: { en: "Hi from {{businessName}}.", es: "Hola de {{businessName}}." },
  fallback: { en: "Human.", es: "Humano." }, closing: { en: "Thanks.", es: "Gracias." },
  services: [{ id: "repair", name: { en: "Repair", es: "Reparación" }, durationMinutes: 60,
    bookingQuestions: [{ id: "equipment-age", prompt: { en: "Equipment age?", es: "¿Antigüedad del equipo?" }, required: false }] }],
  qualificationQuestions: [{ id: "service-needed", prompt: { en: "What service?", es: "¿Qué servicio?" }, required: true }],
  rules: { booking: {}, followUp: {} },
  guardrails: { disclosure: { en: "I am an AI assistant.", es: "Soy un asistente de IA." } },
  escalation: { triggers: ["emergency","explicit_human_request","complaint"], handoffMessage: { en: "Connecting you.", es: "Conectándole." } },
});
describe("rule-based runtime v1", () => {
  it("qualifies EN, asks booking question, captures booking time", () => {
    let s = initialState();
    let o = runtimeStep(doc, s, "I need a repair", "en", true); s = o.state;
    expect(o.reply).toContain("What service?");
    o = runtimeStep(doc, s, "repair", "en", false); s = o.state;
    expect(o.reply).toContain("Equipment age?");
    o = runtimeStep(doc, s, "5 years", "en", false); s = o.state;
    expect(o.leadReady).toBe(true); expect(o.reply).toContain("What day and time");
    o = runtimeStep(doc, s, "2027-01-05 10:00", "en", false);
    expect(o.bookingAt?.getHours()).toBe(10);
  });
  it("detects Spanish and escalates", () => {
    expect(detectLanguage("Hola, quiero una cita")).toBe("es");
    const o = runtimeStep(doc, initialState(), "Quiero hablar con una persona real", "es", true);
    expect(o.escalate).toBe("explicit_human_request");
  });
});
