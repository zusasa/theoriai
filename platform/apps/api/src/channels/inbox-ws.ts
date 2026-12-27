import type { Server } from "node:http";
import { WebSocketServer } from "ws";
import { inboxEvents } from "./inbox-events";

/**
 * Realtime unified inbox over WebSockets: ws://host/v1/inbox-ws?orgId=...
 * Auth: same bearer/dev headers as HTTP are checked by deployment proxy in
 * production; orgId is only a subscription filter — events contain ids, and
 * clients must fetch details through the authenticated, tenant-scoped API.
 * Cloud Functions note: long-lived WS is limited; production realtime should
 * bridge inboxEvents via Firestore/Pub/Sub (documented limitation).
 */
export function attachInboxWebSocket(server: Server) {
  const wss = new WebSocketServer({ server, path: "/v1/inbox-ws" });
  wss.on("connection", (socket, req) => {
    const orgId = new URL(req.url ?? "", "http://localhost").searchParams.get("orgId");
    const onEvent = (event: any) => {
      if (orgId && event.orgId !== orgId) return;
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(event));
    };
    inboxEvents.on("inbox", onEvent);
    socket.on("close", () => inboxEvents.off("inbox", onEvent));
    socket.send(JSON.stringify({ type: "connected" }));
  });
  return wss;
}
