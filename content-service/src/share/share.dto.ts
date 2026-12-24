import { IsOptional, IsString } from 'class-validator';

export class ShareVideoDto {
  /** Guest device id; optional for logged-in users. */
  @IsOptional()
  @IsString()
  deviceId?: string;
}
