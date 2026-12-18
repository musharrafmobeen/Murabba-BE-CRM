import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
} from 'class-validator';
import type { LicenseIdType, PostGoal } from './post.entity.js';

export class UpdatePostDto {
  @IsOptional()
  @IsIn(['REACH', 'MAP', 'BROKERS'])
  goal?: PostGoal;

  @IsOptional()
  @IsBoolean()
  hasLicense?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  licenseNumber?: string;

  @IsOptional()
  @IsIn(['NATIONAL_ID', 'COMMERCIAL_REGISTRATION'])
  licenseIdType?: LicenseIdType;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  propertyType?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  adType?: string;

  @IsOptional()
  @IsUUID()
  cityId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  district?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  street?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  latitude?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  longitude?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  areaSqm?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  price?: number;

  @IsOptional()
  @IsBoolean()
  priceNegotiable?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  pricePerMeter?: number;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  propertyAge?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  propertyUse?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  rooms?: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  services?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  facade?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  obligations?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  description?: string;

  @IsOptional()
  @IsUUID()
  coverMediaId?: string | null;
}

export class ValidateLicenseDto {
  @IsString()
  @MaxLength(64)
  licenseNumber: string;

  @IsIn(['NATIONAL_ID', 'COMMERCIAL_REGISTRATION'])
  licenseIdType: LicenseIdType;
}
