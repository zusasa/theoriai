import type { AgentConfigDocument, Language } from "@sheszo/contracts";
import { formatPrice } from "../agent-configs/preview";

/**
 * Deterministic rule-based agent runtime v1. No model call, no fake AI:
 * greeting/disclosure from published config, qualification + per-service
 * booking questions in order, service selection, booking-time capture,
 * escalation triggers. A ModelProvider (agent-core) can replace decide()
 * later; external actions still go through Permission & Execution Engine.
 */
export interface RuntimeState {
  step: number;
  answers: Record<string, string>;
  serviceId?: string;
  stage: "qualify" | "booking_time" | "done";
  leadCreated?: boolean;
}
export const initialState = (): RuntimeState => ({ step: 0, answers: {}, stage: "qualify" });

const ES_WORDS = /\b(hola|gracias|quiero|necesito|reservar|cita|precio|cuánto|cuando|cuándo|mañana|servicio|ayuda|por favor|buenos|buenas)\b|[¿¡ñáéíóú]/i;
export function detectLanguage(text: string, fallback: Language = "en"): Language {
  return ES_WORDS.test(text) ? "es" : fallback;
}

const ESCALATION_PATTERNS: { trigger: string; re: RegExp }[] = [
  { trigger: "emergency", re: /\b(emergency|urgent help|fire|flooding|gas leak|emergencia|incendio|inundación|fuga de gas)\b/i },
  { trigger: "explicit_human_request", re: /\b(human|real person|representative|agent please|persona real|humano|representante)\b/i },
  { trigger: "angry_customer", re: /\b(angry|furious|terrible service|unacceptable|enojado|furioso|inaceptable)\b/i },
  { trigger: "sensitive_or_financial", re: /\b(refund|chargeback|lawsuit|reembolso|demanda)\b/i },
  { trigger: "complaint", re: /\b(complaint|complain|queja|reclamo)\b/i },
];

export function detectEscalation(doc: AgentConfigDocument, text: string): string | null {
  const lower = text.toLowerCase();
  for (const topic of doc.guardrails.alwaysEscalateTopics)
    if (topic.length > 2 && lower.includes(topic.toLowerCase())) return "clinical_or_legal_advice";
  for (const p of ESCALATION_PATTERNS)
    if (p.re.test(text) && (doc.escalation.triggers as string[]).includes(p.trigger)) return p.trigger;
  return null;
}

export function detectService(doc: AgentConfigDocument, text: string): string | undefined {
  const lower = text.toLowerCase();
  for (const s of doc.services) {
    if (lower.includes(s.id.replaceAll("-", " ")) || lower === s.id) return s.id;
    if (lower.includes(s.name.en.toLowerCase()) || lower.includes(s.name.es.toLowerCase())) return s.id;
  }
  return undefined;
}

export function flowQuestions(doc: AgentConfigDocument, state: RuntimeState) {
  const svc = doc.services.find((s) => s.id === state.serviceId);
  return [...doc.qualificationQuestions, ...(svc?.bookingQuestions ?? [])];
}

const T = {
  askTime: { en: "What day and time work best? Please reply with a date and time (for example 2027-01-05 10:00).", es: "¿Qué día y hora le conviene? Responda con fecha y hora (por ejemplo 2027-01-05 10:00)." },
  badTime: { en: "I could not read that date and time. Please reply like 2027-01-05 10:00.", es: "No pude leer esa fecha y hora. Responda así: 2027-01-05 10:00." },
  booked: { en: "Thank you — your appointment request is recorded and we will confirm shortly.", es: "Gracias — su solicitud de cita está registrada y la confirmaremos pronto." },
  unavailable: { en: "That time is not available. Please choose another day and time.", es: "Ese horario no está disponible. Elija otro día y hora." },
  qualified: { en: "Thank you, I have what I need.", es: "Gracias, ya tengo lo que necesito." },
};

export interface RuntimeOutcome {
  reply: string;
  state: RuntimeState;
  escalate?: string;
  leadReady?: boolean;
  bookingAt?: Date;
}

export function parseDateTime(text: string): Date | null {
  const m = text.match(/(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})/);
  if (m) { const d = new Date(`${m[1]}T${m[2].padStart(2, "0")}:${m[3]}:00`); return isNaN(d.getTime()) ? null : d; }
  const iso = text.match(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:?\d{2})?/);
  if (iso) { const d = new Date(iso[0]); return isNaN(d.getTime()) ? null : d; }
  return null;
}

function fill(text: string, doc: AgentConfigDocument) {
  return text.replaceAll("{{businessName}}", doc.businessName).replaceAll("{{agentName}}", doc.agentName);
}

export function serviceSummary(doc: AgentConfigDocument, serviceId: string | undefined, language: Language): string {
  const s = doc.services.find((x) => x.id === serviceId);
  if (!s) return "";
  const parts = [s.name[language]];
  if (s.durationMinutes) parts.push(language === "es" ? `${s.durationMinutes} minutos` : `${s.durationMinutes} minutes`);
  if (s.price) parts.push(formatPrice(s.price, language));
  else if (s.priceNote) parts.push(s.priceNote[language]);
  if (s.deposit?.required) parts.push(s.deposit.policyNote?.[language] ?? (language === "es" ? "Requiere depósito." : "Deposit required."));
  if (s.resourceSelection && s.resourceSelection.mode !== "none" && s.resourceSelection.label)
    parts.push(language === "es" ? `Puede elegir ${s.resourceSelection.label.es.toLowerCase()}.` : `You may choose your ${s.resourceSelection.label.en.toLowerCase()}.`);
  return parts.join(" · ");
}

/** One inbound customer message -> deterministic reply + state transition. */
export function runtimeStep(
  doc: AgentConfigDocument, state: RuntimeState, text: string, language: Language, isFirst: boolean,
): RuntimeOutcome {
  const escalation = detectEscalation(doc, text);
  if (escalation) return { reply: fill(doc.escalation.handoffMessage[language], doc), state, escalate: escalation };

  const next: RuntimeState = { ...state, answers: { ...state.answers } };
  if (!next.serviceId) next.serviceId = detectService(doc, text);

  if (next.stage === "booking_time") {
    const at = parseDateTime(text);
    if (!at) return { reply: T.badTime[language], state: next };
    next.stage = "done";
    return { reply: T.booked[language], state: next, bookingAt: at, leadReady: true };
  }
  if (next.stage === "done") return { reply: fill(doc.closing[language], doc), state: next };

  const questions = flowQuestions(doc, next);
  // Record answer to the question we last asked (not on first message).
  if (!isFirst && next.step > 0 && questions[next.step - 1]) {
    const q = questions[next.step - 1];
    next.answers[q.id] = text;
    if (!next.serviceId) next.serviceId = detectService(doc, text);
  }
  const refreshed = flowQuestions(doc, next);
  const q = refreshed[next.step];
  const prefix = isFirst
    ? `${fill(doc.greeting[language], doc)} ${fill(doc.guardrails.disclosure[language], doc)} `
    : "";
  if (q) {
    next.step += 1;
    return { reply: prefix + fill(q.prompt[language], doc), state: next };
  }
  // Qualification complete -> lead + booking time capture.
  next.stage = "booking_time";
  const summary = serviceSummary(doc, next.serviceId, language);
  return {
    reply: `${prefix}${T.qualified[language]}${summary ? ` ${summary}.` : ""} ${T.askTime[language]}`,
    state: next, leadReady: true,
  };
}
export const RUNTIME_TEMPLATES = T;
