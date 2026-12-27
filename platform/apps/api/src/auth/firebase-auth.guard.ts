import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from "@nestjs/common";
import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
@Injectable() export class FirebaseAuthGuard implements CanActivate {
  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    if (process.env.AUTH_DISABLED === "true" && process.env.NODE_ENV !== "production") {
      req.user = { uid: req.headers["x-dev-user-id"] ?? "dev-user", email: req.headers["x-dev-email"] ?? "dev@sheszo.local", emailVerified: req.headers["x-dev-email-verified"] !== "false" };
      return true;
    }
    const header = String(req.headers.authorization ?? "");
    if (!header.startsWith("Bearer ")) throw new UnauthorizedException("Missing bearer token");
    if (!getApps().length) initializeApp({ projectId: process.env.FIREBASE_PROJECT_ID });
    try {
      const decoded = await getAuth().verifyIdToken(header.slice(7));
      req.user = { uid: decoded.uid, email: decoded.email, emailVerified: decoded.email_verified === true, name: decoded.name };
      return true;
    } catch { throw new UnauthorizedException("Invalid Firebase ID token"); }
  }
}
