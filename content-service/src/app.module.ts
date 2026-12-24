import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AdminModule } from './admin/admin.module.js';
import { AboutModule } from './about/about.module.js';
import { ContactModule } from './contact/contact.module.js';
import { HelpModule } from './help/help.module.js';
import { LanguageModule } from './language/language.module.js';
import { VersionModule } from './version/version.module.js';
import { validate } from './config/env.validation.js';
import { typeormOptions } from './database/typeorm.options.js';
import { AuthModule } from './auth/auth.module.js';
import { CitiesModule } from './cities/cities.module.js';
import { HealthModule } from './health/health.module.js';
import { CommentsModule } from './comments/comments.module.js';
import { LikesModule } from './likes/likes.module.js';
import { PostsModule } from './posts/posts.module.js';
import { ReportsModule } from './reports/reports.module.js';
import { SearchModule } from './search/search.module.js';
import { TimelineModule } from './timeline/timeline.module.js';
import { MapModule } from './map/map.module.js';
import { LegalModule } from './legal/legal.module.js';
import { DealModule } from './deal/deal.module.js';
import { ShareModule } from './share/share.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      envFilePath: ['.env'],
      validate,
    }),
    TypeOrmModule.forRootAsync({
      useFactory: () => typeormOptions(),
    }),
    AdminModule,
    AuthModule,
    HealthModule,
    AboutModule,
    HelpModule,
    VersionModule,
    LanguageModule,
    LegalModule,
    ContactModule,
    CitiesModule,
    SearchModule,
    PostsModule,
    CommentsModule,
    ReportsModule,
    LikesModule,
    TimelineModule,
    MapModule,
    DealModule,
    ShareModule,
  ],
})
export class AppModule {}
