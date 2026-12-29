export type Role = "owner" | "admin" | "agent";
export type Status = "open" | "pending" | "closed";
export type Priority = "normal" | "high" | "urgent";
export interface Staff {
  _id: string;
  name: string;
  email: string;
  role: Role;
  status: string;
  avatar?: string;
  availability?: "available" | "away";
}
export interface Customer {
  _id: string;
  name: string;
  email?: string;
  phone?: string;
  avatar?: string;
}
export interface LandingConfig {
  title: string;
  description: string;
  services: { title: string; description: string }[];
  contact?: string;
  socials?: { label: string; url: string }[];
  profile?: PublicProfile;
}
export interface PublicProfile {
  displayName?: string;
  handle?: string;
  avatarUrl?: string;
  coverUrl?: string;
  telegram?: string;
  photos?: { url: string; caption?: string }[];
}
export interface Tenant {
  _id: string;
  name: string;
  slug: string;
  logo?: string;
  primaryColor: string;
  secondaryColor: string;
  landingConfig: LandingConfig;
  chatConfig?: { welcome?: string };
  settings?: { autoAssign?: boolean };
}
export interface Conversation {
  _id: string;
  customerId: string;
  assignedTo?: string | null;
  status: Status;
  priority: Priority;
  tags: string[];
  lastMessage?: string;
  lastMessageAt: string;
  unreadCount: number;
  customer?: Customer;
  createdAt: string;
}
export interface Attachment {
  _id: string;
  filename: string;
  mimeType: string;
  size: number;
}
export interface Message {
  _id: string;
  conversationId: string;
  senderId: string;
  senderType: "customer" | "agent" | "bot";
  type: "text" | "image" | "file";
  content: string;
  attachments: Attachment[];
  clientMessageId: string;
  createdAt: string;
  deliveredAt?: string;
  readAt?: string;
}
export interface Note {
  _id: string;
  actorId: string;
  content: string;
  createdAt: string;
}
export type Page<T> = { items: T[]; nextCursor: string | null };
export interface SendMessage {
  conversationId: string;
  clientMessageId: string;
  content: string;
  attachmentIds?: string[];
}
export type Ack<T> = { ok: true; data: T } | { ok: false; error: string };
export interface ServerEvents {
  "message:new": (m: Message) => void;
  "message:read:update": (m: Message) => void;
  "conversation:new": (c: Conversation) => void;
  "conversation:updated": (c: Conversation) => void;
  "conversation:assigned": (c: Conversation) => void;
  "conversation:closed": (c: Conversation) => void;
  "typing:start": (p: { conversationId: string; senderType: string }) => void;
  "typing:stop": (p: { conversationId: string; senderType: string }) => void;
  "presence:update": (p: { userId: string; online: boolean }) => void;
  "note:new": (p: { conversationId: string; note: Note }) => void;
}
export interface ClientEvents {
  "message:send": (p: SendMessage, ack: (a: Ack<Message>) => void) => void;
  "message:delivered": (
    p: { conversationId: string; messageId: string },
    ack: (a: Ack<Message>) => void,
  ) => void;
  "message:read": (
    p: { conversationId: string; messageId: string },
    ack: (a: Ack<Message>) => void,
  ) => void;
  "typing:start": (p: { conversationId: string }) => void;
  "typing:stop": (p: { conversationId: string }) => void;
  "conversation:view": (p: { conversationId: string | null }) => void;
}
