import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { AuthUser } from '../auth/auth-user.entity.js';
import { CitiesService } from '../cities/cities.service.js';
import { AppError, ErrorCode } from '../common/errors.js';
import { PublishSyncService } from '../search/publish-sync.service.js';
import { TagsService } from '../tags/tags.service.js';
import { PostFile } from './post-file.entity.js';
import { PostMedia, type MediaKind } from './post-media.entity.js';
import {
  type LicenseIdType,
  type LicenseStatus,
  Post,
} from './post.entity.js';
import { LocalMediaStore } from './local-media.store.js';
import type { UpdatePostDto, ValidateLicenseDto } from './posts.dto.js';
import {
  FILE_MAX_BYTES,
  IMAGE_MAX_BYTES,
  IMAGE_MIME,
  PDF_MIME,
  VIDEO_MAX_BYTES,
  VIDEO_MIME,
} from './posts.constants.js';

@Injectable()
export class PostsService {
  constructor(
    @InjectRepository(Post)
    private readonly posts: Repository<Post>,
    @InjectRepository(PostMedia)
    private readonly media: Repository<PostMedia>,
    @InjectRepository(PostFile)
    private readonly files: Repository<PostFile>,
    private readonly store: LocalMediaStore,
    private readonly cities: CitiesService,
    private readonly publishSync: PublishSyncService,
    private readonly tags: TagsService,
  ) {}

  async create(user: AuthUser) {
    this.requireAdvertiser(user);
    const post = await this.posts.save(
      this.posts.create({ advertiserId: user.id, status: 'DRAFT' }),
    );
    return this.toPublic(post, [], []);
  }

  async listMine(user: AuthUser) {
    this.requireAdvertiser(user);
    const rows = await this.posts.find({
      where: { advertiserId: user.id },
      order: { createdAt: 'DESC' },
      relations: { media: true, files: true },
    });
    return Promise.all(
      rows.map((p) => this.toPublic(p, p.media ?? [], p.files ?? [])),
    );
  }

  async get(user: AuthUser, id: string) {
    const post = await this.loadOwned(user, id);
    return this.toPublic(post, post.media ?? [], post.files ?? []);
  }

  async update(user: AuthUser, id: string, dto: UpdatePostDto) {
    const post = await this.loadOwnedDraft(user, id);

    if (dto.goal !== undefined) post.goal = dto.goal;
    if (dto.hasLicense !== undefined) post.hasLicense = dto.hasLicense;
    if (dto.licenseNumber !== undefined) {
      post.licenseNumber = dto.licenseNumber.trim();
      post.licenseStatus = 'PENDING';
    }
    if (dto.licenseIdType !== undefined) {
      post.licenseIdType = dto.licenseIdType;
      post.licenseStatus = 'PENDING';
    }
    if (dto.propertyType !== undefined) post.propertyType = dto.propertyType;
    if (dto.adType !== undefined) post.adType = dto.adType;
    if (dto.cityId !== undefined) {
      const city = await this.cities.requireById(dto.cityId);
      post.cityId = city.id;
      post.city = city.nameEn;
    }
    if (dto.district !== undefined) post.district = dto.district;
    if (dto.street !== undefined) post.street = dto.street;
    if (dto.latitude !== undefined || dto.longitude !== undefined) {
      this.applyCoordinates(post, dto.latitude, dto.longitude);
    }
    if (dto.areaSqm !== undefined) post.areaSqm = String(dto.areaSqm);
    if (dto.price !== undefined) post.price = String(dto.price);
    if (dto.priceNegotiable !== undefined) {
      post.priceNegotiable = dto.priceNegotiable;
    }
    if (dto.pricePerMeter !== undefined) {
      post.pricePerMeter = String(dto.pricePerMeter);
    }
    if (dto.propertyAge !== undefined) post.propertyAge = dto.propertyAge;
    if (dto.propertyUse !== undefined) post.propertyUse = dto.propertyUse;
    if (dto.rooms !== undefined) post.rooms = dto.rooms;
    if (dto.services !== undefined) post.services = dto.services;
    if (dto.facade !== undefined) post.facade = dto.facade;
    if (dto.obligations !== undefined) post.obligations = dto.obligations;
    if (dto.description !== undefined) post.description = dto.description;
    if (dto.coverMediaId !== undefined) {
      if (dto.coverMediaId) {
        const cover = await this.media.findOne({
          where: { id: dto.coverMediaId, postId: post.id },
        });
        if (!cover) {
          throw new AppError(ErrorCode.POST_MEDIA_NOT_FOUND, HttpStatus.NOT_FOUND);
        }
      }
      post.coverMediaId = dto.coverMediaId;
    }

    await this.posts.save(post);
    return this.get(user, id);
  }

  async setTags(user: AuthUser, id: string, rawTags: string[]) {
    await this.loadOwnedDraft(user, id);
    await this.tags.setPostTags(id, rawTags);
    return this.get(user, id);
  }

  async validateLicense(user: AuthUser, id: string, dto: ValidateLicenseDto) {
    const post = await this.loadOwnedDraft(user, id);
    const status = stubLicenseStatus(dto.licenseNumber);
    post.licenseNumber = dto.licenseNumber.trim();
    post.licenseIdType = dto.licenseIdType;
    post.hasLicense = true;
    post.licenseStatus = status;
    await this.posts.save(post);
    return {
      licenseStatus: status,
      post: await this.get(user, id),
    };
  }

  async addMedia(user: AuthUser, id: string, file?: Express.Multer.File) {
    const post = await this.loadOwnedDraft(user, id);
    if (!file?.buffer?.length) {
      throw new AppError(ErrorCode.POST_MEDIA_REQUIRED, HttpStatus.BAD_REQUEST);
    }

    const kind = resolveMediaKind(file.mimetype);
    const max = kind === 'IMAGE' ? IMAGE_MAX_BYTES : VIDEO_MAX_BYTES;
    if (file.size > max) {
      throw new AppError(ErrorCode.POST_MEDIA_TOO_LARGE, HttpStatus.BAD_REQUEST);
    }

    const ext =
      kind === 'IMAGE' ? IMAGE_MIME[file.mimetype] : VIDEO_MIME[file.mimetype];
    const path = await this.store.save(post.id, 'media', file.buffer, ext);
    const count = await this.media.count({ where: { postId: post.id } });
    const row = await this.media.save(
      this.media.create({
        postId: post.id,
        kind,
        path,
        originalName: file.originalname || `media${ext}`,
        sizeBytes: file.size,
        sortOrder: count,
      }),
    );
    if (!post.coverMediaId) {
      post.coverMediaId = row.id;
      await this.posts.save(post);
    }
    return this.get(user, id);
  }

  async removeMedia(user: AuthUser, id: string, mediaId: string) {
    const post = await this.loadOwnedDraft(user, id);
    const row = await this.media.findOne({
      where: { id: mediaId, postId: post.id },
    });
    if (!row) {
      throw new AppError(ErrorCode.POST_MEDIA_NOT_FOUND, HttpStatus.NOT_FOUND);
    }
    await this.store.remove(row.path);
    await this.media.remove(row);
    if (post.coverMediaId === mediaId) {
      const next = await this.media.findOne({
        where: { postId: post.id },
        order: { sortOrder: 'ASC' },
      });
      post.coverMediaId = next?.id ?? null;
      await this.posts.save(post);
    }
    return this.get(user, id);
  }

  async addFile(user: AuthUser, id: string, file?: Express.Multer.File) {
    const post = await this.loadOwnedDraft(user, id);
    if (!file?.buffer?.length) {
      throw new AppError(ErrorCode.POST_FILE_REQUIRED, HttpStatus.BAD_REQUEST);
    }
    if (file.mimetype !== PDF_MIME) {
      throw new AppError(ErrorCode.POST_FILE_INVALID, HttpStatus.BAD_REQUEST);
    }
    if (file.size > FILE_MAX_BYTES) {
      throw new AppError(ErrorCode.POST_FILE_TOO_LARGE, HttpStatus.BAD_REQUEST);
    }

    const path = await this.store.save(post.id, 'files', file.buffer, '.pdf');
    await this.files.save(
      this.files.create({
        postId: post.id,
        path,
        originalName: file.originalname || 'file.pdf',
        sizeBytes: file.size,
      }),
    );
    return this.get(user, id);
  }

  async removeFile(user: AuthUser, id: string, fileId: string) {
    const post = await this.loadOwnedDraft(user, id);
    const row = await this.files.findOne({
      where: { id: fileId, postId: post.id },
    });
    if (!row) {
      throw new AppError(ErrorCode.POST_FILE_NOT_FOUND, HttpStatus.NOT_FOUND);
    }
    await this.store.remove(row.path);
    await this.files.remove(row);
    return this.get(user, id);
  }

  async publish(user: AuthUser, id: string) {
    const post = await this.loadOwnedDraft(user, id);
    const media = post.media ?? [];

    if (!post.goal) {
      throw new AppError(ErrorCode.POST_FIELDS_REQUIRED, HttpStatus.BAD_REQUEST);
    }
    if (post.licenseStatus !== 'VALID') {
      throw new AppError(ErrorCode.POST_LICENSE_INVALID, HttpStatus.BAD_REQUEST);
    }
    if (!post.description?.trim()) {
      throw new AppError(ErrorCode.POST_DESCRIPTION_REQUIRED, HttpStatus.BAD_REQUEST);
    }
    if (media.length === 0) {
      throw new AppError(ErrorCode.POST_MEDIA_REQUIRED, HttpStatus.BAD_REQUEST);
    }
    for (const key of [
      'propertyType',
      'adType',
      'cityId',
      'street',
      'areaSqm',
      'price',
      'propertyUse',
    ] as const) {
      if (post[key] == null || post[key] === '') {
        throw new AppError(ErrorCode.POST_FIELDS_REQUIRED, HttpStatus.BAD_REQUEST);
      }
    }

    post.status = 'PUBLISHED';
    post.publishedAt = new Date();
    await this.posts.save(post);
    await this.publishSync.syncPublished(post);
    return this.get(user, id);
  }

  /** Soft-delete advertiser account: hide all published listings from feed/search. */
  async deactivateByAdvertiser(advertiserId: string) {
    const published = await this.posts.find({
      where: { advertiserId, status: 'PUBLISHED' },
    });
    for (const post of published) {
      post.status = 'INACTIVE';
      await this.posts.save(post);
      await this.publishSync.remove(post.id);
    }
    return { ok: true, deactivated: published.length };
  }

  private requireAdvertiser(user: AuthUser) {
    if (!user.isAdvertiser) {
      throw new AppError(ErrorCode.POST_ADVERTISER_ONLY, HttpStatus.FORBIDDEN);
    }
  }

  private async loadOwned(user: AuthUser, id: string) {
    this.requireAdvertiser(user);
    const post = await this.posts.findOne({
      where: { id, advertiserId: user.id },
      relations: { media: true, files: true },
    });
    if (!post) {
      throw new AppError(ErrorCode.POST_NOT_FOUND, HttpStatus.NOT_FOUND);
    }
    post.media = (post.media ?? []).sort((a, b) => a.sortOrder - b.sortOrder);
    post.files = post.files ?? [];
    return post;
  }

  private async loadOwnedDraft(user: AuthUser, id: string) {
    const post = await this.loadOwned(user, id);
    if (post.status !== 'DRAFT') {
      throw new AppError(ErrorCode.POST_NOT_DRAFT, HttpStatus.CONFLICT);
    }
    return post;
  }

  private applyCoordinates(
    post: Post,
    latitude?: number,
    longitude?: number,
  ) {
    if (
      latitude !== undefined &&
      (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)
    ) {
      throw new AppError(ErrorCode.MAP_COORD_INVALID, HttpStatus.BAD_REQUEST);
    }
    if (
      longitude !== undefined &&
      (!Number.isFinite(longitude) || longitude < -180 || longitude > 180)
    ) {
      throw new AppError(ErrorCode.MAP_COORD_INVALID, HttpStatus.BAD_REQUEST);
    }
    const nextLat =
      latitude !== undefined
        ? latitude
        : post.latitude != null
          ? Number(post.latitude)
          : undefined;
    const nextLng =
      longitude !== undefined
        ? longitude
        : post.longitude != null
          ? Number(post.longitude)
          : undefined;
    // Both must be set together (partial updates incomplete until pair exists).
    if (
      (latitude !== undefined || longitude !== undefined) &&
      (nextLat === undefined ||
        nextLng === undefined ||
        !Number.isFinite(nextLat) ||
        !Number.isFinite(nextLng))
    ) {
      throw new AppError(ErrorCode.MAP_COORD_INVALID, HttpStatus.BAD_REQUEST);
    }
    if (latitude !== undefined) post.latitude = String(latitude);
    if (longitude !== undefined) post.longitude = String(longitude);
  }

  private async toPublic(post: Post, media: PostMedia[], files: PostFile[]) {
    const tags = await this.tags.listForPost(post.id);
    return {
      id: post.id,
      status: post.status,
      goal: post.goal,
      hasLicense: post.hasLicense,
      licenseNumber: post.licenseNumber,
      licenseIdType: post.licenseIdType,
      licenseStatus: post.licenseStatus,
      propertyType: post.propertyType,
      adType: post.adType,
      cityId: post.cityId,
      city: post.city,
      district: post.district,
      street: post.street,
      latitude: post.latitude == null ? null : Number(post.latitude),
      longitude: post.longitude == null ? null : Number(post.longitude),
      areaSqm: post.areaSqm == null ? null : Number(post.areaSqm),
      price: post.price == null ? null : Number(post.price),
      priceNegotiable: post.priceNegotiable,
      pricePerMeter:
        post.pricePerMeter == null ? null : Number(post.pricePerMeter),
      propertyAge: post.propertyAge,
      propertyUse: post.propertyUse,
      rooms: post.rooms,
      services: post.services,
      facade: post.facade,
      obligations: post.obligations,
      description: post.description,
      coverMediaId: post.coverMediaId,
      publishedAt: post.publishedAt,
      viewCount: post.viewCount ?? 0,
      tags,
      media: media.map((m) => ({
        id: m.id,
        kind: m.kind,
        url: `/uploads/${m.path}`,
        originalName: m.originalName,
        sizeBytes: m.sizeBytes,
        sortOrder: m.sortOrder,
      })),
      files: files.map((f) => ({
        id: f.id,
        url: `/uploads/${f.path}`,
        originalName: f.originalName,
        sizeBytes: f.sizeBytes,
      })),
      createdAt: post.createdAt,
      updatedAt: post.updatedAt,
    };
  }
}

function resolveMediaKind(mime: string): MediaKind {
  if (IMAGE_MIME[mime]) return 'IMAGE';
  if (VIDEO_MIME[mime]) return 'VIDEO';
  throw new AppError(ErrorCode.POST_MEDIA_INVALID, HttpStatus.BAD_REQUEST);
}

/** Stub until REGA/FAL integration. */
export function stubLicenseStatus(licenseNumber: string): LicenseStatus {
  const n = licenseNumber.trim();
  if (!n) return 'INVALID';
  if (n.endsWith('0')) return 'INVALID';
  if (n.endsWith('9')) return 'NOT_AVAILABLE';
  return 'VALID';
}

export type { LicenseIdType };
