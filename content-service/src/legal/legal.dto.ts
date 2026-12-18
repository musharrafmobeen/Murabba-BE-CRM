import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsDefined,
  IsIn,
  IsOptional,
  IsString,
  MinLength,
  ValidateNested,
} from 'class-validator';

export class LegalLocaleDto {
  @IsString()
  @MinLength(1)
  menuLabel: string;

  @IsString()
  @MinLength(1)
  title: string;

  @IsString()
  @MinLength(1)
  body: string;
}

export class CreateLegalDto {
  @IsIn(['TERMS', 'PRIVACY'])
  kind: 'TERMS' | 'PRIVACY';

  @IsDefined()
  @ValidateNested()
  @Type(() => LegalLocaleDto)
  en: LegalLocaleDto;

  @IsDefined()
  @ValidateNested()
  @Type(() => LegalLocaleDto)
  ar: LegalLocaleDto;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateLegalDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => LegalLocaleDto)
  en?: LegalLocaleDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => LegalLocaleDto)
  ar?: LegalLocaleDto;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
