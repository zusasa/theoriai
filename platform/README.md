# Sheszo Platform — Phase 1 Foundation
Locked stack: Firebase Auth + Firestore realtime + Cloud SQL PostgreSQL core + Cloud Run NestJS TypeScript modular monolith on Google Cloud. Pilot verticals: home service contractors, lawyers, yoga studios, dental practices.
## Layout
- `apps/api` NestJS API (`/v1/health`, `/v1/organizations`, locations, members, invitations) with Firebase ID-token guard, tenant membership checks, RBAC (owner/admin/staff/read_only).
- `apps/web` Next.js dashboard — Phase 2 roadmap (see its README for entry criteria).
- `packages/contracts` shared Zod schemas/types. `packages/database` Postgres migrations + RLS.
- `workers` execution workers — Phase 3 roadmap. `docker-compose.yml` local Postgres+Redis.
## Run locally
```bash
cp .env.example .env
docker compose up -d
psql "$MIGRATION_DATABASE_URL" -f packages/database/migrations/0001_foundation.sql
psql "$MIGRATION_DATABASE_URL" -f packages/database/migrations/0002_rls_enforcement.sql
psql "$MIGRATION_DATABASE_URL" -f packages/database/migrations/0003_invitation_accept.sql
npm install && npm run build && npm test
AUTH_DISABLED=true npm --workspace @sheszo/api start   # local dev auth bypass only
curl localhost:8080/v1/health && curl localhost:8080/v1/health/ready
```
## Deploy (Cloud Run)
```bash
gcloud builds submit --tag gcr.io/$GOOGLE_CLOUD_PROJECT/sheszo-api -f apps/api/Dockerfile .
gcloud run deploy sheszo-api --image gcr.io/$GOOGLE_CLOUD_PROJECT/sheszo-api --region us-east1 --set-env-vars NODE_ENV=production,FIREBASE_PROJECT_ID=sheszo --set-secrets DATABASE_URL=sheszo-database-url:latest
```
Cloud SQL: attach instance (`--add-cloudsql-instances`), secrets in Secret Manager, credentials via KMS in connector phase. Never set AUTH_DISABLED in production.
RLS: API `DATABASE_URL` must be a NON-OWNER login user granted role `sheszo_app` (migration 0002); run migrations as the owner via `MIGRATION_DATABASE_URL` (Cloud SQL Auth Proxy/job). Owner/superuser connections bypass the intended boundary — never use them for the API.
## Platform admins
`PLATFORM_ADMIN_EMAILS` allowlist (complete emails only, verified Firebase email claim required; `isPlatformAdmin`/`PlatformAdminGuard` in `apps/api/src/auth/platform-admin.ts`). Current: sheszo@gmail.com, zedzure@gmail.com, mcculloughkenya65@gmail.com.

## API (Phase 1)
Health/readiness, organizations, locations, members, invitations (create/list/revoke/accept with verified-email match), member roles (last-owner protected), platform-admin check `GET /v1/admin/me`. Config is validated at startup; invalid config fails fast.
