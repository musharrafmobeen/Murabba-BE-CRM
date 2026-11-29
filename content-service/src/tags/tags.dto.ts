import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsString, MaxLength } from 'class-validator';
import { TAG_MAX_PER_POST } from './tags.constants.js';

export class SetPostTagsDto {
  @IsArray()
  @ArrayMaxSize(TAG_MAX_PER_POST)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  @Transform(({ value }) =>
    Array.isArray(value)
      ? value.map((v: unknown) => String(v ?? '').trim()).filter(Boolean)
      : [],
  )
  tags: string[];
}
