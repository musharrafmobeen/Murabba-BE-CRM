import 'reflect-metadata';
import { validate } from './env.validation.js';

describe('env validation', () => {
  it('applies defaults for an empty env', () => {
    const env = validate({});
    expect(env.HTTP_PORT).toBe(3001);
    expect(env.DB_PORT).toBe(5432);
    expect(env.NODE_ENV).toBe('development');
    expect(env.ELASTICSEARCH_INDEX).toBe('metr_videos');
  });

  it('coerces numeric strings', () => {
    const env = validate({ HTTP_PORT: '4001', DB_PORT: '6543' });
    expect(env.HTTP_PORT).toBe(4001);
    expect(env.DB_PORT).toBe(6543);
  });

  it('rejects an invalid port and NODE_ENV', () => {
    expect(() => validate({ HTTP_PORT: '70000' })).toThrow(/HTTP_PORT/);
    expect(() => validate({ NODE_ENV: 'staging' })).toThrow(/NODE_ENV/);
  });
});
