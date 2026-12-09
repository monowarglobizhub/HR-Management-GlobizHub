import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateLegalPageDto, UpdateLegalPageDto } from './dto/legal.dto';

/**
 * Legal pages (Terms of Service, Privacy Policy, Refund Policy, …).
 *
 * Two surfaces:
 *  - PUBLIC  (legal.controller.ts): published pages only, no authentication —
 *    same posture as /auth/login. Anyone (prospective employers, employees,
 *    candidates, auditors) must be able to read the legal terms.
 *  - PLATFORM (legal-platform.controller.ts): full CRUD behind the platform
 *    super-admin guards, including unpublished drafts.
 */
@Injectable()
export class LegalService {
  constructor(private prisma: PrismaService) {}

  /** Published pages for the public index — no heavy content field. */
  async listPublished() {
    return this.prisma.legalPage.findMany({
      where: { published: true },
      orderBy: { slug: 'asc' },
      select: { slug: true, title: true, version: true, updatedAt: true },
    });
  }

  /** Full published page by slug; 404 for drafts and unknown slugs alike. */
  async getBySlug(slug: string) {
    const page = await this.prisma.legalPage.findFirst({
      where: { slug, published: true },
    });
    if (!page) {
      throw new NotFoundException(`Legal page "${slug}" not found`);
    }
    return page;
  }

  /** Platform index — every page including unpublished drafts. */
  async listAll() {
    return this.prisma.legalPage.findMany({
      orderBy: { slug: 'asc' },
    });
  }

  async create(dto: CreateLegalPageDto) {
    const existing = await this.prisma.legalPage.findUnique({
      where: { slug: dto.slug },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException(
        `Legal page slug "${dto.slug}" already exists`,
      );
    }
    return this.prisma.legalPage.create({
      data: {
        slug: dto.slug,
        title: dto.title,
        content: dto.content,
        published: dto.published ?? true,
        version: dto.version ?? 1,
      },
    });
  }

  /**
   * Platform update. Content changes auto-bump the version (unless an
   * explicit version is supplied), so clients can detect new legal copy.
   */
  async update(id: string, dto: UpdateLegalPageDto) {
    const current = await this.prisma.legalPage.findUnique({
      where: { id },
    });
    if (!current) {
      throw new NotFoundException('Legal page not found');
    }

    const contentChanged =
      dto.content !== undefined && dto.content !== current.content;
    const data: {
      title?: string;
      content?: string;
      published?: boolean;
      version?: number;
    } = {};
    if (dto.title !== undefined) data.title = dto.title;
    if (dto.content !== undefined) data.content = dto.content;
    if (dto.published !== undefined) data.published = dto.published;
    if (dto.version !== undefined) {
      data.version = dto.version;
    } else if (contentChanged) {
      data.version = current.version + 1;
    }

    return this.prisma.legalPage.update({ where: { id }, data });
  }

  async remove(id: string) {
    const current = await this.prisma.legalPage.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!current) {
      throw new NotFoundException('Legal page not found');
    }
    await this.prisma.legalPage.delete({ where: { id } });
    return { deleted: true, id };
  }
}
