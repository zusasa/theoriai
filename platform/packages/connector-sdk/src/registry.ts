import type { Connector } from "./types.js";

/** Provider -> Connector registry. Duplicate registration and unknown
 *  lookup are programming errors and throw; tool-level unknowns return
 *  ConnectorResult UNKNOWN_TOOL from the connector itself. */
export class ConnectorRegistry {
  private connectors = new Map<string, Connector>();
  register(connector: Connector): void {
    if (this.connectors.has(connector.provider))
      throw new Error(`Connector already registered: ${connector.provider}`);
    this.connectors.set(connector.provider, connector);
  }
  get(provider: string): Connector {
    const connector = this.connectors.get(provider);
    if (!connector) throw new Error(`Unknown connector provider: ${provider}`);
    return connector;
  }
  list(): { provider: string; displayName: string; tools: ReturnType<Connector["getTools"]> }[] {
    return [...this.connectors.values()].map((c) => ({
      provider: c.provider, displayName: c.displayName, tools: c.getTools(),
    }));
  }
}
