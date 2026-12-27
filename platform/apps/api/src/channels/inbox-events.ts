import { EventEmitter } from "node:events";
/** In-process inbox realtime bus. Single-instance dev/local; production
 *  Cloud Functions scale-out should bridge via Firestore/Pub/Sub (documented). */
export const inboxEvents = new EventEmitter();
export const emitInbox = (orgId: string, event: Record<string, unknown>) =>
  inboxEvents.emit("inbox", { orgId, ...event, at: new Date().toISOString() });
