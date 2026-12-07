import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationService } from '../notification/notification.service';

const EMPLOYEE_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  profilePhoto: true,
  role: true,
  designation: { select: { name: true } },
  department: { select: { name: true } },
};

/**
 * Staff-to-staff internal messaging with file sharing.
 *
 * Every route is self-scoped: an employee can only ever see conversations
 * they are a participant of. DIRECT conversations are 1:1 (deduplicated),
 * GROUP conversations support any number of colleagues. Files are stored on
 * the local uploads volume and served from /uploads/messaging/*.
 */
@Injectable()
export class MessagingService {
  constructor(
    private prisma: PrismaService,
    private notifications: NotificationService,
  ) {}

  private nameOf(e: { firstName: string; lastName: string }) {
    return `${e.firstName} ${e.lastName}`.trim();
  }

  // ---------- conversations ----------

  async listConversations(
    companyId: string,
    employeeId: string,
    q?: string,
  ) {
    const memberships = await this.prisma.conversationParticipant.findMany({
      where: { employeeId, conversation: { companyId } },
      include: {
        conversation: {
          include: {
            participants: {
              include: { employee: { select: EMPLOYEE_SELECT } },
            },
            messages: {
              where: { isDeleted: false },
              orderBy: { createdAt: 'desc' },
              take: 1,
              include: {
                sender: { select: { id: true, firstName: true, lastName: true } },
                attachments: true,
              },
            },
          },
        },
      },
      orderBy: [{ isPinned: 'desc' }, { conversation: { updatedAt: 'desc' } }],
    });

    const unreadCounts = await Promise.all(
      memberships.map(async (m) => {
        const where: any = {
          conversationId: m.conversationId,
          isDeleted: false,
          senderId: { not: employeeId },
        };
        if (m.lastReadAt) where.createdAt = { gt: m.lastReadAt };
        return this.prisma.message.count({ where });
      }),
    );

    const term = q?.trim().toLowerCase();
    return memberships
      .map((m, i) => {
        const conv = m.conversation as any;
        const others = conv.participants.filter((p) => p.employeeId !== employeeId);
        const last = conv.messages[0];
        const memberNames = conv.participants.map((p) => this.nameOf(p.employee));
        return {
          id: conv.id,
          type: conv.type,
          title:
            conv.type === 'GROUP'
              ? conv.title
              : others.length > 0
                ? this.nameOf(others[0].employee)
                : 'You',
          subtitle:
            conv.type === 'GROUP'
              ? `${conv.participants.length} members`
              : others[0]?.employee?.designation?.name || others[0]?.employee?.email || '',
          avatar: conv.type === 'DIRECT' ? others[0]?.employee?.profilePhoto || null : null,
          participants: conv.participants.map((p) => ({
            id: p.employeeId,
            name: this.nameOf(p.employee),
            photo: p.employee.profilePhoto,
            email: p.employee.email,
            role: p.employee.role,
            isAdmin: p.isAdmin,
          })),
          memberNames,
          lastMessage: last
            ? {
                id: last.id,
                body: last.body,
                senderId: last.senderId,
                senderName: this.nameOf(last.sender),
                mine: last.senderId === employeeId,
                createdAt: last.createdAt,
                hasAttachment: last.attachments.length > 0,
              }
            : null,
          unreadCount: unreadCounts[i],
          isPinned: m.isPinned,
          isMuted: m.isMuted,
          isAdmin: m.isAdmin,
          updatedAt: conv.updatedAt,
        };
      })
      .filter((c) => {
        if (!term) return true;
        return (
          (c.title || '').toLowerCase().includes(term) ||
          c.memberNames.some((n: string) => n.toLowerCase().includes(term)) ||
          (c.lastMessage?.body || '').toLowerCase().includes(term)
        );
      });
  }

  async createDirect(companyId: string, meId: string, otherEmployeeId: string) {
    if (otherEmployeeId === meId) {
      throw new BadRequestException('You cannot start a conversation with yourself');
    }
    const other = await this.prisma.employee.findFirst({
      where: {
        id: otherEmployeeId,
        companyId,
        employmentStatus: { in: ['ACTIVE', 'NOTICE_PERIOD'] },
      },
    });
    if (!other) throw new NotFoundException('Colleague not found');

    // Deduplicate: find a DIRECT conversation with exactly these 2 participants
    const sortedPair = [meId, otherEmployeeId].sort();
    const mine = await this.prisma.conversationParticipant.findMany({
      where: { employeeId: meId, conversation: { companyId, type: 'DIRECT' } },
      select: { conversationId: true },
    });
    for (const m of mine) {
      const participants = await this.prisma.conversationParticipant.findMany({
        where: { conversationId: m.conversationId },
        select: { employeeId: true },
      });
      const ids = participants.map((p) => p.employeeId).sort();
      if (ids.length === 2 && ids[0] === sortedPair[0] && ids[1] === sortedPair[1]) {
        return this.prisma.conversation.findUnique({ where: { id: m.conversationId } });
      }
    }

    return this.prisma.conversation.create({
      data: {
        companyId,
        type: 'DIRECT',
        createdBy: meId,
        participants: {
          create: [
            { employeeId: meId, isAdmin: true },
            { employeeId: otherEmployeeId },
          ],
        },
      },
    });
  }

  async createGroup(
    companyId: string,
    meId: string,
    title: string,
    memberIds: string[],
  ) {
    const unique = Array.from(new Set(memberIds.filter((id) => id !== meId)));
    if (unique.length < 1) {
      throw new BadRequestException('A group needs at least one other member');
    }
    const members = await this.prisma.employee.findMany({
      where: { id: { in: unique }, companyId },
      select: { id: true },
    });
    if (members.length !== unique.length) {
      throw new BadRequestException('One or more members are not in your company');
    }
    return this.prisma.conversation.create({
      data: {
        companyId,
        type: 'GROUP',
        title,
        createdBy: meId,
        participants: {
          create: [
            { employeeId: meId, isAdmin: true },
            ...members.map((m) => ({ employeeId: m.id })),
          ],
        },
      },
    });
  }

  async addMembers(
    companyId: string,
    conversationId: string,
    meId: string,
    memberIds: string[],
  ) {
    const conv = await this.getConversationOrThrow(companyId, conversationId);
    if (conv.type !== 'GROUP')
      throw new BadRequestException('Only groups can have members added');
    if (!conv.participants.some((p) => p.employeeId === meId))
      throw new ForbiddenException('Not a participant');
    const unique = Array.from(new Set(memberIds)).filter(
      (id) => !conv.participants.some((p) => p.employeeId === id),
    );
    if (unique.length === 0) return conv;
    await this.prisma.conversationParticipant.createMany({
      data: unique.map((employeeId) => ({ conversationId, employeeId })),
    });
    return this.prisma.conversation.findUnique({ where: { id: conversationId } });
  }

  async leaveGroup(companyId: string, conversationId: string, meId: string) {
    const conv = await this.getConversationOrThrow(companyId, conversationId);
    if (conv.type !== 'GROUP')
      throw new BadRequestException('You cannot leave a direct chat');
    if (!conv.participants.some((p) => p.employeeId === meId))
      throw new ForbiddenException('Not a participant');
    await this.prisma.conversationParticipant.deleteMany({
      where: { conversationId, employeeId: meId },
    });
    return { ok: true };
  }

  // ---------- group admin operations ----------

  private async requireGroupAdmin(companyId: string, conversationId: string, meId: string) {
    const conv = await this.getConversationOrThrow(companyId, conversationId);
    if (conv.type !== 'GROUP')
      throw new BadRequestException('Only group chats support this action');
    const me = conv.participants.find((p) => p.employeeId === meId);
    if (!me) throw new ForbiddenException('Not a participant');
    if (!me.isAdmin && conv.createdBy !== meId)
      throw new ForbiddenException('Only a group admin can do this');
    return conv;
  }

  /** Admin deletes the whole group for everyone (and all its messages). */
  async deleteGroup(companyId: string, conversationId: string, meId: string) {
    const conv = await this.requireGroupAdmin(companyId, conversationId, meId);
    await this.prisma.conversation.delete({ where: { id: conv.id } });
    return { ok: true };
  }

  /** Admin renames the group. */
  async renameGroup(
    companyId: string,
    conversationId: string,
    meId: string,
    title: string,
  ) {
    const conv = await this.requireGroupAdmin(companyId, conversationId, meId);
    if (!title?.trim()) throw new BadRequestException('Group name is required');
    await this.prisma.conversation.update({
      where: { id: conv.id },
      data: { title: title.trim() },
    });
    return { ok: true, title: title.trim() };
  }

  /** Admin removes a member from the group. */
  async removeMember(
    companyId: string,
    conversationId: string,
    meId: string,
    memberId: string,
  ) {
    const conv = await this.requireGroupAdmin(companyId, conversationId, meId);
    if (memberId === meId)
      throw new BadRequestException('Use "Leave group" to remove yourself');
    const removed = await this.prisma.conversationParticipant.deleteMany({
      where: { conversationId, employeeId: memberId },
    });
    if (removed.count === 0) throw new NotFoundException('Member not found in this group');
    return { ok: true };
  }

  /** Admin promotes/demotes another member. */
  async setMemberAdmin(
    companyId: string,
    conversationId: string,
    meId: string,
    memberId: string,
    isAdmin: boolean,
  ) {
    const conv = await this.requireGroupAdmin(companyId, conversationId, meId);
    if (memberId === meId)
      throw new BadRequestException('You are already an admin of this group');
    const updated = await this.prisma.conversationParticipant.updateMany({
      where: { conversationId, employeeId: memberId },
      data: { isAdmin },
    });
    if (updated.count === 0) throw new NotFoundException('Member not found in this group');
    return { ok: true };
  }

  // ---------- per-user conversation preferences ----------

  async togglePin(companyId: string, conversationId: string, meId: string) {
    const member = await this.prisma.conversationParticipant.findFirst({
      where: { conversationId, employeeId: meId, conversation: { companyId } },
    });
    if (!member) throw new ForbiddenException('Not a participant');
    const updated = await this.prisma.conversationParticipant.update({
      where: { id: member.id },
      data: { isPinned: !member.isPinned },
    });
    return { ok: true, isPinned: updated.isPinned };
  }

  async toggleMute(companyId: string, conversationId: string, meId: string) {
    const member = await this.prisma.conversationParticipant.findFirst({
      where: { conversationId, employeeId: meId, conversation: { companyId } },
    });
    if (!member) throw new ForbiddenException('Not a participant');
    const updated = await this.prisma.conversationParticipant.update({
      where: { id: member.id },
      data: { isMuted: !member.isMuted },
    });
    return { ok: true, isMuted: updated.isMuted };
  }

  // ---------- messages ----------

  private async getConversationOrThrow(companyId: string, conversationId: string) {
    const conv = await this.prisma.conversation.findFirst({
      where: { id: conversationId, companyId },
      include: {
        participants: {
          include: { employee: { select: EMPLOYEE_SELECT } },
        },
      },
    });
    if (!conv) throw new NotFoundException('Conversation not found');
    return conv;
  }

  private assertParticipant(conv: any, employeeId: string) {
    if (!conv.participants.some((p) => p.employeeId === employeeId)) {
      throw new ForbiddenException('You are not a participant of this conversation');
    }
  }

  async getMessages(
    companyId: string,
    conversationId: string,
    employeeId: string,
    before?: string,
    limit = 50,
  ) {
    const conv = await this.getConversationOrThrow(companyId, conversationId);
    this.assertParticipant(conv, employeeId);

    const take = Math.min(Math.max(Number(limit) || 50, 1), 100);
    const where: any = { conversationId, isDeleted: false };
    if (before) {
      const d = new Date(before);
      if (!isNaN(d.getTime())) where.createdAt = { lt: d };
    }
    const messages = await this.prisma.message.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take,
      include: {
        sender: { select: EMPLOYEE_SELECT },
        attachments: true,
        reactions: { include: { employee: { select: { id: true, firstName: true, lastName: true } } } },
        replyTo: {
          include: { sender: { select: { id: true, firstName: true, lastName: true } } },
        },
      },
    });

    const partner = conv.participants.find((p) => p.employeeId !== employeeId);

    return {
      conversation: {
        id: conv.id,
        type: conv.type,
        title:
          conv.type === 'GROUP'
            ? conv.title
            : this.nameOf(partner?.employee || conv.participants[0].employee),
        participants: conv.participants.map((p) => ({
          id: p.employeeId,
          name: this.nameOf(p.employee),
          email: p.employee.email,
          photo: p.employee.profilePhoto,
          designation: p.employee.designation?.name || null,
          department: p.employee.department?.name || null,
          isAdmin: p.isAdmin,
        })),
      },
      messages: messages.reverse().map((m) => this.serializeMessage(m, employeeId)),
      hasMore: messages.length === take,
    };
  }

  private serializeMessage(m: any, viewerId: string) {
    // group reactions by emoji
    const reactionMap = new Map<string, any>();
    for (const r of m.reactions || []) {
      const entry = reactionMap.get(r.emoji) || { emoji: r.emoji, count: 0, mine: false, names: [] };
      entry.count += 1;
      if (r.employeeId === viewerId) entry.mine = true;
      entry.names.push(this.nameOf(r.employee));
      reactionMap.set(r.emoji, entry);
    }
    return {
      id: m.id,
      conversationId: m.conversationId,
      body: m.isDeleted ? '' : m.body,
      isDeleted: m.isDeleted,
      editedAt: m.editedAt,
      createdAt: m.createdAt,
      mine: m.senderId === viewerId,
      sender: {
        id: m.sender.id,
        name: this.nameOf(m.sender),
        photo: m.sender.profilePhoto,
      },
      replyTo: m.replyTo
        ? {
            id: m.replyTo.id,
            senderName: this.nameOf(m.replyTo.sender),
            body: m.replyTo.isDeleted ? '' : m.replyTo.body,
            hasAttachment: (m.replyTo.attachments || []).length > 0,
          }
        : null,
      reactions: Array.from(reactionMap.values()),
      attachments: m.attachments,
    };
  }

  async sendMessage(
    companyId: string,
    conversationId: string,
    meId: string,
    body: string,
    files: Array<{
      fileName: string;
      fileUrl: string;
      mimeType?: string;
      sizeBytes?: number;
    }>,
    replyToId?: string,
  ) {
    const conv = await this.getConversationOrThrow(companyId, conversationId);
    this.assertParticipant(conv, meId);
    if (!body?.trim() && (!files || files.length === 0)) {
      throw new BadRequestException('Message cannot be empty');
    }
    if (replyToId) {
      const parent = await this.prisma.message.findFirst({
        where: { id: replyToId, conversationId, isDeleted: false },
      });
      if (!parent) throw new BadRequestException('Message being replied to was not found');
    }

    const me = conv.participants.find((p) => p.employeeId === meId);
    const message = await this.prisma.message.create({
      data: {
        conversationId,
        senderId: meId,
        body: body?.trim() || '',
        replyToId: replyToId || null,
        attachments: files?.length
          ? {
              create: files.map((f) => ({
                fileName: f.fileName,
                fileUrl: f.fileUrl,
                mimeType: f.mimeType || null,
                sizeBytes: f.sizeBytes || null,
              })),
            }
          : undefined,
      },
      include: { sender: { select: EMPLOYEE_SELECT }, attachments: true },
    });

    // Bump conversation ordering
    await this.prisma.conversation.update({
      where: { id: conversationId },
      data: { updatedAt: new Date() },
    });

    // Notify other participants (best-effort)
    const preview = body?.trim()
      ? body.trim().slice(0, 90)
      : files?.length
        ? `[file] ${files.length} file${files.length > 1 ? 's' : ''} shared`
        : '';
    for (const p of conv.participants) {
      if (p.employeeId === meId) continue;
      try {
        await this.notifications.sendInternalNotification(
          companyId,
          p.employeeId,
          conv.type === 'GROUP'
            ? conv.title || 'Group chat'
            : me
              ? this.nameOf(me.employee)
              : 'Colleague',
          preview,
          'SYSTEM',
          `/workspace/messages?c=${conversationId}`,
        );
      } catch {
        // notification is best-effort; never block the message send
      }
    }

    return this.serializeMessage(message, meId);
  }

  async markRead(companyId: string, conversationId: string, employeeId: string) {
    await this.getConversationOrThrow(companyId, conversationId);
    await this.prisma.conversationParticipant.updateMany({
      where: { conversationId, employeeId },
      data: { lastReadAt: new Date() },
    });
    return { ok: true };
  }

  /** Add a reaction if missing, remove it if already present (toggle). */
  async toggleReaction(
    companyId: string,
    messageId: string,
    employeeId: string,
    emoji: string,
  ) {
    if (!emoji?.trim()) throw new BadRequestException('emoji is required');
    const message = await this.prisma.message.findFirst({
      where: { id: messageId, conversation: { companyId }, isDeleted: false },
      include: { conversation: { include: { participants: { select: { employeeId: true } } } } },
    });
    if (!message) throw new NotFoundException('Message not found');
    if (!message.conversation.participants.some((p) => p.employeeId === employeeId)) {
      throw new ForbiddenException('Not a participant');
    }
    const existing = await this.prisma.messageReaction.findUnique({
      where: {
        messageId_employeeId_emoji: { messageId, employeeId, emoji: emoji.trim() },
      },
    });
    if (existing) {
      await this.prisma.messageReaction.delete({ where: { id: existing.id } });
      return { ok: true, action: 'REMOVED' };
    }
    await this.prisma.messageReaction.create({
      data: { messageId, employeeId, emoji: emoji.trim() },
    });
    return { ok: true, action: 'ADDED' };
  }

  /** Sender edits their own message (shows an "edited" marker). */
  async editMessage(
    companyId: string,
    messageId: string,
    employeeId: string,
    body: string,
  ) {
    if (!body?.trim()) throw new BadRequestException('Message cannot be empty');
    const message = await this.prisma.message.findFirst({
      where: { id: messageId, conversation: { companyId } },
    });
    if (!message) throw new NotFoundException('Message not found');
    if (message.senderId !== employeeId)
      throw new ForbiddenException('You can only edit your own messages');
    if (message.isDeleted) throw new BadRequestException('Message was deleted');
    await this.prisma.message.update({
      where: { id: messageId },
      data: { body: body.trim(), editedAt: new Date() },
    });
    return { ok: true };
  }

  async deleteMessage(companyId: string, messageId: string, employeeId: string) {
    const message = await this.prisma.message.findFirst({
      where: { id: messageId, conversation: { companyId } },
    });
    if (!message) throw new NotFoundException('Message not found');
    if (message.senderId !== employeeId) {
      throw new ForbiddenException('You can only delete your own messages');
    }
    await this.prisma.message.update({
      where: { id: messageId },
      data: { isDeleted: true, body: '' },
    });
    return { ok: true };
  }

  async unreadCount(companyId: string, employeeId: string) {
    const memberships = await this.prisma.conversationParticipant.findMany({
      where: { employeeId, conversation: { companyId } },
      select: { conversationId: true, lastReadAt: true },
    });
    let total = 0;
    await Promise.all(
      memberships.map(async (m) => {
        const where: any = {
          conversationId: m.conversationId,
          isDeleted: false,
          senderId: { not: employeeId },
        };
        if (m.lastReadAt) where.createdAt = { gt: m.lastReadAt };
        const c = await this.prisma.message.count({ where });
        total += c;
      }),
    );
    return { count: total };
  }

  async listContacts(companyId: string, meId: string, q?: string) {
    const where: any = {
      companyId,
      id: { not: meId },
      employmentStatus: { in: ['ACTIVE', 'NOTICE_PERIOD'] },
    };
    if (q?.trim()) {
      const term = q.trim();
      where.OR = [
        { firstName: { contains: term, mode: 'insensitive' } },
        { lastName: { contains: term, mode: 'insensitive' } },
        { email: { contains: term, mode: 'insensitive' } },
      ];
    }
    const employees = await this.prisma.employee.findMany({
      where,
      select: EMPLOYEE_SELECT,
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
      take: 200,
    });
    return employees.map((e) => ({
      id: e.id,
      name: this.nameOf(e),
      email: e.email,
      photo: e.profilePhoto,
      role: e.role,
      designation: e.designation?.name || null,
      department: e.department?.name || null,
    }));
  }
}
