import { AgentConfigDocument, AgentConfigOverrides } from "@sheszo/contracts";
import { mergeOverrides, renderPreview } from "./preview";

const doc = AgentConfigDocument.parse({
  businessName: "Acme HVAC", agentName: "Alex",
  greeting: { en: "Hi from {{businessName}}, I'm {{agentName}}.", es: "Hola de {{businessName}}, soy {{agentName}}." },
  fallback: { en: "Let me get a human.", es: "Permítame buscar a una persona." },
  closing: { en: "Thanks.", es: "Gracias." },
  services: [{ id: "repair", name: { en: "Repair", es: "Reparación" }, durationMinutes: 60,
    price: { amountCents: 9900, currency: "USD", kind: "from" },
    deposit: { required: true, percent: 25, currency: "USD", policyNote: { en: "25% deposit to book.", es: "Depósito del 25% para reservar." } },
    resourceSelection: { mode: "optional", label: { en: "Technician", es: "Técnico" } },
    bookingQuestions: [{ id: "equipment-age", prompt: { en: "How old is the equipment?", es: "¿Qué antigüedad tiene el equipo?" }, required: false }] }],
  qualificationQuestions: [
    { id: "service-needed", prompt: { en: "What service?", es: "¿Qué servicio?" }, type: "choice", required: true,
      options: [{ value: "repair", label: { en: "Repair", es: "Reparación" } }, { value: "install", label: { en: "Install", es: "Instalación" } }] },
    { id: "address", prompt: { en: "Address?", es: "¿Dirección?" }, required: true },
  ],
  rules: { booking: {}, followUp: {} },
  guardrails: { disclosure: { en: "I am an AI assistant.", es: "Soy un asistente de IA." } },
  escalation: { triggers: ["emergency"], handoffMessage: { en: "Connecting you.", es: "Conectándole." } },
});

describe("deterministic preview", () => {
  it("renders EN greeting/disclosure/flow with substitution", () => {
    const p = renderPreview(doc, "en");
    expect(p.greeting).toBe("Hi from Acme HVAC, I'm Alex.");
    expect(p.nextQuestion?.id).toBe("service-needed");
    expect(p.guardrails.platform).toContain("never_claim_human_when_sincerely_asked");
  });
  it("renders ES and advances past answered questions", () => {
    const p = renderPreview(doc, "es", { "service-needed": "repair" });
    expect(p.greeting).toContain("Hola de Acme HVAC");
    expect(p.services[0].name).toBe("Reparación");
    expect(p.nextQuestion?.id).toBe("address");
    expect(renderPreview(doc, "es", { "service-needed": "repair", address: "1 Main St" }).qualificationComplete).toBe(true);
  });
  it("rejects invalid documents and merges location overrides", () => {
    expect(() => AgentConfigDocument.parse({ ...doc, services: [] })).toThrow();
    expect(() => AgentConfigDocument.parse({ ...doc, extra: 1 })).toThrow();
    const merged = mergeOverrides(doc, AgentConfigOverrides.parse({ greeting: { en: "Local hi", es: "Hola local" } }));
    expect(merged.greeting.en).toBe("Local hi");
    expect(merged.services).toEqual(doc.services);
    expect(AgentConfigDocument.parse(merged).businessName).toBe("Acme HVAC");
  });
});

describe("service model (section 4)", () => {
  it("renders price/deposit/resource/booking questions EN+ES", () => {
    const en = renderPreview(doc, "en").services[0] as any;
    expect(en.price.display).toBe("from $99.00");
    expect(en.deposit.percent).toBe(25);
    expect(en.resourceSelection.label).toBe("Technician");
    expect(en.bookingQuestions[0].id).toBe("equipment-age");
    const es = renderPreview(doc, "es").services[0] as any;
    expect(es.price.display).toContain("desde");
    expect(es.resourceSelection.label).toBe("Técnico");
  });
  it("validates deposit/price/resource rules and stays backward compatible", () => {
    const base = JSON.parse(JSON.stringify(doc));
    expect(() => AgentConfigDocument.parse({ ...base, services: [{ id: "x", name: { en: "X", es: "X" } }] })).not.toThrow();
    expect(() => AgentConfigDocument.parse({ ...base, services: [{ id: "x", name: { en: "X", es: "X" }, deposit: { required: true, amountCents: 100, percent: 10 } }] })).toThrow();
    expect(() => AgentConfigDocument.parse({ ...base, services: [{ id: "x", name: { en: "X", es: "X" }, price: { amountCents: 500, kind: "range", maxAmountCents: 100 } }] })).toThrow();
    expect(() => AgentConfigDocument.parse({ ...base, services: [{ id: "x", name: { en: "X", es: "X" }, resourceSelection: { mode: "required" } }] })).toThrow();
  });
});
