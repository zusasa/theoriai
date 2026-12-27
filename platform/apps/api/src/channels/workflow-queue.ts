/**
 * Workflow transport: BullMQ when REDIS_URL is set (Memorystore in GCP),
 * otherwise Cloud Tasks/Scheduler functions or API process-due calls drive
 * the same transport-agnostic runner. No fake queue in production paths.
 */
export async function enqueueWorkflowRun(orgId: string, runId: string, delayMs: number): Promise<"bullmq" | "db-poll"> {
  if (!process.env.REDIS_URL) return "db-poll";
  const { Queue } = await import("bullmq");
  const queue = new Queue("sheszo-workflows", { connection: { url: process.env.REDIS_URL } as never });
  await queue.add("run", { orgId, runId }, { delay: Math.max(0, delayMs), attempts: 3, backoff: { type: "exponential", delay: 60000 } });
  await queue.close();
  return "bullmq";
}
