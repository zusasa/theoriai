import { createParamDecorator, ExecutionContext } from "@nestjs/common";
import type { AuthUser } from "@sheszo/contracts";
export const CurrentUser = createParamDecorator((_d: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user);
