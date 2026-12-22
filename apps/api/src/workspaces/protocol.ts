import {
  HttpException,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { sharedProtocol } from "@mise/validation";
import type { AuthenticatedRequest } from "../auth/auth.module.js";

export class ProtocolGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    // Node and the gateway join repeated custom headers with commas.
    if (req.headers["x-mise-sync"] !== String(sharedProtocol))
      throw new HttpException("Actualización requerida", 426);
    return true;
  }
}
