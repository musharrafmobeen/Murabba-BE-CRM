import { CITY_SEED } from './cities.seed.js';

describe('CITY_SEED', () => {
  it('has unique codes and bilingual names', () => {
    const codes = CITY_SEED.map((c) => c.code);
    expect(new Set(codes).size).toBe(codes.length);
    for (const c of CITY_SEED) {
      expect(c.code).toMatch(/^[A-Z_]+$/);
      expect(c.nameEn.trim()).toBeTruthy();
      expect(c.nameAr.trim()).toBeTruthy();
      expect(Array.isArray(c.aliases)).toBe(true);
    }
  });
});
