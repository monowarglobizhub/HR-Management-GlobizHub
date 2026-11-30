import api from "../api";
import { gwUrl } from "../gateway";

export interface Contact {
  id: string;
  name: string;
  email: string;
  photo: string | null;
  role: string;
  designation: string | null;
  department: string | null;
}

export interface ConversationSummary {
  id: string;
  type: "DIRECT" | "GROUP";
  title: string;
  subtitle: string;
  avatar: string | null;
  participants: Array<{
    id: string;
    name: string;
    photo: string | null;
    email: string;
    role: string;
    isAdmin: boolean;
  }>;
  lastMessage: {
    id: string;
    body: string;
    senderId: string;
    senderName: string;
    mine: boolean;
    createdAt: string;
    hasAttachment: boolean;
  } | null;
  unreadCount: number;
  isPinned?: boolean;
  isMuted?: boolean;
  isAdmin?: boolean;
  updatedAt: string;
}

export interface Attachment {
  id: string;
  fileName: string;
  fileUrl: string;
  mimeType: string | null;
  sizeBytes: number | null;
}

export interface Reaction {
  emoji: string;
  count: number;
  mine: boolean;
  names: string[];
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  body: string;
  isDeleted: boolean;
  editedAt: string | null;
  createdAt: string;
  mine: boolean;
  sender: { id: string; name: string; photo: string | null };
  replyTo: {
    id: string;
    senderName: string;
    body: string;
    hasAttachment: boolean;
  } | null;
  reactions: Reaction[];
  attachments: Attachment[];
}

export interface ThreadPayload {
  conversation: {
    id: string;
    type: "DIRECT" | "GROUP";
    title: string;
    participants: Array<{
      id: string;
      name: string;
      email: string;
      photo: string | null;
      designation: string | null;
      department: string | null;
      isAdmin: boolean;
    }>;
  };
  messages: ChatMessage[];
  hasMore: boolean;
}

export const messagingApi = {
  listConversations: (q?: string) =>
    api
      .get<ConversationSummary[]>("/messaging/conversations", {
        params: q ? { q } : undefined,
      })
      .then((r) => r.data),
  createDirect: (employeeId: string) =>
    api.post("/messaging/conversations/direct", { employeeId }).then((r) => r.data),
  createGroup: (title: string, memberIds: string[]) =>
    api.post("/messaging/conversations/group", { title, memberIds }).then((r) => r.data),
  addMembers: (conversationId: string, memberIds: string[]) =>
    api.post(`/messaging/conversations/${conversationId}/members`, { memberIds }),
  removeMember: (conversationId: string, employeeId: string) =>
    api.delete(`/messaging/conversations/${conversationId}/members/${employeeId}`),
  setMemberAdmin: (conversationId: string, employeeId: string, isAdmin: boolean) =>
    api.post(`/messaging/conversations/${conversationId}/members/${employeeId}/admin`, {
      isAdmin,
    }),
  renameGroup: (conversationId: string, title: string) =>
    api.patch(`/messaging/conversations/${conversationId}`, { title }),
  deleteGroup: (conversationId: string) =>
    api.delete(`/messaging/conversations/${conversationId}`),
  leaveGroup: (conversationId: string) =>
    api.post(`/messaging/conversations/${conversationId}/leave`),
  togglePin: (conversationId: string) =>
    api.post(`/messaging/conversations/${conversationId}/pin`),
  toggleMute: (conversationId: string) =>
    api.post(`/messaging/conversations/${conversationId}/mute`),
  getMessages: (conversationId: string, before?: string, limit = 50) =>
    api
      .get<ThreadPayload>(`/messaging/conversations/${conversationId}/messages`, {
        params: before ? { before, limit } : { limit },
      })
      .then((r) => r.data),
  sendMessage: async (
    conversationId: string,
    body: string,
    files?: File[],
    replyToId?: string,
  ): Promise<ChatMessage> => {
    const fd = new FormData();
    fd.append("body", body);
    if (replyToId) fd.append("replyToId", replyToId);
    (files || []).forEach((f) => fd.append("files", f));
    const res = await api.post(`/messaging/conversations/${conversationId}/messages`, fd, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return res.data;
  },
  markRead: (conversationId: string) =>
    api.post(`/messaging/conversations/${conversationId}/read`),
  deleteMessage: (messageId: string) => api.delete(`/messaging/messages/${messageId}`),
  editMessage: (messageId: string, body: string) =>
    api.patch(`/messaging/messages/${messageId}`, { body }),
  toggleReaction: (messageId: string, emoji: string) =>
    api.post(`/messaging/messages/${messageId}/reactions`, { emoji }),
  unreadCount: () =>
    api.get<{ count: number }>("/messaging/unread-count").then((r) => r.data.count),
  contacts: (q?: string) =>
    api
      .get<Contact[]>("/messaging/contacts", { params: q ? { q } : undefined })
      .then((r) => r.data),
};

/** Resolve an attachment URL through the deployment gateway. */
export const fileUrl = (path: string) => gwUrl(path);
