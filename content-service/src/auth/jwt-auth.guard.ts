import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import type { Request } from 'express';
import { Repository } from 'typeorm';
import { AuthUser } from './auth-user.entity.js';

export type AuthRequest = Request & { user: AuthUser };

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: JwtService,
    @InjectRepository(AuthUser)
    private readonly users: Repository<AuthUser>,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthRequest>();
    const header = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
    if (!token) {
      throw new UnauthorizedException();
    }

    try {
      const payload = await this.jwt.verifyAsync<{
        sub: string;
        tokenVersion: number;
      }>(token);
      const user = await this.users.findOne({ where: { id: payload.sub } });
      if (!user || user.tokenVersion !== payload.tokenVersion) {
        throw new UnauthorizedException();
      }
      req.user = user;
      return true;
    } catch {
      throw new UnauthorizedException();
    }
  }
}
