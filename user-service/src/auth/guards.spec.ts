import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AdminGuard } from '../admin/admin.guard.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';

function ctx(headers: Record<string, string>) {
  const req: { headers: Record<string, string>; user?: unknown } = { headers };
  return {
    req,
    context: { switchToHttp: () => ({ getRequest: () => req }) } as never,
  };
}

describe('AdminGuard', () => {
  const guard = (key?: string) => new AdminGuard({ get: () => key } as never);

  it('accepts x-admin-key or Bearer matching ADMIN_API_KEY', () => {
    expect(guard('k').canActivate(ctx({ 'x-admin-key': 'k' }).context)).toBe(true);
    expect(
      guard('k').canActivate(ctx({ authorization: 'Bearer k' }).context),
    ).toBe(true);
  });

  it('rejects wrong, missing, or unconfigured keys', () => {
    expect(() =>
      guard('k').canActivate(ctx({ 'x-admin-key': 'kk' }).context),
    ).toThrow(expect.objectContaining({ status: 401 }));
    expect(() => guard('k').canActivate(ctx({}).context)).toThrow();
    expect(() => guard(undefined).canActivate(ctx({}).context)).toThrow();
  });
});

describe('JwtAuthGuard', () => {
  const jwt = new JwtService({ secret: 'test-secret' });
  const active = { id: 'u1', tokenVersion: 1, status: 'ACTIVE' };
  const users = {
    findById: vi.fn(async (id: string) =>
      id === 'u1' ? active : id === 'gone' ? { ...active, id, status: 'INACTIVE' } : null,
    ),
    isActive: vi.fn((u: { status: string }) => u.status === 'ACTIVE'),
  };
  const guard = new JwtAuthGuard(jwt, users as never);
  const sign = (sub: string, tokenVersion = 1) =>
    jwt.signAsync({ sub, tokenVersion });

  it('attaches an active user with a matching tokenVersion', async () => {
    const { req, context } = ctx({ authorization: `Bearer ${await sign('u1')}` });
    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(req.user).toBe(active);
  });

  it('rejects missing, stale, inactive, unknown, or forged tokens', async () => {
    const forged = await new JwtService({ secret: 'x' }).signAsync({
      sub: 'u1',
      tokenVersion: 1,
    });
    const cases: Record<string, string>[] = [
      {},
      { authorization: 'Basic abc' },
      { authorization: `Bearer ${await sign('u1', 0)}` },
      { authorization: `Bearer ${await sign('gone')}` },
      { authorization: `Bearer ${await sign('ghost')}` },
      { authorization: `Bearer ${forged}` },
    ];
    for (const headers of cases) {
      await expect(guard.canActivate(ctx(headers).context)).rejects.toThrow(
        UnauthorizedException,
      );
    }
  });
});
