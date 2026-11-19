import type { ReactionType } from '../comments/comment-reaction.entity.js';
import type { ReportCategory } from '../reports/video-report.entity.js';

export type ScyllaCommentRow = {
  id: string;
  videoId: string;
  userId: string;
  parentId: string | null;
  body: string;
  status: 'ACTIVE' | 'DELETED' | 'FLAGGED';
  createdAt: Date;
};

export type ScyllaLikeRow = {
  videoId: string;
  userId: string;
  likedAt: Date;
};

export type ScyllaReportRow = {
  id: string;
  videoId: string;
  reporterId: string;
  category: ReportCategory;
  message: string | null;
  status: string;
  createdAt: Date;
};

export type ScyllaReactionRow = {
  commentId: string;
  userId: string;
  type: ReactionType;
  updatedAt: Date;
};
