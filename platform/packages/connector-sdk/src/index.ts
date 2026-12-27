/**
 * Connector adapter contracts (Phase 3). KEY RULE: the agent never connects
 * directly to Gmail/Stripe/Calendar/CRM. The agent requests an action from
 * the backend Permission & Execution Engine, which checks authorization and
 * approval, retrieves credentials securely, executes the connector adapter,
 * and records the result. Adapters implement this interface and run only in
 * isolated connector-worker processes, never in the API/agent process.
 */
export type PermissionLevel = "read" | "write" | "destructive" | "financial";
export interface ConnectorToolDefinition {
  name: string; description: string; permissionLevel: PermissionLevel;
  approvalDefault: "auto" | "approval_required";
  inputSchema: Record<string, unknown>; outputSchema: Record<string, unknown>;
}
export interface ConnectorDefinition {
  provider: string; displayName: string; version: string;
  authType: "oauth2" | "api_key" | "webhook";
  scopes: string[]; tools: ConnectorToolDefinition[];
}
export interface ExecutionRequest {
  organizationId: string; connectionId: string; toolName: string;
  input: Record<string, unknown>; idempotencyKey: string;
}
export interface ExecutionResult {
  ok: boolean; output?: Record<string, unknown>;
  errorCode?: string; errorMessage?: string; providerRequestId?: string;
}
/** Implemented per provider in Phase 3; credentials are injected by the engine, never read by adapters from env/DB directly. */
export interface ConnectorAdapter {
  readonly definition: ConnectorDefinition;
  execute(request: ExecutionRequest, credentials: Readonly<Record<string, string>>): Promise<ExecutionResult>;
}

export * from "./types.js";
export * from "./catalog.js";
export * from "./registry.js";
