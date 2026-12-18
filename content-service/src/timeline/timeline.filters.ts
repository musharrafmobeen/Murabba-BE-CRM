import { HttpStatus } from '@nestjs/common';
import { AppError, ErrorCode, getCopy } from '../common/errors.js';

export type Purpose = 'RENT' | 'BUY';

/** Stored post.adType values that map to each purpose. */
export const PURPOSE_AD_TYPES: Record<Purpose, string[]> = {
  RENT: ['rent', 'for_rent', 'for-rent'],
  BUY: ['sale', 'buy', 'sell', 'for_sale', 'for-sale'],
};

export const PROPERTY_TYPE_OPTIONS = [
  'apartment',
  'villa',
  'studio',
  'land',
  'commercial',
] as const;

export function filterCatalog() {
  return {
    purposes: [
      {
        value: 'RENT' as const,
        label: getCopy('FILTER_PURPOSE_RENT'),
      },
      {
        value: 'BUY' as const,
        label: getCopy('FILTER_PURPOSE_BUY'),
      },
    ],
    propertyTypes: PROPERTY_TYPE_OPTIONS.map((value) => ({
      value,
      label: getCopy(
        `FILTER_TYPE_${value.toUpperCase()}` as
          | 'FILTER_TYPE_APARTMENT'
          | 'FILTER_TYPE_VILLA'
          | 'FILTER_TYPE_STUDIO'
          | 'FILTER_TYPE_LAND'
          | 'FILTER_TYPE_COMMERCIAL',
      ),
    })),
    areaUnits: [
      { value: 'SQM' as const, label: { en: 'sqm', ar: 'م²' } },
      { value: 'SQFT' as const, label: { en: 'sqft', ar: 'قدم²' } },
    ],
    rules: {
      purposeRequiredWhenFiltering: true,
      cityIdAllowedWithoutPurpose: true,
      persistence: 'client',
    },
  };
}

/** Inverse of PURPOSE_AD_TYPES; null when adType is unknown. */
export function purposeFromAdType(adType: string | null): Purpose | null {
  if (!adType) return null;
  const v = adType.trim().toLowerCase();
  if (PURPOSE_AD_TYPES.RENT.includes(v)) return 'RENT';
  if (PURPOSE_AD_TYPES.BUY.includes(v)) return 'BUY';
  return null;
}

export function parsePurpose(raw?: string): Purpose | undefined {
  if (!raw?.trim()) return undefined;
  const v = raw.trim().toUpperCase();
  if (v === 'RENT' || v === 'BUY') return v;
  // common aliases
  if (v === 'SALE' || v === 'SELL') return 'BUY';
  throw new AppError(ErrorCode.FILTER_PURPOSE_INVALID, HttpStatus.BAD_REQUEST);
}

export function hasOptionalFilters(input: {
  type?: string;
  cityId?: string;
  minPrice?: string;
  maxPrice?: string;
  minArea?: string;
  maxArea?: string;
}): boolean {
  return Boolean(
    input.type?.trim() ||
      input.minPrice?.trim() ||
      input.maxPrice?.trim() ||
      input.minArea?.trim() ||
      input.maxArea?.trim(),
  );
}

export function requirePurposeIfFiltering(input: {
  purpose?: string;
  type?: string;
  cityId?: string;
  minPrice?: string;
  maxPrice?: string;
  minArea?: string;
  maxArea?: string;
}): Purpose | undefined {
  const purpose = parsePurpose(input.purpose);
  if (!purpose && hasOptionalFilters(input)) {
    throw new AppError(
      ErrorCode.FILTER_PURPOSE_REQUIRED,
      HttpStatus.BAD_REQUEST,
    );
  }
  return purpose;
}

export function parsePriceBound(raw?: string): number | undefined {
  if (raw == null || !String(raw).trim()) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) {
    throw new AppError(ErrorCode.FILTER_PRICE_INVALID, HttpStatus.BAD_REQUEST);
  }
  return n;
}

export type AreaUnit = 'SQM' | 'SQFT';

/** 1 sq ft in square metres. */
export const SQFT_TO_SQM = 0.09290304;

export function parseAreaUnit(raw?: string): AreaUnit {
  if (!raw?.trim()) return 'SQM';
  const v = raw.trim().toUpperCase();
  if (v === 'SQM' || v === 'M2') return 'SQM';
  if (v === 'SQFT' || v === 'FT2') return 'SQFT';
  throw new AppError(ErrorCode.FILTER_AREA_UNIT_INVALID, HttpStatus.BAD_REQUEST);
}

export function parseAreaBound(raw?: string): number | undefined {
  if (raw == null || !String(raw).trim()) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) {
    throw new AppError(ErrorCode.FILTER_AREA_INVALID, HttpStatus.BAD_REQUEST);
  }
  return n;
}

export function areaToSqm(value: number, unit: AreaUnit): number {
  return unit === 'SQFT' ? value * SQFT_TO_SQM : value;
}
