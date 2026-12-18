import { ErrorCode } from '../common/errors.js';
import {
  PROPERTY_TYPE_OPTIONS,
  SQFT_TO_SQM,
  areaToSqm,
  filterCatalog,
  hasOptionalFilters,
  parseAreaBound,
  parseAreaUnit,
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

  it('requires purpose when type, price, or area filters are set', () => {
    expect(hasOptionalFilters({})).toBe(false);
    expect(hasOptionalFilters({ cityId: 'c1' })).toBe(false);
    expect(hasOptionalFilters({ minPrice: '1' })).toBe(true);
    expect(hasOptionalFilters({ minArea: '80' })).toBe(true);
    expect(requirePurposeIfFiltering({})).toBeUndefined();
    expect(requirePurposeIfFiltering({ cityId: 'c1' })).toBeUndefined();
    expect(
      requirePurposeIfFiltering({ purpose: 'rent', type: 'villa' }),
    ).toBe('RENT');
    rejectsWith(
      () => requirePurposeIfFiltering({ type: 'villa' }),
      ErrorCode.FILTER_PURPOSE_REQUIRED,
    );
    rejectsWith(
      () => requirePurposeIfFiltering({ minArea: '50' }),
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

  it('parses area bounds and converts SQFT to SQM', () => {
    expect(parseAreaUnit(undefined)).toBe('SQM');
    expect(parseAreaUnit('sqft')).toBe('SQFT');
    expect(parseAreaBound('120')).toBe(120);
    expect(areaToSqm(100, 'SQFT')).toBeCloseTo(100 * SQFT_TO_SQM);
    rejectsWith(() => parseAreaUnit('acre'), ErrorCode.FILTER_AREA_UNIT_INVALID);
    rejectsWith(() => parseAreaBound('-2'), ErrorCode.FILTER_AREA_INVALID);
  });
});
