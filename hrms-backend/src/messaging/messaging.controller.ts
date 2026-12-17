import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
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
  // v3.38.0 — .svg removed: uploaded SVGs are served inline from /uploads,
  // so an <script> payload ran JS on the app origin for every viewer.
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp',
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
  listConversations(@Request() req, @Query('q') q?: string) {
    const { companyId, employeeId } = this.scope(req);
    return this.messaging.listConversations(companyId, employeeId, q);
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

  // ---- group admin ----

  @Delete('conversations/:id')
  deleteGroup(@Request() req, @Param('id') id: string) {
    const { companyId, employeeId } = this.scope(req);
    return this.messaging.deleteGroup(companyId, id, employeeId);
  }

  @Patch('conversations/:id')
  renameGroup(
    @Request() req,
    @Param('id') id: string,
    @Body() body: { title: string },
  ) {
    const { companyId, employeeId } = this.scope(req);
    return this.messaging.renameGroup(companyId, id, employeeId, body?.title || '');
  }

  @Delete('conversations/:id/members/:employeeId')
  removeMember(
    @Request() req,
    @Param('id') id: string,
    @Param('employeeId') employeeId: string,
  ) {
    const { companyId, employeeId: meId } = this.scope(req);
    return this.messaging.removeMember(companyId, id, meId, employeeId);
  }

  @Post('conversations/:id/members/:employeeId/admin')
  setMemberAdmin(
    @Request() req,
    @Param('id') id: string,
    @Param('employeeId') employeeId: string,
    @Body() body: { isAdmin: boolean },
  ) {
    const { companyId, employeeId: meId } = this.scope(req);
    return this.messaging.setMemberAdmin(companyId, id, meId, employeeId, !!body?.isAdmin);
  }

  // ---- per-user preferences ----

  @Post('conversations/:id/pin')
  togglePin(@Request() req, @Param('id') id: string) {
    const { companyId, employeeId } = this.scope(req);
    return this.messaging.togglePin(companyId, id, employeeId);
  }

  @Post('conversations/:id/mute')
  toggleMute(@Request() req, @Param('id') id: string) {
    const { companyId, employeeId } = this.scope(req);
    return this.messaging.toggleMute(companyId, id, employeeId);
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
    @Body() body: { body?: string; replyToId?: string },
    @UploadedFiles() files?: Express.Multer.File[],
  ) {
    const { companyId, employeeId } = this.scope(req);
    const attachments = (files || []).map((f) => ({
      fileName: f.originalname,
      fileUrl: `/uploads/messaging/${f.filename}`,
      mimeType: f.mimetype,
      sizeBytes: f.size,
    }));
    return this.messaging.sendMessage(
      companyId,
      id,
      employeeId,
      body?.body || '',
      attachments,
      body?.replyToId,
    );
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

  @Patch('messages/:id')
  editMessage(
    @Request() req,
    @Param('id') id: string,
    @Body() body: { body: string },
  ) {
    const { companyId, employeeId } = this.scope(req);
    return this.messaging.editMessage(companyId, id, employeeId, body?.body || '');
  }

  @Post('messages/:id/reactions')
  toggleReaction(
    @Request() req,
    @Param('id') id: string,
    @Body() body: { emoji: string },
  ) {
    const { companyId, employeeId } = this.scope(req);
    return this.messaging.toggleReaction(companyId, id, employeeId, body?.emoji || '');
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
