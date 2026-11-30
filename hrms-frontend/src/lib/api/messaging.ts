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
  updatedAt: string;
}

export interface Attachment {
  id: string;
  fileName: string;
  fileUrl: string;
  mimeType: string | null;
  sizeBytes: number | null;
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  body: string;
  isDeleted: boolean;
  createdAt: string;
  mine: boolean;
  sender: { id: string; name: string; photo: string | null };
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
    }>;
  };
  messages: ChatMessage[];
  hasMore: boolean;
}

export const messagingApi = {
  listConversations: () =>
    api.get<ConversationSummary[]>("/messaging/conversations").then((r) => r.data),
  createDirect: (employeeId: string) =>
    api.post("/messaging/conversations/direct", { employeeId }).then((r) => r.data),
  createGroup: (title: string, memberIds: string[]) =>
    api.post("/messaging/conversations/group", { title, memberIds }).then((r) => r.data),
  addMembers: (conversationId: string, memberIds: string[]) =>
    api.post(`/messaging/conversations/${conversationId}/members`, { memberIds }),
  leaveGroup: (conversationId: string) =>
    api.post(`/messaging/conversations/${conversationId}/leave`),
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
  ): Promise<ChatMessage> => {
    const fd = new FormData();
    fd.append("body", body);
    (files || []).forEach((f) => fd.append("files", f));
    const res = await api.post(`/messaging/conversations/${conversationId}/messages`, fd, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return res.data;
  },
  markRead: (conversationId: string) =>
    api.post(`/messaging/conversations/${conversationId}/read`),
  deleteMessage: (messageId: string) => api.delete(`/messaging/messages/${messageId}`),
  unreadCount: () =>
    api.get<{ count: number }>("/messaging/unread-count").then((r) => r.data.count),
  contacts: (q?: string) =>
    api
      .get<Contact[]>("/messaging/contacts", { params: q ? { q } : undefined })
      .then((r) => r.data),
};

/** Resolve an attachment URL through the deployment gateway. */
export const fileUrl = (path: string) => gwUrl(path);
