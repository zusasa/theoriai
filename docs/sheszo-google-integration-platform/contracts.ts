// SHESZO Unified Tool Execution Gateway — reference contracts (technology-independent)
export type RiskClass = "read" | "write" | "send" | "destructive" | "admin";
export interface ToolDefinition {
  id: string; version: string; provider: "google" | string; service: string;
  title: string; description: string;
  inputSchema: Record<string, unknown>; outputSchema: Record<string, unknown>;
  requiredScopes: string[]; risk: RiskClass;
  approval: "none" | "policy" | "always"; idempotent: boolean;
  timeoutMs: number; rateLimit: { limit: number; windowSeconds: number };
}
export interface ExecutionRequest {
  executionId: string; workspaceId: string; userId: string; connectionId: string;
  actor: { kind: "user" | "agent" | "mcp_client"; id: string };
  toolId: string; toolVersion: string; arguments: Record<string, unknown>;
  idempotencyKey: string; approvalId?: string;
  provenance?: { source: string; taint?: string[] }[];
}
export interface ToolResult<T = unknown> {
  executionId: string; status: "succeeded" | "failed" | "pending_approval" | "denied";
  data?: T; citations?: { provider: string; resourceId: string; url?: string }[];
  warnings?: string[];
  error?: { code: string; message: string; retryable: boolean };
  providerRequestId?: string; startedAt: string; finishedAt?: string;
}
export interface CredentialVault {
  put(connectionId: string, secret: string): Promise<{ vaultRef: string; keyId: string }>;
  get(vaultRef: string): Promise<string>; // server-side only
  revoke(vaultRef: string): Promise<void>;
}
export interface ToolGateway {
  listTools(actor: ExecutionRequest["actor"], connectionId: string): Promise<ToolDefinition[]>;
  execute(request: ExecutionRequest): Promise<ToolResult>;
}
