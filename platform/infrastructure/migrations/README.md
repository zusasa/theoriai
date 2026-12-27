# Migrations
Canonical migrations live in `packages/database/migrations/` (0001 foundation, 0002 RLS enforcement, 0003 invitation accept, 0004 agent configuration + location assignments), applied in order as owner via `MIGRATION_DATABASE_URL`. Raw SQL is kept deliberately for RLS control (see STRUCTURE.md stack reconciliation: Prisma evaluated, not adopted).
