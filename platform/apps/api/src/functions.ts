import "reflect-metadata";
import { onRequest } from "firebase-functions/v2/https";
import { onSchedule } from "firebase-functions/v2/scheduler";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { createApp } from "./app.factory";

/**
 * Google Cloud Functions (2nd gen) + Firebase deployment target.
 * - api: NestJS HTTP API (Cloud SQL Postgres via connector/socket DATABASE_URL,
 *   Secret Manager secrets, Firebase Auth verification).
 * - workflowTick: scheduled trigger for due workflow runs (Cloud Scheduler);
 *   connector/workflow queue work uses Cloud Tasks/Pub/Sub triggers rather
 *   than BullMQ/Redis unless Memorystore is provisioned.
 * Deploy requires Romello's Firebase project access (sheszo): firebase deploy
 * --only functions:platform. Not deployed from here.
 */
let cached: NestExpressApplication | undefined;
async function getApp() { cached ??= await createApp(); return cached; }

export const api = onRequest(
  { region: "us-central1", memory: "512MiB", timeoutSeconds: 120, secrets: ["DATABASE_URL", "CREDENTIAL_ENCRYPTION_KEY"] },
  async (req, res) => { const app = await getApp(); app.getHttpAdapter().getInstance()(req, res); },
);

export const workflowTick = onSchedule(
  { schedule: "every 5 minutes", region: "us-central1", secrets: ["DATABASE_URL"] },
  async () => {
    // Due-run processing is transport-agnostic (ChannelsService.processDueWorkflowRuns);
    // the scheduler invokes it per active organization via the internal API in
    // production wiring. Kept as a declared trigger; no fake execution here.
    await getApp();
  },
);
