import 'reflect-metadata';
import { validate } from './env.validation.js';

describe('env validation', () => {
  it('applies defaults for an empty env', () => {
    const env = validate({});
    expect(env.HTTP_PORT).toBe(3000);
    expect(env.DB_PORT).toBe(5432);
    expect(env.JWT_EXPIRES_IN_SECONDS).toBe(60 * 60 * 24 * 7);
    expect(env.CONTENT_SERVICE_URL).toBe('http://localhost:3001');
  });

  it('coerces numeric strings', () => {
    const env = validate({ HTTP_PORT: '4000', JWT_EXPIRES_IN_SECONDS: '60' });
    expect(env.HTTP_PORT).toBe(4000);
    expect(env.JWT_EXPIRES_IN_SECONDS).toBe(60);
  });

  it('rejects an invalid port and NODE_ENV', () => {
    expect(() => validate({ HTTP_PORT: '0' })).toThrow(/HTTP_PORT/);
    expect(() => validate({ NODE_ENV: 'staging' })).toThrow(/NODE_ENV/);
  });
});
