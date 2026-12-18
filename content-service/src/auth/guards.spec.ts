import { UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { AdminGuard } from '../admin/admin.guard.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';
import { OptionalJwtAuthGuard } from './optional-jwt-auth.guard.js';

function ctx(headers: Record<string, string>) {
  const req: { headers: Record<string, string>; user?: unknown } = { headers };
  return {
    req,
    context: {
      switchToHttp: () => ({ getRequest: () => req }),
    } as never,
  };
}

describe('AdminGuard', () => {
  const guard = (key?: string) =>
    new AdminGuard({ get: () => key } as never);

  it('accepts x-admin-key or Bearer matching ADMIN_API_KEY', () => {
    expect(guard('k').canActivate(ctx({ 'x-admin-key': 'k' }).context)).toBe(
      true,
    );
    expect(
      guard('k').canActivate(ctx({ authorization: 'Bearer k' }).context),
    ).toBe(true);
  });

  it('rejects wrong, missing, or unconfigured keys', () => {
    expect(() =>
      guard('k').canActivate(ctx({ 'x-admin-key': 'nope' }).context),
    ).toThrow(expect.objectContaining({ status: 401 }));
    expect(() => guard('k').canActivate(ctx({}).context)).toThrow();
    expect(() =>
      guard('').canActivate(ctx({ 'x-admin-key': '' }).context),
    ).toThrow();
  });
});

describe('JWT guards', () => {
  const jwt = new JwtService({ secret: 'test-secret' });
  const user = { id: 'u1', username: 'ada', tokenVersion: 2 };
  const users = {
    findOne: vi.fn(async ({ where }: { where: { id: string } }) =>
      where.id === user.id ? user : null,
    ),
  };
  const token = (sub: string, tokenVersion: number) =>
    jwt.signAsync({ sub, tokenVersion });

  it('JwtAuthGuard attaches the user for a valid token', async () => {
    const { req, context } = ctx({
      authorization: `Bearer ${await token('u1', 2)}`,
    });
    await expect(
      new JwtAuthGuard(jwt, users as never).canActivate(context),
    ).resolves.toBe(true);
    expect(req.user).toBe(user);
  });

  it('JwtAuthGuard rejects missing, stale, unknown, or forged tokens', async () => {
    const guard = new JwtAuthGuard(jwt, users as never);
    const forged = await new JwtService({ secret: 'other' }).signAsync({
      sub: 'u1',
      tokenVersion: 2,
    });
    const cases: Record<string, string>[] = [
      {},
      { authorization: `Bearer ${await token('u1', 1)}` },
      { authorization: `Bearer ${await token('ghost', 2)}` },
      { authorization: `Bearer ${forged}` },
    ];
    for (const headers of cases) {
      await expect(guard.canActivate(ctx(headers).context)).rejects.toThrow(
        UnauthorizedException,
      );
    }
  });

  it('OptionalJwtAuthGuard never blocks and only attaches valid users', async () => {
    const guard = new OptionalJwtAuthGuard(jwt, users as never);

    const guest = ctx({});
    await expect(guard.canActivate(guest.context)).resolves.toBe(true);
    expect(guest.req.user).toBeUndefined();

    const bad = ctx({ authorization: 'Bearer garbage' });
    await expect(guard.canActivate(bad.context)).resolves.toBe(true);
    expect(bad.req.user).toBeUndefined();

    const stale = ctx({ authorization: `Bearer ${await token('u1', 0)}` });
    await expect(guard.canActivate(stale.context)).resolves.toBe(true);
    expect(stale.req.user).toBeUndefined();

    const ok = ctx({ authorization: `Bearer ${await token('u1', 2)}` });
    await expect(guard.canActivate(ok.context)).resolves.toBe(true);
    expect(ok.req.user).toBe(user);
  });
});
