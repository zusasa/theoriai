/**
 * Workflow engine contracts (Phase 5): follow-ups, reminders, missed-call
 * text-backs, review requests. Runs on Redis + BullMQ in workflow-worker;
 * every run recorded with inputs, actions, outcome. Consent/opt-out and
 * quiet hours are enforced before any outbound message action is requested
 * from the Permission & Execution Engine.
 */
export type WorkflowTrigger =
  | "new_inquiry" | "missed_call" | "booking_created" | "booking_no_show"
  | "payment_failed" | "review_received" | "schedule";
export type WorkflowAction =
  | { kind: "send_message"; templateId: string }
  | { kind: "request_tool"; toolName: string; input: Record<string, unknown> }
  | { kind: "escalate"; reason: string }
  | { kind: "notify_team"; role: "owner" | "admin" | "staff" };
export interface WorkflowDefinition {
  id: string; organizationId: string; locationId?: string;
  trigger: WorkflowTrigger; actions: WorkflowAction[];
  maxAttempts: number; quietHoursStart: string; quietHoursEnd: string; enabled: boolean;
}
/** True when local HH:MM falls inside [start, end), handling overnight windows. */
export function inQuietHours(nowHHMM: string, start: string, end: string): boolean {
  if (start === end) return false;
  return start < end ? nowHHMM >= start && nowHHMM < end : nowHHMM >= start || nowHHMM < end;
}
