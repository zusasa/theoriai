# Sheszo Integration Gateway (MVP scaffold)

Unified Tool Execution Gateway core: registry, policy/approval, audit, rate limiting, structured results. Provider adapters (Google first) plug in behind this core; internal agents and external MCP clients share it. No credentials in code/browser; OAuth token exchange + vault are server adapters to wire at deploy.

Run tests: `node --test gateway/test/`
