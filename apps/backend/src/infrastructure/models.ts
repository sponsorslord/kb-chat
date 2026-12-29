import mongoose, { Schema, Types } from "mongoose";
const O = Schema.Types.ObjectId;
const scoped = { tenantId: { type: O, required: true, index: true } };
const opts = { timestamps: true, versionKey: false } as const;
const tenantSchema = new Schema(
  {
    name: { type: String, required: true },
    slug: { type: String, required: true, unique: true },
    customDomain: { type: String },
    logo: String,
    primaryColor: { type: String, default: "#375fcd" },
    secondaryColor: { type: String, default: "#eef3ff" },
    landingConfig: { type: Schema.Types.Mixed, default: {} },
    chatConfig: { type: Schema.Types.Mixed, default: {} },
    settings: {
      type: Schema.Types.Mixed,
      default: () => ({ autoAssign: false }),
    },
    status: { type: String, default: "active" },
  },
  opts,
);
tenantSchema.index({ customDomain: 1 }, { unique: true, sparse: true });
const userSchema = new Schema(
  {
    ...scoped,
    name: String,
    email: String,
    // Partial unique reservation: legacy users are claimed on login without
    // blocking server startup if old tenants happen to share an email.
    loginEmail: { type: String, lowercase: true, trim: true, select: false },
    passwordHash: { type: String, select: false },
    role: { type: String, enum: ["owner", "admin", "agent"], required: true },
    avatar: String,
    status: { type: String, default: "active" },
    availability: {
      type: String,
      enum: ["available", "away"],
      default: "available",
    },
    lastSeenAt: Date,
  },
  opts,
);
userSchema.index({ tenantId: 1, email: 1 }, { unique: true });
userSchema.index({ email: 1 });
userSchema.index({ loginEmail: 1 }, { unique: true, partialFilterExpression: { loginEmail: { $type: "string" } } });
const customerSchema = new Schema(
  {
    ...scoped,
    name: String,
    email: String,
    phone: String,
    avatar: String,
    metadata: Schema.Types.Mixed,
  },
  opts,
);
customerSchema.index({ tenantId: 1, createdAt: -1 });
const conversationSchema = new Schema(
  {
    ...scoped,
    customerId: { type: O, required: true },
    assignedTo: { type: O, default: null },
    status: {
      type: String,
      enum: ["open", "pending", "closed"],
      default: "open",
    },
    priority: {
      type: String,
      enum: ["normal", "high", "urgent"],
      default: "normal",
    },
    tags: { type: [String], default: [] },
    lastMessage: String,
    lastMessageAt: { type: Date, default: Date.now },
    unreadCount: { type: Number, default: 0 },
  },
  opts,
);
conversationSchema.index({ tenantId: 1, lastMessageAt: -1, _id: -1 });
conversationSchema.index({ tenantId: 1, customerId: 1, status: 1 });
conversationSchema.index(
  { tenantId: 1, customerId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ["open", "pending"] } },
  },
);
conversationSchema.index({
  tenantId: 1,
  assignedTo: 1,
  status: 1,
  lastMessageAt: -1,
});
const msgSchema = new Schema(
  {
    ...scoped,
    conversationId: { type: O, required: true },
    senderId: { type: O, required: true },
    senderType: {
      type: String,
      enum: ["customer", "agent", "bot"],
      required: true,
    },
    type: { type: String, enum: ["text", "image", "file"], default: "text" },
    content: { type: String, default: "" },
    attachments: { type: [O], ref: "Attachment", default: [] },
    clientMessageId: { type: String, required: true },
    deliveredAt: Date,
    readAt: Date,
  },
  opts,
);
msgSchema.index({ tenantId: 1, conversationId: 1, createdAt: -1, _id: -1 });
msgSchema.index(
  { tenantId: 1, conversationId: 1, senderId: 1, clientMessageId: 1 },
  { unique: true },
);
const attachmentSchema = new Schema(
  {
    ...scoped,
    conversationId: { type: O, required: true },
    messageId: O,
    uploaderId: O,
    filename: String,
    mimeType: String,
    size: Number,
    storageKey: { type: String, required: true },
    state: { type: String, enum: ["pending", "ready"], default: "pending" },
  },
  opts,
);
attachmentSchema.index({ tenantId: 1, conversationId: 1, messageId: 1 });
const sessionSchema = new Schema(
  {
    ...scoped,
    subjectId: { type: O, required: true },
    kind: { type: String, enum: ["staff", "customer"], required: true },
    hash: { type: String, required: true, unique: true },
    mode: { type: String, enum: ["web", "pwa"] },
    expiresAt: { type: Date, required: true },
  },
  opts,
);
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
const pushSchema = new Schema(
  {
    ...scoped,
    subjectId: O,
    kind: String,
    endpoint: String,
    keys: Schema.Types.Mixed,
    channel: { type: String, enum: ["admin-pwa", "customer-web"] },
  },
  opts,
);
pushSchema.index({ tenantId: 1, subjectId: 1, endpoint: 1 }, { unique: true });
const eventSchema = new Schema(
  {
    ...scoped,
    conversationId: O,
    actorId: O,
    type: String,
    metadata: Schema.Types.Mixed,
  },
  opts,
);
eventSchema.index({ tenantId: 1, conversationId: 1, createdAt: -1 });
const noteSchema = new Schema(
  { ...scoped, conversationId: O, actorId: O, content: String },
  opts,
);
noteSchema.index({ tenantId: 1, conversationId: 1, createdAt: 1 });
export const Tenant = mongoose.model("Tenant", tenantSchema);
export const User = mongoose.model("User", userSchema);
export const Customer = mongoose.model("Customer", customerSchema);
export const Conversation = mongoose.model("Conversation", conversationSchema);
export const Message = mongoose.model("Message", msgSchema);
export const Attachment = mongoose.model("Attachment", attachmentSchema);
export const Session = mongoose.model("Session", sessionSchema);
export const PushSubscription = mongoose.model("PushSubscription", pushSchema);
export const ConversationEvent = mongoose.model(
  "ConversationEvent",
  eventSchema,
);
export const Note = mongoose.model("Note", noteSchema);
const auditSchema = new Schema(
  {
    ...scoped,
    actorId: O,
    type: String,
    resourceId: O,
    metadata: Schema.Types.Mixed,
  },
  opts,
);
auditSchema.index({ tenantId: 1, createdAt: -1 });
export const AdminAudit = mongoose.model("AdminAudit", auditSchema);
const notificationJobSchema = new Schema(
  {
    ...scoped,
    conversationId: { type: O, required: true },
    kind: {
      type: String,
      enum: ["new", "message", "assigned"],
      required: true,
    },
    recipientId: O,
    senderKind: { type: String, enum: ["staff", "customer"] },
    state: {
      type: String,
      enum: ["pending", "processing", "done", "failed"],
      default: "pending",
    },
    attempts: { type: Number, default: 0 },
    availableAt: { type: Date, required: true, default: Date.now },
    lockedUntil: Date,
    lockId: String,
    eventKey: String,
    deliveredEndpointHashes: { type: [String], default: [] },
    expiresAt: { type: Date, required: true },
  },
  opts,
);
notificationJobSchema.index({ state: 1, availableAt: 1, attempts: 1 });
notificationJobSchema.index({ state: 1, lockedUntil: 1, attempts: 1 });
notificationJobSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
notificationJobSchema.index({ tenantId: 1, eventKey: 1 }, { unique: true, partialFilterExpression: { eventKey: { $type: "string" } } });
export const NotificationJob = mongoose.model(
  "NotificationJob",
  notificationJobSchema,
);
export const models: mongoose.Model<any>[] = [
  Tenant,
  User,
  Customer,
  Conversation,
  Message,
  Attachment,
  Session,
  PushSubscription,
  ConversationEvent,
  Note,
  AdminAudit,
  NotificationJob,
];
export const oid = (v: string) => new Types.ObjectId(v);
