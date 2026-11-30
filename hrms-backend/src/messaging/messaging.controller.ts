import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  Request,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { AnyFilesInterceptor } from '@nestjs/platform-express';
import { extname, join } from 'path';
import * as fs from 'fs';
import * as crypto from 'crypto';
import { diskStorage } from 'multer';
import { AuthGuard } from '../auth/auth.guard';
import { MessagingService } from './messaging.service';

/**
 * Staff-to-staff internal messaging with file sharing.
 * All endpoints are self-scoped to req.user.sub (employee id) and
 * req.user.companyId, so no granular permission is required — every
 * employee can chat with colleagues of their own company only.
 */
const MAX_FILE_SIZE = 15 * 1024 * 1024; // 15 MB

// Local storage root: <backend>/dist/uploads/messaging (served at /uploads/messaging)
export const MESSAGING_UPLOAD_DIR = join(__dirname, '..', '..', 'uploads', 'messaging');

const ALLOWED_EXT = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp',
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.txt', '.csv', '.md', '.json', '.zip', '.rar', '.7z',
  '.mp4', '.mp3', '.wav', '.webm',
]);

@Controller('messaging')
@UseGuards(AuthGuard)
export class MessagingController {
  constructor(private readonly messaging: MessagingService) {}

  private scope(req: any) {
    return { companyId: req.user.companyId, employeeId: req.user.sub };
  }

  @Get('conversations')
  listConversations(@Request() req) {
    const { companyId, employeeId } = this.scope(req);
    return this.messaging.listConversations(companyId, employeeId);
  }

  @Post('conversations/direct')
  createDirect(@Request() req, @Body() body: { employeeId: string }) {
    const { companyId, employeeId } = this.scope(req);
    if (!body?.employeeId)
      throw new BadRequestException('employeeId is required');
    return this.messaging.createDirect(companyId, employeeId, body.employeeId);
  }

  @Post('conversations/group')
  createGroup(
    @Request() req,
    @Body() body: { title: string; memberIds: string[] },
  ) {
    const { companyId, employeeId } = this.scope(req);
    if (!body?.title?.trim())
      throw new BadRequestException('Group title is required');
    return this.messaging.createGroup(
      companyId,
      employeeId,
      body.title.trim(),
      Array.isArray(body.memberIds) ? body.memberIds : [],
    );
  }

  @Post('conversations/:id/members')
  addMembers(
    @Request() req,
    @Param('id') id: string,
    @Body() body: { memberIds: string[] },
  ) {
    const { companyId, employeeId } = this.scope(req);
    return this.messaging.addMembers(
      companyId,
      id,
      employeeId,
      Array.isArray(body?.memberIds) ? body.memberIds : [],
    );
  }

  @Post('conversations/:id/leave')
  leaveGroup(@Request() req, @Param('id') id: string) {
    const { companyId, employeeId } = this.scope(req);
    return this.messaging.leaveGroup(companyId, id, employeeId);
  }

  @Get('conversations/:id/messages')
  getMessages(
    @Request() req,
    @Param('id') id: string,
    @Query('before') before?: string,
    @Query('limit') limit?: string,
  ) {
    const { companyId, employeeId } = this.scope(req);
    return this.messaging.getMessages(companyId, id, employeeId, before, Number(limit) || 50);
  }

  @Post('conversations/:id/messages')
  @UseInterceptors(
    AnyFilesInterceptor({
      storage: diskStorage({
        destination: (_, __, cb) => {
          fs.mkdirSync(MESSAGING_UPLOAD_DIR, { recursive: true });
          cb(null, MESSAGING_UPLOAD_DIR);
        },
        filename: (_, file, cb) => {
          const ext = extname(file.originalname).toLowerCase();
          const name = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
          cb(null, name);
        },
      }),
      limits: { fileSize: MAX_FILE_SIZE, files: 10 },
      fileFilter: (_, file, cb) => {
        const ext = extname(file.originalname).toLowerCase();
        if (!ALLOWED_EXT.has(ext)) {
          cb(new Error(`File type ${ext} is not allowed`), false);
          return;
        }
        cb(null, true);
      },
    }),
  )
  sendMessage(
    @Request() req,
    @Param('id') id: string,
    @Body() body: { body?: string },
    @UploadedFiles() files?: Express.Multer.File[],
  ) {
    const { companyId, employeeId } = this.scope(req);
    const attachments = (files || []).map((f) => ({
      fileName: f.originalname,
      fileUrl: `/uploads/messaging/${f.filename}`,
      mimeType: f.mimetype,
      sizeBytes: f.size,
    }));
    return this.messaging.sendMessage(companyId, id, employeeId, body?.body || '', attachments);
  }

  @Post('conversations/:id/read')
  markRead(@Request() req, @Param('id') id: string) {
    const { companyId, employeeId } = this.scope(req);
    return this.messaging.markRead(companyId, id, employeeId);
  }

  @Delete('messages/:id')
  deleteMessage(@Request() req, @Param('id') id: string) {
    const { companyId, employeeId } = this.scope(req);
    return this.messaging.deleteMessage(companyId, id, employeeId);
  }

  @Get('unread-count')
  unreadCount(@Request() req) {
    const { companyId, employeeId } = this.scope(req);
    return this.messaging.unreadCount(companyId, employeeId);
  }

  @Get('contacts')
  contacts(@Request() req, @Query('q') q?: string) {
    const { companyId, employeeId } = this.scope(req);
    return this.messaging.listContacts(companyId, employeeId, q);
  }
}
