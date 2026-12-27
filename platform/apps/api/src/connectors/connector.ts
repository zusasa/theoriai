import { GoogleAdapter, type AdapterResult, type GoogleCredentials } from "./google-adapter";

/**
 * Connector framework (mirror of @sheszo/connector-sdk types; kept local to
 * the API until the connector-worker package becomes the runtime home).
 * Every provider implements the same Connector interface; the registry
 * resolves provider -> Connector. Credentials are injected via getClient
 * from the secure connection service (vault) — connectors never read
 * env/DB secrets themselves.
 *
 * Tool naming: DB/grants keep google_calendar.* / gmail.* (Phase 3).
 * Authoring aliases map: calendar.check_availability -> google_calendar.list_events,
 * calendar.create_event -> google_calendar.create_event.
 */
export type ConnectorPermission = "READ" | "WRITE" | "FINANCIAL" | "DESTRUCTIVE";
export interface ConnectorContext {
  organizationId: string; businessId: string; locationId?: string; connectionId: string;
}
export interface ConnectorToolDefinition {
  name: string; description: string; permission: ConnectorPermission;
  inputSchema: Record<string, unknown>;
}
export interface ConnectorResult<T = Record<string, unknown>> {
  success: boolean; data?: T;
  error?: { code: string; message: string; retryable: boolean };
}
export interface Connector {
  provider: string; displayName: string;
  getTools(): ConnectorToolDefinition[];
  execute(toolName: string, input: unknown, context: ConnectorContext): Promise<ConnectorResult>;
}
export const TOOL_ALIASES: Record<string, string> = {
  "calendar.check_availability": "google_calendar.list_events",
  "calendar.create_event": "google_calendar.create_event",
};
export const unknownTool = (provider: string, toolName: string): ConnectorResult => ({
  success: false,
  error: { code: "UNKNOWN_TOOL", message: `Connector ${provider} has no tool ${toolName}`, retryable: false },
});
const toResult = (r: AdapterResult): ConnectorResult => r.ok
  ? { success: true, data: r.output }
  : { success: false, error: { code: (r.errorCode ?? "adapter_error").toUpperCase(), message: r.errorMessage ?? "Adapter failed", retryable: (r.errorCode ?? "").startsWith("provider_http_5") } };

/** Client injected from the secure connection service (vault-decrypted). */
export type GoogleClient = { execute(toolName: string, input: unknown): Promise<AdapterResult> };
export type GetGoogleClient = (context: ConnectorContext) => Promise<GoogleClient>;

export class GoogleCalendarConnector implements Connector {
  provider = "google_calendar"; displayName = "Google Calendar";
  constructor(private getClient: GetGoogleClient) {}
  getTools(): ConnectorToolDefinition[] {
    return [
      { name: "google_calendar.list_events", description: "Check availability / list events in a time range (alias calendar.check_availability).",
        permission: "READ",
        inputSchema: { type: "object", required: ["timeMin", "timeMax"], properties: {
          calendarId: { type: "string", default: "primary" },
          timeMin: { type: "string", format: "date-time" }, timeMax: { type: "string", format: "date-time" },
          maxResults: { type: "integer", minimum: 1, maximum: 250, default: 50 } } } },
      { name: "google_calendar.create_event", description: "Create a calendar event (alias calendar.create_event).",
        permission: "WRITE",
        inputSchema: { type: "object", required: ["summary", "start", "end"], properties: {
          calendarId: { type: "string", default: "primary" }, summary: { type: "string" },
          description: { type: "string" }, location: { type: "string" },
          start: { type: "object", required: ["dateTime"] }, end: { type: "object", required: ["dateTime"] },
          attendees: { type: "array", items: { type: "string", format: "email" } } } } },
    ];
  }
  async execute(toolName: string, input: unknown, context: ConnectorContext): Promise<ConnectorResult> {
    const name = TOOL_ALIASES[toolName] ?? toolName;
    if (!this.getTools().some((t) => t.name === name)) return unknownTool(this.provider, toolName);
    const client = await this.getClient(context);
    return toResult(await client.execute(name, input));
  }
}

export class GmailConnector implements Connector {
  provider = "gmail"; displayName = "Gmail";
  constructor(private getClient: GetGoogleClient) {}
  getTools(): ConnectorToolDefinition[] {
    return [
      { name: "gmail.search_messages", description: "Search messages.", permission: "READ",
        inputSchema: { type: "object", required: ["query"], properties: {
          query: { type: "string" }, maxResults: { type: "integer", minimum: 1, maximum: 100, default: 20 } } } },
      { name: "gmail.send_message", description: "Send a message.", permission: "WRITE",
        inputSchema: { type: "object", required: ["to", "subject", "body"], properties: {
          to: { type: "array", items: { type: "string", format: "email" } },
          cc: { type: "array", items: { type: "string", format: "email" } },
          subject: { type: "string" }, body: { type: "string" } } } },
    ];
  }
  async execute(toolName: string, input: unknown, context: ConnectorContext): Promise<ConnectorResult> {
    if (!this.getTools().some((t) => t.name === toolName)) return unknownTool(this.provider, toolName);
    const client = await this.getClient(context);
    return toResult(await client.execute(toolName, input));
  }
}

/** Registry: provider (or tool prefix) -> Connector. */
export class ConnectorRegistry {
  private byProvider = new Map<string, Connector>();
  register(connector: Connector) {
    if (this.byProvider.has(connector.provider)) throw new Error(`Connector already registered: ${connector.provider}`);
    this.byProvider.set(connector.provider, connector); return this;
  }
  get(provider: string): Connector {
    const c = this.byProvider.get(provider);
    if (!c) throw new Error(`Unknown connector provider: ${provider}`);
    return c;
  }
  listCatalog() { return this.list().map((c) => ({ provider: c.provider, displayName: c.displayName, tools: c.getTools() })); }
  resolve(providerOrTool: string): Connector | undefined {
    return this.byProvider.get(providerOrTool)
      ?? this.byProvider.get(providerOrTool.split(".")[0])
      ?? [...this.byProvider.values()].find((c) => c.getTools().some((t) => t.name === (TOOL_ALIASES[providerOrTool] ?? providerOrTool)));
  }
  list(): Connector[] { return [...this.byProvider.values()]; }
}

/** Build the Google registry with vault-injected client resolution. */
export function googleRegistry(adapter: GoogleAdapter, resolveCredentials: (context: ConnectorContext) => Promise<GoogleCredentials>): ConnectorRegistry {
  const getClient: GetGoogleClient = async (context) => {
    const creds = await resolveCredentials(context);
    return { execute: (toolName, input) => adapter.execute(toolName, input, creds) };
  };
  return new ConnectorRegistry()
    .register(new GoogleCalendarConnector(getClient))
    .register(new GmailConnector(getClient));
}
