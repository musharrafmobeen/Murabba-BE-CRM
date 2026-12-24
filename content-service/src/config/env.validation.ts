import { plainToInstance } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
  validateSync,
} from 'class-validator';

export enum Environment {
  Development = 'development',
  Production = 'production',
  Test = 'test',
}

export class EnvironmentVariables {
  @IsEnum(Environment)
  @IsOptional()
  NODE_ENV: Environment = Environment.Development;

  @IsInt()
  @Min(1)
  @Max(65535)
  HTTP_PORT: number;

  @IsString()
  DB_HOST: string;

  @IsInt()
  DB_PORT: number;

  @IsString()
  DB_USER: string;

  @IsString()
  DB_PASSWORD: string;

  @IsString()
  DB_NAME: string;

  @IsOptional()
  @IsString()
  DB_SSL?: string;

  @IsOptional()
  @IsString()
  ADMIN_API_KEY?: string;

  @IsOptional()
  @IsString()
  APP_VERSION?: string;

  @IsOptional()
  @IsString()
  APP_BUILD?: string;

  @IsOptional()
  @IsString()
  APP_CHANNEL?: string;

  @IsOptional()
  @IsString()
  OTP_SECRET?: string;

  @IsOptional()
  @IsString()
  JAWALY_API_KEY?: string;

  @IsOptional()
  @IsString()
  JAWALY_API_SECRET?: string;

  @IsOptional()
  @IsString()
  JAWALY_SENDER?: string;

  @IsOptional()
  @IsString()
  JWT_SECRET?: string;

  /** HMAC secret for guest Contact Us captcha (falls back to JWT_SECRET). */
  @IsOptional()
  @IsString()
  CAPTCHA_SECRET?: string;

  @IsOptional()
  @IsString()
  UPLOAD_DIR?: string;

  @IsOptional()
  @IsString()
  ELASTICSEARCH_NODE?: string;

  @IsOptional()
  @IsString()
  ELASTICSEARCH_USERNAME?: string;

  @IsOptional()
  @IsString()
  ELASTICSEARCH_PASSWORD?: string;

  @IsOptional()
  @IsString()
  ELASTICSEARCH_INDEX?: string;

  @IsOptional()
  @IsString()
  SCYLLA_CONTACT_POINTS?: string;

  @IsOptional()
  @IsString()
  SCYLLA_DATACENTER?: string;

  @IsOptional()
  @IsString()
  SCYLLA_KEYSPACE?: string;

  @IsOptional()
  @IsString()
  SCYLLA_USERNAME?: string;

  @IsOptional()
  @IsString()
  SCYLLA_PASSWORD?: string;

  @IsOptional()
  @IsString()
  SCYLLA_SSL?: string;

  @IsOptional()
  @IsString()
  SCYLLA_CA_PATH?: string;

  @IsOptional()
  @IsInt()
  SCYLLA_PORT?: number;

  @IsOptional()
  @IsInt()
  SCYLLA_REPLICATION_FACTOR?: number;

  /** Public origin used in share links, e.g. https://app.example.com */
  @IsOptional()
  @IsString()
  SHARE_BASE_URL?: string;

  /** Public origin for absolute thumbnail URLs in share previews. */
  @IsOptional()
  @IsString()
  CONTENT_PUBLIC_URL?: string;
}

export function validate(
  config: Record<string, unknown>,
): EnvironmentVariables {
  const validatedConfig = plainToInstance(
    EnvironmentVariables,
    {
      NODE_ENV: config.NODE_ENV ?? Environment.Development,
      HTTP_PORT: config.HTTP_PORT ?? 3001,
      DB_HOST: config.DB_HOST ?? 'localhost',
      DB_PORT: config.DB_PORT ?? 5432,
      DB_USER: config.DB_USER ?? 'postgres',
      DB_PASSWORD: config.DB_PASSWORD ?? '1234',
      DB_NAME: config.DB_NAME ?? 'metr',
      DB_SSL: config.DB_SSL ?? 'false',
      ADMIN_API_KEY: config.ADMIN_API_KEY ?? '',
      APP_VERSION: config.APP_VERSION ?? '',
      APP_BUILD: config.APP_BUILD ?? '',
      APP_CHANNEL: config.APP_CHANNEL ?? 'production',
      OTP_SECRET: config.OTP_SECRET ?? '',
      JAWALY_API_KEY: config.JAWALY_API_KEY ?? '',
      JAWALY_API_SECRET: config.JAWALY_API_SECRET ?? '',
      JAWALY_SENDER: config.JAWALY_SENDER ?? '',
      JWT_SECRET: config.JWT_SECRET ?? 'metr-dev-jwt-secret',
      CAPTCHA_SECRET: config.CAPTCHA_SECRET ?? '',
      UPLOAD_DIR: config.UPLOAD_DIR,
      ELASTICSEARCH_NODE: config.ELASTICSEARCH_NODE ?? '',
      ELASTICSEARCH_USERNAME: config.ELASTICSEARCH_USERNAME ?? '',
      ELASTICSEARCH_PASSWORD: config.ELASTICSEARCH_PASSWORD ?? '',
      ELASTICSEARCH_INDEX: config.ELASTICSEARCH_INDEX ?? 'metr_videos',
      SCYLLA_CONTACT_POINTS: config.SCYLLA_CONTACT_POINTS ?? '',
      SCYLLA_DATACENTER: config.SCYLLA_DATACENTER ?? 'datacenter1',
      SCYLLA_KEYSPACE: config.SCYLLA_KEYSPACE ?? 'metr',
      SCYLLA_USERNAME: config.SCYLLA_USERNAME ?? '',
      SCYLLA_PASSWORD: config.SCYLLA_PASSWORD ?? '',
      SCYLLA_SSL: config.SCYLLA_SSL ?? 'false',
      SCYLLA_CA_PATH: config.SCYLLA_CA_PATH ?? '',
      SCYLLA_PORT: config.SCYLLA_PORT,
      SCYLLA_REPLICATION_FACTOR: config.SCYLLA_REPLICATION_FACTOR ?? 1,
      SHARE_BASE_URL: config.SHARE_BASE_URL ?? 'http://localhost:3001',
      CONTENT_PUBLIC_URL: config.CONTENT_PUBLIC_URL ?? 'http://localhost:3001',
    },
    { enableImplicitConversion: true },
  );

  const errors = validateSync(validatedConfig, {
    skipMissingProperties: true,
  });

  if (errors.length > 0) {
    throw new Error(errors.toString());
  }

  return validatedConfig;
}
