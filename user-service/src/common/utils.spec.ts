import {
  generateOtp,
  generateUsername,
  hashOtp,
  isValidUsername,
  normalizePhone,
  otpMatches,
  toJawalyNumber,
} from './utils.js';

describe('utils', () => {
  it('normalizes phone spaces', () => {
    expect(normalizePhone('+966 512 34567')).toBe('+96651234567');
  });

  it('validates usernames', () => {
    expect(isValidUsername('Murabaa-1837')).toBe(true);
    expect(isValidUsername('Mu')).toBe(false);
    expect(isValidUsername('bad name')).toBe(false);
  });

  it('generates usernames in user-#### form', () => {
    const username = generateUsername();
    expect(username).toMatch(/^user-\d{4}$/);
    expect(isValidUsername(username)).toBe(true);
  });

  it('strips plus for 4Jawaly numbers', () => {
    expect(toJawalyNumber('+96651234567')).toBe('96651234567');
    expect(toJawalyNumber('+966 512 34567')).toBe('96651234567');
  });

  it('generates and verifies hashed OTPs', () => {
    const code = generateOtp();
    expect(code).toMatch(/^\d{6}$/);
    const hash = hashOtp(code, 'secret');
    expect(otpMatches(code, hash, 'secret')).toBe(true);
    expect(otpMatches('000000', hash, 'secret')).toBe(false);
  });
});
