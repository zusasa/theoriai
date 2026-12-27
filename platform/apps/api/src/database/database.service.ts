import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { Pool, PoolClient } from "pg";
/**
 * RLS contract (migration 0002): API connects as NON-OWNER app role.
 * Every request runs in one transaction that sets, in order:
 *  app.current_firebase_uid -> app.current_user_id -> (membership check in code)
 *  -> app.current_organization_id + app.membership_verified=true.
 * Settings are transaction-local (set_config is_local=true), so pooled
 * connections never leak tenant context between requests.
 */
@Injectable() export class DatabaseService implements OnModuleDestroy {
  readonly pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 10, idleTimeoutMillis: 30000, connectionTimeoutMillis: 5000, statement_timeout: 15000 });
  async ping(): Promise<boolean> { const c = await this.pool.connect(); try { await c.query("SELECT 1"); return true; } finally { c.release(); } }
  async tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
    const c = await this.pool.connect();
    try { await c.query("BEGIN"); const r = await fn(c); await c.query("COMMIT"); return r; }
    catch (e) { await c.query("ROLLBACK"); throw e; } finally { c.release(); }
  }
  async setFirebaseUid(c: PoolClient, firebaseUid: string) {
    await c.query("SELECT set_config('app.current_firebase_uid',$1,true)", [firebaseUid]);
  }
  async setUser(c: PoolClient, userId: string) {
    await c.query("SELECT set_config('app.current_user_id',$1,true)", [userId]);
  }
  /** Set tenant context. membershipVerified must be true only after code membership check passes (or for a brand-new org being created by this user). */
  async setTenant(c: PoolClient, organizationId: string, userId: string, membershipVerified = false) {
    await c.query(
      "SELECT set_config('app.current_organization_id',$1,true), set_config('app.current_user_id',$2,true), set_config('app.membership_verified',$3,true)",
      [organizationId, userId, membershipVerified ? "true" : "false"]);
  }
  onModuleDestroy() { return this.pool.end(); }
}
