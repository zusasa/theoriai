# Sheszo TypeScript Backend Options (no Firebase Functions)

Core stays TypeScript (Node/Hono/Fastify or Workers fetch). Firebase Auth/Firestore can remain, or be replaced.

| Option | Best for | Strengths | Watch-outs |
|---|---|---|---|
| Google Cloud Run | Recommended production gateway | Full Node TS container, streaming MCP, long requests, Secret Manager/KMS, scales to zero, same Google Cloud as OAuth | GCP billing/IAM setup |
| Vercel Functions | Fastest with current Vercel site | Same repo/domain, TS API routes, easy deploys | Duration limits, background jobs need queue/cron, secrets/KMS external |
| Cloudflare Workers | Edge/global, low cost | Fast, TS, KV/D1/R2/Queues, Durable Objects for approvals/sessions | Not full Node; crypto/DB adapters differ |
| AWS Lambda + API Gateway | AWS shops | Mature KMS/Secrets Manager, queues | More moving parts, streaming constraints |
| Azure Functions | Microsoft-first future | Good TS, Key Vault | Less synergy with Google/Vercel |
| Fly.io / Render / Railway | Simple always-on Node service | Full control, WebSockets/streaming, easy Docker | Fixed monthly cost, you own scaling/uptime choices |
| Supabase Edge Functions + Postgres | Replace Firebase too | Auth+Postgres+RLS+storage in one, TS/Deno | Deno runtime, function limits |
| VPS/Docker (Hetzner etc.) | Max control/lowest fixed cost | Any TS stack, no platform limits | You own patching, backups, TLS, monitoring |

Database choices: Firestore (keep), Postgres (Neon/Supabase/RDS/Cloud SQL), D1, MongoDB Atlas.
Vault: Google KMS/Secret Manager, AWS KMS, Azure Key Vault, Cloudflare secrets, Doppler/1Password service accounts.
Queue: Cloud Tasks/PubSub, Upstash QStash/Redis, SQS, Cloudflare Queues.

Recommendation: Cloud Run (gateway) + Firestore or Postgres + Secret Manager/KMS + Cloud Tasks. Alternative fastest: Vercel Functions + Neon Postgres + Upstash.
