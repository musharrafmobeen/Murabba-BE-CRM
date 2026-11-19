import {
  CanActivate,
  ExecutionContext,
  Injectable,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import type { Request } from 'express';
import { Repository } from 'typeorm';
import { AuthUser } from './auth-user.entity.js';

export type OptionalAuthRequest = Request & { user?: AuthUser };

/** Attaches `req.user` when a valid Bearer token is present; never blocks. */
@Injectable()
export class OptionalJwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    @InjectRepository(AuthUser)
    private readonly users: Repository<AuthUser>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<OptionalAuthRequest>();
    const header = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
    if (!token) return true;

    try {
      const payload = await this.jwt.verifyAsync<{
        sub: string;
        tokenVersion: number;
      }>(token);
      const user = await this.users.findOne({ where: { id: payload.sub } });
      if (user && user.tokenVersion === payload.tokenVersion) {
        req.user = user;
      }
    } catch {
      // Invalid/expired token → treat as guest for read endpoints.
    }
    return true;
  }
}
