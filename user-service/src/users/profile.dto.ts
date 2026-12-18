import { IsBoolean, IsOptional, IsString } from 'class-validator';

export class UpdateProfileDto {
  @IsOptional()
  @IsString()
  username?: string;

  @IsOptional()
  @IsString()
  displayName?: string;

  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsString()
  bio?: string;

  /** Toggle Deal contact visibility for other logged-in users. */
  @IsOptional()
  @IsBoolean()
  contactVisible?: boolean;
}

export type PhotoFile = {
  buffer: Buffer;
  mimetype: string;
  size: number;
};
