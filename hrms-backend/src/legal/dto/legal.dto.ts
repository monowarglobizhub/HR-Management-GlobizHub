import {
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

/** Slug rule: lowercase kebab-case, URL-safe, no leading/trailing dashes. */
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export class CreateLegalPageDto {
  /** URL identifier, e.g. "terms-of-service". Immutable after creation. */
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  @Matches(SLUG_PATTERN, {
    message: 'slug must be lowercase kebab-case (a-z, 0-9, dashes)',
  })
  slug: string;

  @IsString()
  @MinLength(2)
  @MaxLength(200)
  title: string;

  /**
   * Plain-text body with simple markdown-ish paragraphs (blank-line
   * separated). Rendered as-is by the public legal pages.
   */
  @IsString()
  @MinLength(1)
  @MaxLength(200_000)
  content: string;

  @IsOptional()
  @IsBoolean()
  published?: boolean;

  @IsOptional()
  @IsInt()
  version?: number;
}

export class UpdateLegalPageDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200_000)
  content?: string;

  /** Publish/unpublish (drafts stay hidden from the public pages). */
  @IsOptional()
  @IsBoolean()
  published?: boolean;

  /**
   * Explicit version bump by the editor. Content-only updates auto-bump
   * the version server-side, so this field is optional.
   */
  @IsOptional()
  @IsInt()
  version?: number;
}
