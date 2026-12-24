import { AboutPage } from '../about/about-page.entity.js';
import { AuthUser } from '../auth/auth-user.entity.js';
import { City } from '../cities/city.entity.js';
import { ContactSubmission } from '../contact/contact-submission.entity.js';
import { ContactType } from '../contact/contact-type.entity.js';
import { RecoveryOtpSession } from '../contact/recovery-otp-session.entity.js';
import { HelpCategory } from '../help/help-category.entity.js';
import { HelpItem } from '../help/help-item.entity.js';
import { HelpPage } from '../help/help-page.entity.js';
import { AppLanguage } from '../language/app-language.entity.js';
import { LanguagePage } from '../language/language-page.entity.js';
import { LegalPage } from '../legal/legal-page.entity.js';
import { CommentReaction } from '../comments/comment-reaction.entity.js';
import { VideoComment } from '../comments/comment.entity.js';
import { PostFile } from '../posts/post-file.entity.js';
import { PostMedia } from '../posts/post-media.entity.js';
import { Post } from '../posts/post.entity.js';
import { VideoLike } from '../likes/video-like.entity.js';
import { VideoReport } from '../reports/video-report.entity.js';
import { PostTag } from '../tags/post-tag.entity.js';
import { Tag } from '../tags/tag.entity.js';
import { FollowLink } from '../timeline/follow-link.entity.js';
import { TimelineViewerContext } from '../timeline/timeline-viewer-context.entity.js';
import { AppVersion } from '../version/app-version.entity.js';
import { DealClick } from '../deal/deal-click.entity.js';
import { VideoShare } from '../share/video-share.entity.js';

export function typeormOptions() {
  const sslEnabled = process.env.DB_SSL === 'true';

  return {
    type: 'postgres' as const,
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    username: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    entities: [
      ContactSubmission,
      ContactType,
      RecoveryOtpSession,
      AboutPage,
      LegalPage,
      HelpPage,
      HelpCategory,
      HelpItem,
      AppVersion,
      LanguagePage,
      AppLanguage,
      AuthUser,
      City,
      Post,
      PostMedia,
      PostFile,
      VideoComment,
      CommentReaction,
      VideoReport,
      VideoLike,
      Tag,
      PostTag,
      FollowLink,
      TimelineViewerContext,
      DealClick,
      VideoShare,
    ],
    migrations: ['dist/database/migrations/*.js'],
    synchronize: false,
    ssl: sslEnabled ? { rejectUnauthorized: false } : false,
  };
}
