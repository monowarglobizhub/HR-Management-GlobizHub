"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  MessageSquare,
  Plus,
  Search,
  Send,
  Paperclip,
  Users,
  X,
  Trash2,
  Loader2,
  Download,
  FileText,
  ArrowLeft,
  UserPlus,
  LogOut,
  Pin,
  PinOff,
  BellOff,
  Bell,
  Smile,
  Reply,
  Pencil,
  Info,
  ShieldCheck,
  Check,
  Image as ImageIcon,
  MoreVertical,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import ModuleGate from "@/components/ModuleGate";
import { useToast } from "@/components/ToastProvider";
import EmojiPicker, { QUICK_EMOJIS } from "@/components/chat/EmojiPicker";
import {
  messagingApi,
  fileUrl,
  ConversationSummary,
  ChatMessage,
  Contact,
  ThreadPayload,
} from "@/lib/api/messaging";

const initials = (name: string) =>
  (name || "")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((n) => n[0]?.toUpperCase())
    .join("");

const timeFmt = (d: string) =>
  new Date(d).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

const dayLabel = (d: string) => {
  const date = new Date(d);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (same(date, today)) return "Today";
  if (same(date, yesterday)) return "Yesterday";
  return date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};

const clockFmt = (d: string) =>
  new Date(d).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });

const fmtSize = (bytes: number | null | undefined) => {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const AVATAR_COLORS = [
  "bg-blue-500/20 text-blue-600",
  "bg-emerald-500/20 text-emerald-600",
  "bg-purple-500/20 text-purple-600",
  "bg-amber-500/20 text-amber-600",
  "bg-rose-500/20 text-rose-600",
  "bg-cyan-500/20 text-cyan-600",
];

function colorFor(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

const isImage = (mime: string | null, name: string) =>
  (mime || "").startsWith("image/") || /\.(png|jpe?g|gif|webp|bmp|svg)$/i.test(name || "");

function MessagesPageInner() {
  const { toast } = useToast();

  const [loading, setLoading] = useState(true);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [thread, setThread] = useState<ThreadPayload | null>(null);
  const [threadLoading, setThreadLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [search, setSearch] = useState("");
  const [mobileThreadOpen, setMobileThreadOpen] = useState(false);

  // composer extras
  const [showEmoji, setShowEmoji] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [reactionFor, setReactionFor] = useState<string | null>(null); // message id with emoji picker open

  // group info panel
  const [showGroupInfo, setShowGroupInfo] = useState(false);
  // v3.7: quick group management from the header menu
  const [confirmGroupDelete, setConfirmGroupDelete] = useState(false);
  const [headerPanel, setHeaderPanel] = useState<string | null>(null);

  // new chat / group dialogs
  const [showNewChat, setShowNewChat] = useState(false);
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [contactSearch, setContactSearch] = useState("");
  const [groupTitle, setGroupTitle] = useState("");
  const [groupMembers, setGroupMembers] = useState<string[]>([]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const editInputRef = useRef<HTMLTextAreaElement>(null);

  // v3.9.7: deep link support — /workspace/messages?c=<conversationId> opens
  // that conversation directly (used by Peer Talk message notifications).
  useEffect(() => {
    try {
      const c = new URLSearchParams(window.location.search).get("c");
      if (c) setActiveId(c);
    } catch {
      /* private mode — ignore */
    }
  }, []);

  const loadConversations = useCallback(async (q?: string) => {
    try {
      const list = await messagingApi.listConversations(q);
      setConversations(list);
      return list;
    } catch {
      return null;
    }
  }, []);

  const loadThread = useCallback(
    async (id: string, quiet = false) => {
      if (!quiet) setThreadLoading(true);
      try {
        const data = await messagingApi.getMessages(id);
        setThread(data);
        // mark read so unread badges clear
        messagingApi.markRead(id).catch(() => {});
      } catch {
        if (!quiet) toast({ title: "Could not load conversation", variant: "destructive" });
      } finally {
        if (!quiet) setThreadLoading(false);
      }
    },
    [toast],
  );

  useEffect(() => {
    (async () => {
      const list = await loadConversations();
      setLoading(false);
      if (list && list.length > 0) setActiveId(list[0].id);
    })();
  }, [loadConversations]);

  // Load thread when active conversation changes
  useEffect(() => {
    if (activeId) loadThread(activeId);
  }, [activeId, loadThread]);

  // Polling: refresh thread + conversation list every 5s
  useEffect(() => {
    const t = setInterval(async () => {
      if (!activeId) return;
      await loadThread(activeId, true);
      await loadConversations();
    }, 5000);
    return () => clearInterval(t);
  }, [activeId, loadThread, loadConversations]);

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [thread?.messages.length, activeId]);

  // Esc closes emoji picker / cancels edit / cancels reply
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowEmoji(false);
        setReactionFor(null);
        if (editingId) cancelEdit();
        if (replyTo) setReplyTo(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [editingId, replyTo]);

  const openConversation = (id: string) => {
    setActiveId(id);
    setMobileThreadOpen(true);
  };

  const startDirect = async (employeeId: string) => {
    try {
      const conv = (await messagingApi.createDirect(employeeId)) as { id: string };
      await loadConversations();
      setActiveId(conv.id);
      setShowNewChat(false);
      setContactSearch("");
    } catch (e: any) {
      toast({
        title: "Could not start chat",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    }
  };

  const createGroup = async () => {
    if (!groupTitle.trim() || groupMembers.length === 0) {
      toast({ title: "Pick a group name and at least one member", variant: "destructive" });
      return;
    }
    try {
      const conv = (await messagingApi.createGroup(groupTitle.trim(), groupMembers)) as {
        id: string;
      };
      await loadConversations();
      setActiveId(conv.id);
      setShowNewGroup(false);
      setGroupTitle("");
      setGroupMembers([]);
    } catch (e: any) {
      toast({
        title: "Could not create group",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    }
  };

  const openNewChatDialog = async () => {
    setShowNewChat(true);
    try {
      setContacts(await messagingApi.contacts());
    } catch {
      toast({ title: "Could not load colleagues", variant: "destructive" });
    }
  };

  const send = async () => {
    if (!activeId || sending) return;
    if (editingId) return saveEdit();
    if (!draft.trim() && files.length === 0) return;
    setSending(true);
    try {
      await messagingApi.sendMessage(activeId, draft.trim(), files, replyTo?.id || undefined);
      setDraft("");
      setFiles([]);
      setReplyTo(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      await loadThread(activeId, true);
      await loadConversations();
    } catch (e: any) {
      toast({
        title: "Message failed to send",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    } finally {
      setSending(false);
    }
  };

  const beginEdit = (m: ChatMessage) => {
    setEditingId(m.id);
    setDraft(m.body);
    setReplyTo(null);
    setTimeout(() => editInputRef.current?.focus(), 50);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setDraft("");
  };

  const saveEdit = async () => {
    if (!editingId || !draft.trim()) return;
    try {
      await messagingApi.editMessage(editingId, draft.trim());
      setEditingId(null);
      setDraft("");
      if (activeId) await loadThread(activeId, true);
    } catch (e: any) {
      toast({
        title: "Could not edit message",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    }
  };

  const deleteMsg = async (id: string) => {
    try {
      await messagingApi.deleteMessage(id);
      if (activeId) await loadThread(activeId, true);
      await loadConversations();
    } catch {
      toast({ title: "Could not delete message", variant: "destructive" });
    }
  };

  const react = async (messageId: string, emoji: string) => {
    setReactionFor(null);
    try {
      await messagingApi.toggleReaction(messageId, emoji);
      if (activeId) await loadThread(activeId, true);
    } catch {
      toast({ title: "Could not add reaction", variant: "destructive" });
    }
  };

  const togglePin = async (id: string) => {
    try {
      await messagingApi.togglePin(id);
      await loadConversations();
    } catch {
      toast({ title: "Could not update pin", variant: "destructive" });
    }
  };

  const toggleMute = async (id: string) => {
    try {
      await messagingApi.toggleMute(id);
      await loadConversations();
    } catch {
      toast({ title: "Could not update mute", variant: "destructive" });
    }
  };

  const filteredConversations = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return conversations;
    return conversations.filter(
      (c) =>
        c.title?.toLowerCase().includes(term) ||
        c.participants.some((p) => p.name.toLowerCase().includes(term)) ||
        (c.lastMessage?.body || "").toLowerCase().includes(term),
    );
  }, [conversations, search]);

  const filteredContacts = useMemo(() => {
    const term = contactSearch.trim().toLowerCase();
    if (!term) return contacts;
    return contacts.filter(
      (c) => c.name.toLowerCase().includes(term) || c.email.toLowerCase().includes(term),
    );
  }, [contacts, contactSearch]);

  const activeConv = conversations.find((c) => c.id === activeId) || null;

  // ---- v3.7: quick group management handlers (header menu) ----
  const reloadContacts = useCallback(async () => {
    try {
      setContacts(await messagingApi.contacts());
    } catch {
      /* ignore */
    }
  }, []);

  const quickLeaveGroup = async () => {
    if (!thread) return;
    try {
      await messagingApi.leaveGroup(thread.conversation.id);
      toast({ title: "You left the group" });
      setShowGroupInfo(false);
      setActiveId(null);
      setThread(null);
      await loadConversations();
    } catch (e: any) {
      toast({
        title: "Could not leave group",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    }
  };

  const quickDeleteGroup = async () => {
    if (!thread) return;
    try {
      await messagingApi.deleteGroup(thread.conversation.id);
      toast({ title: "Group deleted for everyone" });
      setConfirmGroupDelete(false);
      setShowGroupInfo(false);
      setActiveId(null);
      setThread(null);
      await loadConversations();
    } catch (e: any) {
      toast({
        title: "Could not delete group",
        description: e?.response?.data?.message ?? e?.message,
        variant: "destructive",
      });
    }
  };

  // group message rows with date separators
  const rows = useMemo(() => {
    if (!thread) return [] as Array<{ kind: "day"; label: string } | { kind: "msg"; m: ChatMessage }>;
    const out: Array<{ kind: "day"; label: string } | { kind: "msg"; m: ChatMessage }> = [];
    let lastDay = "";
    for (const m of thread.messages) {
      const d = dayLabel(m.createdAt);
      if (d !== lastDay) {
        out.push({ kind: "day", label: d });
        lastDay = d;
      }
      out.push({ kind: "msg", m });
    }
    return out;
  }, [thread]);

  return (
    <ModuleGate moduleKey="messaging">
      <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="rounded-xl bg-primary/10 p-2.5">
              <MessageSquare className="h-5 w-5 text-primary" />
            </div>
            <div>
              <h1 className="text-xl font-semibold tracking-tight">Peer Talk</h1>
              <p className="text-sm text-muted-foreground">
                Peer talk with colleagues — direct, groups, emoji, reactions and file sharing
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={openNewChatDialog}>
              <Plus className="mr-1.5 h-4 w-4" /> New chat
            </Button>
            <Button size="sm" onClick={() => setShowNewGroup(true)}>
              <Users className="mr-1.5 h-4 w-4" /> New group
            </Button>
          </div>
        </div>

        <Card className="overflow-hidden">
          <CardContent className="p-0">
            <div className="flex h-[calc(100vh-260px)] min-h-[480px]">
              {/* Conversation list */}
              <div
                className={`w-full shrink-0 border-r md:w-80 lg:w-96 ${
                  mobileThreadOpen ? "hidden md:block" : "block"
                }`}
              >
                <div className="border-b p-3">
                  <div className="relative">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="Search name, group or message"
                      className="pl-8"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </div>
                </div>
                <div className="h-[calc(100%-57px)] overflow-y-auto">
                  {loading ? (
                    <div className="flex items-center justify-center py-16 text-muted-foreground">
                      <Loader2 className="h-5 w-5 animate-spin" />
                    </div>
                  ) : filteredConversations.length === 0 ? (
                    <div className="px-4 py-16 text-center text-sm text-muted-foreground">
                      {search
                        ? "No conversations match your search."
                        : "No conversations yet. Start one with \"New chat\"."}
                    </div>
                  ) : (
                    filteredConversations.map((c) => (
                      <div
                        key={c.id}
                        className={`group flex w-full items-center gap-1 border-b transition hover:bg-muted/60 ${
                          c.id === activeId ? "bg-muted" : ""
                        }`}
                      >
                        <button
                          onClick={() => openConversation(c.id)}
                          className="flex min-w-0 flex-1 items-center gap-3 px-3 py-3 text-left"
                        >
                          <div className="relative shrink-0">
                            <div
                              className={`flex h-10 w-10 items-center justify-center rounded-full text-sm font-semibold ${colorFor(
                                c.id,
                              )}`}
                            >
                              {c.type === "GROUP" ? (
                                <Users className="h-4 w-4" />
                              ) : (
                                initials(c.title || "?")
                              )}
                            </div>
                            {c.isMuted && (
                              <span className="absolute -bottom-0.5 -right-0.5 rounded-full bg-background p-0.5">
                                <BellOff className="h-3 w-3 text-muted-foreground" />
                              </span>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="flex min-w-0 items-center gap-1">
                                {c.isPinned && (
                                  <Pin className="h-3 w-3 shrink-0 text-primary" />
                                )}
                                <span className="truncate font-medium">{c.title}</span>
                              </span>
                              {c.unreadCount > 0 ? (
                                <Badge className="shrink-0 bg-primary px-1.5 text-[10px] text-primary-foreground">
                                  {c.unreadCount}
                                </Badge>
                              ) : (
                                c.lastMessage && (
                                  <span className="shrink-0 text-[10px] text-muted-foreground">
                                    {clockFmt(c.lastMessage.createdAt)}
                                  </span>
                                )
                              )}
                            </div>
                            <p className="truncate text-xs text-muted-foreground">
                              {c.lastMessage
                                ? `${c.lastMessage.mine ? "You: " : c.type === "GROUP" ? (c.lastMessage.senderName || "").split(" ")[0] + ": " : ""}${
                                    c.lastMessage.body ||
                                    (c.lastMessage.hasAttachment ? "[attachment]" : "")
                                  }`
                                : c.subtitle}
                            </p>
                          </div>
                        </button>
                        {/* quick actions on hover */}
                        <div className="flex shrink-0 flex-col gap-0.5 pr-1.5 opacity-0 transition group-hover:opacity-100">
                          <button
                            onClick={() => togglePin(c.id)}
                            className="rounded p-1 hover:bg-background"
                            title={c.isPinned ? "Unpin" : "Pin to top"}
                          >
                            {c.isPinned ? (
                              <PinOff className="h-3.5 w-3.5 text-muted-foreground" />
                            ) : (
                              <Pin className="h-3.5 w-3.5 text-muted-foreground" />
                            )}
                          </button>
                          <button
                            onClick={() => toggleMute(c.id)}
                            className="rounded p-1 hover:bg-background"
                            title={c.isMuted ? "Unmute notifications" : "Mute notifications"}
                          >
                            {c.isMuted ? (
                              <Bell className="h-3.5 w-3.5 text-muted-foreground" />
                            ) : (
                              <BellOff className="h-3.5 w-3.5 text-muted-foreground" />
                            )}
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Thread */}
              <div
                className={`flex min-w-0 flex-1 flex-col ${
                  mobileThreadOpen ? "flex" : "hidden md:flex"
                }`}
              >
                {activeConv && thread ? (
                  <>
                    <div className="flex items-center gap-3 border-b px-4 py-3">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="md:hidden"
                        onClick={() => setMobileThreadOpen(false)}
                      >
                        <ArrowLeft className="h-4 w-4" />
                      </Button>
                      <div
                        className={`flex h-9 w-9 items-center justify-center rounded-full text-xs font-semibold ${colorFor(
                          thread.conversation.id,
                        )}`}
                      >
                        {thread.conversation.type === "GROUP" ? (
                          <Users className="h-4 w-4" />
                        ) : (
                          initials(thread.conversation.title || "?")
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">{thread.conversation.title}</div>
                        <div className="truncate text-xs text-muted-foreground">
                          {thread.conversation.type === "GROUP"
                            ? `${thread.conversation.participants.length} members`
                            : thread.conversation.participants.find(
                                (p) => p.id !== thread.messages[0]?.sender.id,
                              )?.designation ||
                              `${thread.conversation.participants.length} in this chat`}
                        </div>
                      </div>
                      {/* v3.7: quick actions — group management one click away */}
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          render={
                            <Button variant="ghost" size="icon" title="Conversation actions" />
                          }
                        >
                          <MoreVertical className="h-4 w-4" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-52">
                          <DropdownMenuItem onClick={() => setShowGroupInfo(true)}>
                            <Info className="mr-2 h-4 w-4" /> Conversation info
                          </DropdownMenuItem>
                          {thread.conversation.type === "GROUP" && activeConv?.isAdmin && (
                            <>
                              <DropdownMenuItem
                                onClick={() => {
                                  setHeaderPanel("rename");
                                  setShowGroupInfo(true);
                                }}
                              >
                                <Pencil className="mr-2 h-4 w-4" /> Rename group
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => {
                                setHeaderPanel("add");
                                setShowGroupInfo(true);
                              }}
                              >
                                <UserPlus className="mr-2 h-4 w-4" /> Add members
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                className="text-destructive focus:text-destructive"
                                onClick={() => setConfirmGroupDelete(true)}
                              >
                                <Trash2 className="mr-2 h-4 w-4" /> Delete group
                              </DropdownMenuItem>
                            </>
                          )}
                          {thread.conversation.type === "GROUP" && (
                            <DropdownMenuItem
                              className="text-destructive focus:text-destructive"
                              onClick={quickLeaveGroup}
                            >
                              <LogOut className="mr-2 h-4 w-4" /> Leave group
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                      <Button
                        variant="ghost"
                        size="icon"
                        title="Conversation info"
                        onClick={() => setShowGroupInfo(true)}
                      >
                        <Info className="h-4 w-4" />
                      </Button>
                    </div>

                    <div
                      ref={scrollRef}
                      className="flex-1 space-y-1.5 overflow-y-auto bg-muted/20 px-4 py-4"
                    >
                      {threadLoading ? (
                        <div className="flex justify-center py-8">
                          <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                        </div>
                      ) : thread.messages.length === 0 ? (
                        <div className="py-16 text-center text-sm text-muted-foreground">
                          No messages yet — say hello!
                        </div>
                      ) : (
                        rows.map((row, idx) =>
                          row.kind === "day" ? (
                            <div key={`day-${idx}`} className="flex justify-center py-2">
                              <span className="rounded-full bg-muted px-3 py-1 text-[11px] font-medium text-muted-foreground">
                                {row.label}
                              </span>
                            </div>
                          ) : (
                            <MessageRow
                              key={row.m.id}
                              m={row.m}
                              isGroup={thread.conversation.type === "GROUP"}
                              reactionOpen={reactionFor === row.m.id}
                              onToggleReactionPicker={(open) =>
                                setReactionFor(open ? row.m.id : null)
                              }
                              onReact={(emoji) => react(row.m.id, emoji)}
                              onReply={() => {
                                setReplyTo(row.m);
                                setEditingId(null);
                              }}
                              onEdit={() => beginEdit(row.m)}
                              onDelete={() => deleteMsg(row.m.id)}
                            />
                          ),
                        )
                      )}
                    </div>

                    {/* Composer */}
                    <div className="border-t p-3">
                      {/* reply preview */}
                      {replyTo && (
                        <div className="mb-2 flex items-center gap-2 rounded-lg border-l-4 border-primary bg-muted/60 px-3 py-2">
                          <Reply className="h-3.5 w-3.5 text-primary" />
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold">
                              Replying to {replyTo.sender.name}
                            </div>
                            <div className="truncate text-xs text-muted-foreground">
                              {replyTo.body || "[attachment]"}
                            </div>
                          </div>
                          <button onClick={() => setReplyTo(null)} title="Cancel reply">
                            <X className="h-3.5 w-3.5 text-muted-foreground hover:text-foreground" />
                          </button>
                        </div>
                      )}
                      {/* editing banner */}
                      {editingId && (
                        <div className="mb-2 flex items-center gap-2 rounded-lg border-l-4 border-amber-500 bg-amber-500/10 px-3 py-2">
                          <Pencil className="h-3.5 w-3.5 text-amber-600" />
                          <div className="flex-1 text-xs font-semibold text-amber-700 dark:text-amber-600">
                            Editing message — press Enter to save, Esc to cancel
                          </div>
                          <button onClick={cancelEdit} title="Cancel edit">
                            <X className="h-3.5 w-3.5 text-muted-foreground hover:text-foreground" />
                          </button>
                        </div>
                      )}
                      {/* attachment chips */}
                      {files.length > 0 && (
                        <div className="mb-2 flex flex-wrap gap-1.5">
                          {files.map((f, i) => (
                            <Badge key={i} variant="secondary" className="gap-1.5 py-1 pl-2.5">
                              <FileText className="h-3 w-3" />
                              <span className="max-w-[160px] truncate">{f.name}</span>
                              <button onClick={() => setFiles(files.filter((_, j) => j !== i))}>
                                <X className="h-3 w-3" />
                              </button>
                            </Badge>
                          ))}
                        </div>
                      )}
                      {/* emoji picker popover */}
                      {showEmoji && (
                        <div className="relative mb-2 flex justify-end">
                          <div className="absolute bottom-2 right-0 z-20">
                            <EmojiPicker
                              onSelect={(e) => setDraft((d) => d + e)}
                              onClose={() => setShowEmoji(false)}
                            />
                          </div>
                        </div>
                      )}
                      <div className="flex items-end gap-2">
                        <input
                          ref={fileInputRef}
                          type="file"
                          multiple
                          className="hidden"
                          onChange={(e) => setFiles(Array.from(e.target.files || []))}
                        />
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => fileInputRef.current?.click()}
                          title="Attach files"
                        >
                          <Paperclip className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => setShowEmoji((s) => !s)}
                          title="Emoji"
                          className={showEmoji ? "bg-muted" : ""}
                        >
                          <Smile className="h-4 w-4" />
                        </Button>
                        <textarea
                          ref={editInputRef}
                          className="max-h-32 min-h-[42px] flex-1 resize-none rounded-lg border bg-transparent px-3 py-2.5 text-sm outline-none focus:ring-1 focus:ring-ring"
                          placeholder={
                            editingId
                              ? "Edit your message…"
                              : "Write a message… (Enter to send, Shift+Enter for new line)"
                          }
                          rows={1}
                          value={draft}
                          onChange={(e) => setDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.shiftKey) {
                              e.preventDefault();
                              send();
                            }
                          }}
                        />
                        <Button
                          onClick={send}
                          disabled={sending || (!draft.trim() && files.length === 0)}
                        >
                          {sending ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : editingId ? (
                            <Check className="h-4 w-4" />
                          ) : (
                            <Send className="h-4 w-4" />
                          )}
                        </Button>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="flex flex-1 flex-col items-center justify-center gap-2 text-muted-foreground">
                    <MessageSquare className="h-10 w-10 opacity-40" />
                    <p className="text-sm">Select a conversation to start messaging</p>
                  </div>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Conversation info dialog (members / group admin) */}
      {thread && (
        <ConversationInfoDialog
          open={showGroupInfo}
          onOpenChange={(v) => {
            setShowGroupInfo(v);
            if (!v) setHeaderPanel(null);
          }}
          initialPanel={headerPanel}
          thread={thread}
          isAdmin={!!activeConv?.isAdmin}
          onChanged={async () => {
            await loadConversations();
            if (activeId) await loadThread(activeId, true);
          }}
          onDeleted={async () => {
            setShowGroupInfo(false);
            setActiveId(null);
            setThread(null);
            await loadConversations();
          }}
        />
      )}

      {/* v3.7: delete group confirmation (header quick menu) */}
      <Dialog open={confirmGroupDelete} onOpenChange={setConfirmGroupDelete}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Trash2 className="h-4 w-4 text-destructive" /> Delete this group?
            </DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            &ldquo;{thread?.conversation.title}&rdquo; and every message in it will be permanently removed for all members. This cannot be undone.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setConfirmGroupDelete(false)}>
              Cancel
            </Button>
            <Button variant="destructive" size="sm" onClick={quickDeleteGroup}>
              <Trash2 className="h-3.5 w-3.5 mr-1.5" /> Delete group
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* New chat dialog */}
      <Dialog open={showNewChat} onOpenChange={setShowNewChat}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Start a conversation</DialogTitle>
          </DialogHeader>
          <Input
            placeholder="Search colleagues by name or email"
            value={contactSearch}
            onChange={(e) => setContactSearch(e.target.value)}
          />
          <div className="max-h-80 space-y-1 overflow-y-auto">
            {filteredContacts.map((c) => (
              <button
                key={c.id}
                onClick={() => startDirect(c.id)}
                className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-muted"
              >
                <div
                  className={`flex h-9 w-9 items-center justify-center rounded-full text-xs font-semibold ${colorFor(
                    c.id,
                  )}`}
                >
                  {initials(c.name)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{c.name}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {c.designation || c.department || c.email}
                  </div>
                </div>
              </button>
            ))}
            {filteredContacts.length === 0 && (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No colleagues found
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* New group dialog */}
      <Dialog open={showNewGroup} onOpenChange={setShowNewGroup}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Create a group</DialogTitle>
          </DialogHeader>
          <Input
            placeholder="Group name (e.g. Payroll Team)"
            value={groupTitle}
            onChange={(e) => setGroupTitle(e.target.value)}
          />
          <Input
            placeholder="Search members"
            value={contactSearch}
            onChange={(e) => setContactSearch(e.target.value)}
          />
          <div className="max-h-64 space-y-1 overflow-y-auto">
            {filteredContacts.map((c) => (
              <label
                key={c.id}
                className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 hover:bg-muted"
              >
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-[var(--primary)]"
                  checked={groupMembers.includes(c.id)}
                  onChange={(e) =>
                    setGroupMembers(
                      e.target.checked
                        ? [...groupMembers, c.id]
                        : groupMembers.filter((id) => id !== c.id),
                    )
                  }
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{c.name}</div>
                  <div className="truncate text-xs text-muted-foreground">{c.email}</div>
                </div>
              </label>
            ))}
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setShowNewGroup(false)}>
              Cancel
            </Button>
            <Button onClick={createGroup}>Create group</Button>
          </div>
        </DialogContent>
      </Dialog>
    </ModuleGate>
  );
}

/* ---------- single message row with hover actions ---------- */

function MessageRow({
  m,
  isGroup,
  reactionOpen,
  onToggleReactionPicker,
  onReact,
  onReply,
  onEdit,
  onDelete,
}: {
  m: ChatMessage;
  isGroup: boolean;
  reactionOpen: boolean;
  onToggleReactionPicker: (open: boolean) => void;
  onReact: (emoji: string) => void;
  onReply: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const deleted = m.isDeleted;
  const edited = !deleted && !!m.editedAt;

  return (
    <div className={`group flex ${m.mine ? "justify-end" : "justify-start"}`}>
      <div className={`max-w-[78%] ${m.mine ? "items-end" : "items-start"}`}>
        {!m.mine && isGroup && !deleted && (
          <div className="mb-0.5 pl-1 text-xs font-medium text-muted-foreground">
            {m.sender.name}
          </div>
        )}
        {/* reply quote */}
        {m.replyTo && !deleted && (
          <div
            className={`mb-1 rounded-lg border-l-4 px-2.5 py-1.5 text-xs ${
              m.mine
                ? "border-primary-foreground/50 bg-primary/10"
                : "border-primary bg-muted/60"
            }`}
          >
            <span className="block font-semibold">{m.replyTo.senderName}</span>
            <span className="block truncate text-muted-foreground">
              {m.replyTo.body || "[attachment]"}
            </span>
          </div>
        )}
        <div
          className={`relative rounded-2xl px-3.5 py-2 text-sm shadow-sm ${
            deleted
              ? "italic text-muted-foreground"
              : m.mine
                ? "rounded-br-md bg-primary text-primary-foreground"
                : "rounded-bl-md border bg-background"
          }`}
        >
          {deleted ? (
            <p className="whitespace-pre-wrap break-words">This message was deleted</p>
          ) : (
            <>
              {m.body && (
                <p className="whitespace-pre-wrap break-words">{m.body}</p>
              )}
              {m.attachments.map((a) =>
                isImage(a.mimeType, a.fileName) ? (
                  <a
                    key={a.id}
                    href={fileUrl(a.fileUrl)}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1.5 block max-w-[240px] overflow-hidden rounded-lg border"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={fileUrl(a.fileUrl)}
                      alt={a.fileName}
                      className="max-h-56 w-full object-cover"
                      loading="lazy"
                    />
                  </a>
                ) : (
                  <a
                    key={a.id}
                    href={fileUrl(a.fileUrl)}
                    target="_blank"
                    rel="noreferrer"
                    className={`mt-1.5 flex max-w-[260px] items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                      m.mine
                        ? "border-primary-foreground/25 bg-primary-foreground/10 hover:bg-primary-foreground/20"
                        : "border-border bg-muted/60 hover:bg-muted"
                    }`}
                  >
                    <FileText className="h-4 w-4 shrink-0" />
                    <span className="min-w-0 flex-1 truncate">{a.fileName}</span>
                    <span className="shrink-0 opacity-70">{fmtSize(a.sizeBytes)}</span>
                    <Download className="h-3.5 w-3.5 shrink-0" />
                  </a>
                ),
              )}
              <div
                className={`mt-0.5 flex items-center gap-1.5 text-[10px] ${
                  m.mine ? "text-primary-foreground/70" : "text-muted-foreground"
                }`}
              >
                {clockFmt(m.createdAt)}
                {edited && <span className="italic">(edited)</span>}
                {m.mine && (
                  <span className="ml-1 flex items-center gap-1 opacity-0 transition group-hover:opacity-70">
                    <button onClick={onEdit} title="Edit message">
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button onClick={onDelete} title="Delete message">
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </span>
                )}
              </div>
            </>
          )}
        </div>

        {/* reactions */}
        {!deleted && m.reactions && m.reactions.length > 0 && (
          <div className={`mt-1 flex flex-wrap gap-1 ${m.mine ? "justify-end" : ""}`}>
            {m.reactions.map((r) => (
              <button
                key={r.emoji}
                onClick={() => onReact(r.emoji)}
                title={`${r.names.join(", ")} reacted ${r.emoji}`}
                className={`flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-xs transition ${
                  r.mine
                    ? "border-primary/50 bg-primary/10"
                    : "border-border bg-background hover:bg-muted"
                }`}
              >
                <span>{r.emoji}</span>
                <span className="text-[10px] font-medium text-muted-foreground">{r.count}</span>
              </button>
            ))}
          </div>
        )}

        {/* hover action bar: reply + reaction */}
        {!deleted && (
          <div
            className={`mt-0.5 flex items-center gap-0.5 ${
              m.mine ? "justify-end" : "justify-start"
            } opacity-0 transition group-hover:opacity-100`}
          >
            <button
              onClick={() => onToggleReactionPicker(!reactionOpen)}
              className="rounded-full border bg-background p-1 shadow-sm hover:bg-muted"
              title="Add reaction"
            >
              <Smile className="h-3.5 w-3.5 text-muted-foreground" />
            </button>
            <button
              onClick={onReply}
              className="rounded-full border bg-background p-1 shadow-sm hover:bg-muted"
              title="Reply"
            >
              <Reply className="h-3.5 w-3.5 text-muted-foreground" />
            </button>
          </div>
        )}

        {/* reaction picker popover */}
        {reactionOpen && (
          <div className={`mt-1 flex ${m.mine ? "justify-end" : "justify-start"}`}>
            <div className="flex items-center gap-0.5 rounded-full border bg-popover px-1.5 py-1 shadow-lg">
              {QUICK_EMOJIS.map((e) => (
                <button
                  key={e}
                  onClick={() => onReact(e)}
                  className="h-7 w-7 text-lg rounded-full hover:bg-muted transition-transform hover:scale-110"
                >
                  {e}
                </button>
              ))}
              <button
                onClick={() => onToggleReactionPicker(false)}
                className="ml-0.5 rounded-full p-1 hover:bg-muted"
                title="Close"
              >
                <X className="h-3 w-3 text-muted-foreground" />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/* ---------- conversation info + group admin ---------- */

function ConversationInfoDialog({
  open,
  onOpenChange,
  thread,
  isAdmin,
  onChanged,
  onDeleted,
  initialPanel,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  thread: ThreadPayload;
  isAdmin: boolean;
  onChanged: () => Promise<void> | void;
  onDeleted: () => Promise<void> | void;
  /** v3.7: let the header menu deep-link into a panel ("rename" | "add") */
  initialPanel?: string | null;
}) {
  const { toast } = useToast();
  const isGroup = thread.conversation.type === "GROUP";
  const [renaming, setRenaming] = useState(false);
  const [newTitle, setNewTitle] = useState(thread.conversation.title);
  const [adding, setAdding] = useState(false);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // v3.7: deep-link support — header menu can open the dialog straight into rename/add
  useEffect(() => {
    if (!open || !initialPanel) return;
    if (initialPanel === "rename") setRenaming(true);
    if (initialPanel === "add") {
      setAdding(true);
      reloadContacts();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialPanel]);
  const [busy, setBusy] = useState(false);

  const errToast = (title: string, e: any) =>
    toast({
      title,
      description: e?.response?.data?.message ?? e?.message,
      variant: "destructive",
    });

  const reloadContacts = async () => {
    try {
      setContacts(await messagingApi.contacts());
    } catch {
      /* ignore */
    }
  };

  const saveRename = async () => {
    if (!newTitle.trim()) return;
    setBusy(true);
    try {
      await messagingApi.renameGroup(thread.conversation.id, newTitle.trim());
      toast({ title: "Group renamed" });
      setRenaming(false);
      await onChanged();
    } catch (e: any) {
      errToast("Could not rename group", e);
    } finally {
      setBusy(false);
    }
  };

  const addMembers = async () => {
    if (selected.length === 0) return;
    setBusy(true);
    try {
      await messagingApi.addMembers(thread.conversation.id, selected);
      toast({ title: "Members added" });
      setAdding(false);
      setSelected([]);
      await onChanged();
    } catch (e: any) {
      errToast("Could not add members", e);
    } finally {
      setBusy(false);
    }
  };

  const removeMember = async (employeeId: string, name: string) => {
    try {
      await messagingApi.removeMember(thread.conversation.id, employeeId);
      toast({ title: `${name} removed from group` });
      await onChanged();
    } catch (e: any) {
      errToast("Could not remove member", e);
    }
  };

  const makeAdmin = async (employeeId: string, name: string, admin: boolean) => {
    try {
      await messagingApi.setMemberAdmin(thread.conversation.id, employeeId, admin);
      toast({ title: admin ? `${name} is now an admin` : `${name} is no longer an admin` });
      await onChanged();
    } catch (e: any) {
      errToast("Could not update admin", e);
    }
  };

  const leaveGroup = async () => {
    try {
      await messagingApi.leaveGroup(thread.conversation.id);
      toast({ title: "You left the group" });
      await onDeleted();
    } catch (e: any) {
      errToast("Could not leave group", e);
    }
  };

  const deleteGroup = async () => {
    setBusy(true);
    try {
      await messagingApi.deleteGroup(thread.conversation.id);
      toast({ title: "Group deleted for everyone" });
      await onDeleted();
    } catch (e: any) {
      errToast("Could not delete group", e);
      setBusy(false);
    }
  };

  const myMembership = thread.conversation.participants;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {isGroup ? <Users className="h-4 w-4" /> : <MessageSquare className="h-4 w-4" />}
            {isGroup ? "Group info" : "Conversation info"}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          {/* title block */}
          <div className="flex items-center gap-3">
            <div
              className={`flex h-12 w-12 items-center justify-center rounded-full ${colorFor(
                thread.conversation.id,
              )}`}
            >
              {isGroup ? <Users className="h-5 w-5" /> : initials(thread.conversation.title)}
            </div>
            <div className="min-w-0 flex-1">
              {renaming ? (
                <div className="flex items-center gap-1.5">
                  <Input
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && saveRename()}
                    autoFocus
                  />
                  <Button size="icon" onClick={saveRename} disabled={busy || !newTitle.trim()}>
                    <Check className="h-4 w-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    onClick={() => {
                      setRenaming(false);
                      setNewTitle(thread.conversation.title);
                    }}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              ) : (
                <>
                  <div className="truncate font-semibold">{thread.conversation.title}</div>
                  <div className="text-xs text-muted-foreground">
                    {isGroup
                      ? `${thread.conversation.participants.length} members`
                      : "Direct message"}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* members list */}
          <div className="max-h-64 space-y-1 overflow-y-auto rounded-xl border">
            {myMembership.map((p) => (
              <div
                key={p.id}
                className="flex items-center gap-3 border-b px-3 py-2 last:border-b-0"
              >
                <div
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${colorFor(
                    p.id,
                  )}`}
                >
                  {initials(p.name)}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 truncate text-sm font-medium">
                    {p.name}
                    {p.isAdmin && (
                      <Badge variant="secondary" className="px-1 py-0 text-[9px]">
                        admin
                      </Badge>
                    )}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">
                    {p.designation || p.email}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* actions */}
          <div className="flex flex-wrap gap-2">
            {isGroup && isAdmin && (
              <>
                <Button variant="outline" size="sm" onClick={() => setRenaming(true)}>
                  <Pencil className="mr-1.5 h-3.5 w-3.5" /> Rename
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setAdding(true);
                    reloadContacts();
                  }}
                >
                  <UserPlus className="mr-1.5 h-3.5 w-3.5" /> Add members
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 className="mr-1.5 h-3.5 w-3.5" /> Delete group
                </Button>
              </>
            )}
            {isGroup && !isAdmin && (
              <Button variant="destructive" size="sm" onClick={leaveGroup}>
                <LogOut className="mr-1.5 h-3.5 w-3.5" /> Leave group
              </Button>
            )}
            {isGroup && isAdmin && (
              <Button variant="outline" size="sm" onClick={leaveGroup}>
                <LogOut className="mr-1.5 h-3.5 w-3.5" /> Leave group
              </Button>
            )}
            {!isGroup && (
              <p className="text-xs text-muted-foreground">
                Direct chats cannot be deleted — you can delete individual messages instead.
              </p>
            )}
          </div>

          {/* member admin controls for group admins */}
          {isGroup && isAdmin && (
            <div className="rounded-xl border p-3">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                <ShieldCheck className="h-3.5 w-3.5" /> Manage members
              </div>
              <div className="max-h-40 space-y-1 overflow-y-auto">
                {myMembership.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-muted/60"
                  >
                    <span className="truncate text-xs font-medium">{p.name}</span>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        onClick={() => makeAdmin(p.id, p.name, !p.isAdmin)}
                        className="rounded px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground hover:bg-background"
                        title={p.isAdmin ? "Demote" : "Make admin"}
                      >
                        {p.isAdmin ? "Remove admin" : "Make admin"}
                      </button>
                      <button
                        onClick={() => removeMember(p.id, p.name)}
                        className="rounded p-1 text-muted-foreground hover:bg-background hover:text-destructive"
                        title="Remove from group"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* add members picker */}
          {adding && (
            <div className="rounded-xl border p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-muted-foreground">Add members</span>
                <button onClick={() => setAdding(false)}>
                  <X className="h-3.5 w-3.5 text-muted-foreground" />
                </button>
              </div>
              <Input
                placeholder="Search colleagues"
                className="mb-2"
                onChange={async (e) => {
                  try {
                    setContacts(await messagingApi.contacts(e.target.value));
                  } catch {
                    /* ignore */
                  }
                }}
              />
              <div className="max-h-40 space-y-1 overflow-y-auto">
                {contacts.map((c) => (
                  <label
                    key={c.id}
                    className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-muted"
                  >
                    <input
                      type="checkbox"
                      className="h-3.5 w-3.5"
                      checked={selected.includes(c.id)}
                      onChange={(e) =>
                        setSelected(
                          e.target.checked
                            ? [...selected, c.id]
                            : selected.filter((id) => id !== c.id),
                        )
                      }
                    />
                    <span className="min-w-0 flex-1 truncate text-xs">{c.name}</span>
                  </label>
                ))}
              </div>
              <Button
                size="sm"
                className="mt-2 w-full"
                onClick={addMembers}
                disabled={busy || selected.length === 0}
              >
                Add {selected.length > 0 ? `(${selected.length})` : ""}
              </Button>
            </div>
          )}

          {/* delete confirmation */}
          {confirmDelete && (
            <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-3">
              <p className="text-sm font-semibold text-destructive">Delete this group?</p>
              <p className="mt-1 text-xs text-muted-foreground">
                All members will lose access and the entire message history will be permanently
                removed. This cannot be undone.
              </p>
              <div className="mt-2.5 flex justify-end gap-2">
                <Button variant="outline" size="sm" onClick={() => setConfirmDelete(false)}>
                  Cancel
                </Button>
                <Button variant="destructive" size="sm" onClick={deleteGroup} disabled={busy}>
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Delete group"}
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export default function MessagesPage() {
  return <MessagesPageInner />;
}
