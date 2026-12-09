import { BadRequestException } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { diskStorage } from 'multer';
import * as crypto from 'crypto';
import * as fs from 'fs';
import { extname, join } from 'path';

/**
 * Local profile-photo storage (v3.16 fix: "profile photo upload not work").
 *
 * Photos are written to <uploads>/profile-photos and served by the static
 * module at /uploads/profile-photos/* — the exact mechanism the branding
 * uploads (platform/cms) already use, so no S3 credentials are required.
 *
 * NOTE on paths: this file compiles to dist/src/employee/, so three levels
 * up reach dist/ — the same convention ServeStaticModule uses (rootPath
 * = join(__dirname, '..', 'uploads')) and the CMS controller documents.
 * When running from src/ (ts-node / dev), it resolves to the repo uploads/.
 */
export const PROFILE_PHOTO_UPLOAD_DIR = join(
  __dirname,
  '..',
  '..',
  '..',
  'uploads',
  'profile-photos',
);

const IMAGE_MIME_PREFIX = 'image/';
const ALLOWED_IMAGE_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.bmp',
  '.heic',
]);
export const PROFILE_PHOTO_MAX_BYTES = 5 * 1024 * 1024; // 5MB

/** Shared multer options: image/* only, max 5MB, disk-backed. */
export const profilePhotoMulterOptions = {
  storage: diskStorage({
    destination: (_, __, cb) => {
      try {
        fs.mkdirSync(PROFILE_PHOTO_UPLOAD_DIR, { recursive: true });
        cb(null, PROFILE_PHOTO_UPLOAD_DIR);
      } catch (err) {
        cb(err as Error, PROFILE_PHOTO_UPLOAD_DIR);
      }
    },
    filename: (_, file, cb) => {
      const ext = extname(file.originalname).toLowerCase() || '.jpg';
      cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
    },
  }),
  limits: { fileSize: PROFILE_PHOTO_MAX_BYTES },
  fileFilter: (_, file, cb) => {
    const mimeOk = (file.mimetype || '')
      .toLowerCase()
      .startsWith(IMAGE_MIME_PREFIX);
    const extOk =
      ALLOWED_IMAGE_EXTENSIONS.has(
        extname(file.originalname || '').toLowerCase(),
      ) || !extname(file.originalname || '');
    if (!mimeOk || !extOk) {
      cb(
        new BadRequestException(
          'Only image files (png, jpg, jpeg, gif, webp, bmp, heic) up to 5MB are allowed',
        ),
        false,
      );
      return;
    }
    cb(null, true);
  },
};

/** Interceptor factory for the field names used by the two upload endpoints. */
export const ProfilePhotoFile = (fieldName: string) =>
  FileInterceptor(fieldName, profilePhotoMulterOptions);

/** Public URL for a stored profile-photo file (served by /uploads static). */
export function profilePhotoPublicUrl(filename: string): string {
  return `/uploads/profile-photos/${filename}`;
}
