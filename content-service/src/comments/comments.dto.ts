import { IsIn, IsOptional, IsString, IsUUID } from 'class-validator';
import { REACTION_TYPES, type ReactionType } from './comment-reaction.entity.js';

export class CreateCommentDto {
  /** Length validated in service after sanitize (1–500). */
  @IsString()
  body!: string;

  /** Reply to a top-level comment only (1-level nesting). */
  @IsOptional()
  @IsUUID()
  parentId?: string;
}

export class SetReactionDto {
  @IsString()
  @IsIn(REACTION_TYPES)
  type!: ReactionType;
}
