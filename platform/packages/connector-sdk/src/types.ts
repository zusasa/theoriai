/**
 * Connector framework concepts — distinct by design:
 *  Connector  = provider integration code (this interface)
 *  Connection = one business's authorized account with a provider (DB row,
 *               vaulted credentials, connect-once/reuse across agents)
 *  Tool       = one callable action a connector exposes
 *  Permission = grant level authorizing an agent/location to use a tool
 * The agent never executes connectors directly; the Permission & Execution
 * Engine checks grant+level+approval, injects credentials, records result.
 */
export type ConnectorPermission = "READ" | "WRITE" | "FINANCIAL" | "DESTRUCTIVE";
/** DB/contracts store lowercase levels; map at the boundary. */
export const PERMISSION_TO_DB = { READ: "read", WRITE: "write", FINANCIAL: "financial", DESTRUCTIVE: "destructive" } as const;
export const PERMISSION_FROM_DB = { read: "READ", write: "WRITE", financial: "FINANCIAL", destructive: "DESTRUCTIVE" } as const;

export interface ConnectorContext {
  organizationId: string;
  businessId: string;
  locationId?: string;
  connectionId: string;
}
export interface ConnectorToolDefinition {
  name: string;
  description: string;
  permission: ConnectorPermission;
  inputSchema: Record<string, unknown>;
}
export interface ConnectorResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: { code: string; message: string; retryable: boolean };
}
export interface Connector {
  provider: string;
  displayName: string;
  getTools(): ConnectorToolDefinition[];
  execute(toolName: string, input: unknown, context: ConnectorContext): Promise<ConnectorResult>;
}
