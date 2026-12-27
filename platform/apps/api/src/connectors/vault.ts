import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { ServiceUnavailableException } from "@nestjs/common";
import { loadConfig, parseVaultKey } from "../config/env";

/**
 * Credential vault: AES-256-GCM envelope encryption.
 * Plaintext credentials exist only in memory inside the execution engine,
 * bound to one connection via AAD (organizationId:connectionId), so an
 * envelope copied to another tenant/connection row will not decrypt.
 * Production: key material comes from Secret Manager and data keys are
 * wrapped by Cloud KMS in the connector-worker; key rotation bumps
 * CREDENTIAL_KEY_VERSION and re-encrypts on next credential write.
 * Plaintext is never returned by any API endpoint.
 */
export interface CredentialEnvelope {
  ciphertext: string; iv: string; tag: string; keyVersion: number; algorithm: "aes-256-gcm";
}
export class CredentialVault {
  private readonly key: Buffer | null;
  readonly keyVersion: number;
  constructor(env: NodeJS.ProcessEnv = process.env) {
    const config = loadConfig(env);
    this.key = parseVaultKey(config.credentialEncryptionKey);
    this.keyVersion = config.credentialKeyVersion;
  }
  get configured(): boolean { return this.key !== null; }
  private requireKey(): Buffer {
    if (!this.key) throw new ServiceUnavailableException(
      "Credential vault is not configured: set CREDENTIAL_ENCRYPTION_KEY (32-byte base64/hex; Secret Manager in production)");
    return this.key;
  }
  encrypt(plaintext: string, organizationId: string, connectionId: string): CredentialEnvelope {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.requireKey(), iv);
    cipher.setAAD(Buffer.from(`${organizationId}:${connectionId}`));
    const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
    return {
      ciphertext: ciphertext.toString("base64"), iv: iv.toString("base64"),
      tag: cipher.getAuthTag().toString("base64"), keyVersion: this.keyVersion,
      algorithm: "aes-256-gcm",
    };
  }
  decrypt(envelope: CredentialEnvelope, organizationId: string, connectionId: string): string {
    if (envelope.algorithm !== "aes-256-gcm") throw new Error(`Unsupported credential algorithm ${envelope.algorithm}`);
    const decipher = createDecipheriv("aes-256-gcm", this.requireKey(), Buffer.from(envelope.iv, "base64"));
    decipher.setAAD(Buffer.from(`${organizationId}:${connectionId}`));
    decipher.setAuthTag(Buffer.from(envelope.tag, "base64"));
    return Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, "base64")), decipher.final(),
    ]).toString("utf8");
  }
}
