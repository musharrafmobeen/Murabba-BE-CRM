import { ErrorCode } from '../common/errors.js';
import {
  PROPERTY_TYPE_OPTIONS,
  filterCatalog,
  hasOptionalFilters,
  parsePriceBound,
  parsePurpose,
  purposeFromAdType,
  requirePurposeIfFiltering,
} from './timeline.filters.js';

const rejectsWith = (fn: () => unknown, code: string) =>
  expect(fn).toThrow(
    expect.objectContaining({ response: expect.objectContaining({ error: code }) }),
  );

describe('timeline filters', () => {
  it('catalog lists both purposes and every property type with labels', () => {
    const cat = filterCatalog();
    expect(cat.purposes.map((p) => p.value)).toEqual(['RENT', 'BUY']);
    expect(cat.propertyTypes.map((t) => t.value)).toEqual([
      ...PROPERTY_TYPE_OPTIONS,
    ]);
    for (const t of cat.propertyTypes) {
      expect(t.label.en).toBeTruthy();
      expect(t.label.ar).toBeTruthy();
    }
  });

  it('parsePurpose accepts RENT/BUY and sale aliases', () => {
    expect(parsePurpose(undefined)).toBeUndefined();
    expect(parsePurpose('  ')).toBeUndefined();
    expect(parsePurpose('rent')).toBe('RENT');
    expect(parsePurpose('Buy')).toBe('BUY');
    expect(parsePurpose('sale')).toBe('BUY');
    expect(parsePurpose('SELL')).toBe('BUY');
    rejectsWith(() => parsePurpose('lease'), ErrorCode.FILTER_PURPOSE_INVALID);
  });

  it('purposeFromAdType maps stored adType values', () => {
    expect(purposeFromAdType('For_Rent')).toBe('RENT');
    expect(purposeFromAdType(' sale ')).toBe('BUY');
    expect(purposeFromAdType('auction')).toBeNull();
    expect(purposeFromAdType(null)).toBeNull();
  });

  it('requires purpose when optional filters are set', () => {
    expect(hasOptionalFilters({})).toBe(false);
    expect(hasOptionalFilters({ minPrice: '1' })).toBe(true);
    expect(requirePurposeIfFiltering({})).toBeUndefined();
    expect(
      requirePurposeIfFiltering({ purpose: 'rent', type: 'villa' }),
    ).toBe('RENT');
    rejectsWith(
      () => requirePurposeIfFiltering({ cityId: 'c1' }),
      ErrorCode.FILTER_PURPOSE_REQUIRED,
    );
  });

  it('parsePriceBound accepts non-negative numbers only', () => {
    expect(parsePriceBound(undefined)).toBeUndefined();
    expect(parsePriceBound('')).toBeUndefined();
    expect(parsePriceBound('0')).toBe(0);
    expect(parsePriceBound('1500.5')).toBe(1500.5);
    rejectsWith(() => parsePriceBound('-1'), ErrorCode.FILTER_PRICE_INVALID);
    rejectsWith(() => parsePriceBound('abc'), ErrorCode.FILTER_PRICE_INVALID);
  });
});
