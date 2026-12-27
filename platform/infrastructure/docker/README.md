# Docker
Canonical local stack stays at platform root (`docker-compose.yml`: Postgres 16 + Redis 7, `docker/init-app-role.sql`) so verified Phase 1/2 commands do not move. API image: `apps/api/Dockerfile`. New worker images land here when those apps are built.
