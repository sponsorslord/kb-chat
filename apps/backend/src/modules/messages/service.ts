import mongoose from "mongoose";
import { BadRequestException, NotFoundException } from "@nestjs/common";
import {
  Message,
  Conversation,
  Attachment,
  oid,
} from "../../infrastructure/models";
import { Actor, limit } from "../../common/security";
import {
  getConversation,
  scope,
  enrich,
  serialize,
} from "../conversations/service";
import type { Message as DTO, SendMessage } from "@kb/shared-types";
const expose = (d: unknown): DTO => serialize(d);
const populate = (a: Actor) => ({
  path: "attachments",
  select: "filename mimeType size",
  match: scope(a),
});
export async function history(
  a: Actor,
  conversationId: string,
  cursor?: string,
) {
  await getConversation(a, conversationId);
  const f: Record<string, unknown> = {
    ...scope(a),
    conversationId: oid(conversationId),
  };
  if (cursor) {
    try {
      const [date, id] = JSON.parse(
        Buffer.from(cursor, "base64url").toString(),
      );
      if (!Number.isFinite(Date.parse(date))) throw Error();
      f.$or = [
        { createdAt: { $lt: new Date(date) } },
        { createdAt: new Date(date), _id: { $lt: oid(id) } },
      ];
    } catch {
      throw new BadRequestException("Cursor inválido");
    }
  }
  const docs = await Message.find(f)
    .sort({ createdAt: -1, _id: -1 })
    .limit(51)
    .populate(populate(a))
    .lean();
  const rows = docs.slice(0, 50);
  return {
    items: rows.reverse().map(expose),
    nextCursor:
      docs.length > 50 && docs[49]
        ? Buffer.from(
            JSON.stringify([docs[49].createdAt, docs[49]._id]),
          ).toString("base64url")
        : null,
  };
}
export async function sendMessage(a: Actor, p: SendMessage) {
  await limit("msg:" + a.tenantId + ":" + a.subjectId, 50, 60);
  const c = await getConversation(a, p.conversationId);
  const find = {
    ...scope(a),
    conversationId: c._id,
    senderId: oid(a.subjectId),
    clientMessageId: p.clientMessageId,
  };
  let created = false;
  let result = await Message.findOne(find).populate(populate(a)).lean();
  if (!result) {
    if (c.status === "closed")
      throw new BadRequestException("La conversación está cerrada");
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        created = false;
        const previous = await Message.findOne(find).session(session).lean();
        if (previous) return;
        const attachmentIds = p.attachmentIds || [];
        const files = await Attachment.find({
          ...scope(a),
          conversationId: c._id,
          uploaderId: oid(a.subjectId),
          state: "ready",
          messageId: { $exists: false },
          _id: { $in: attachmentIds.map(oid) },
        })
          .session(session)
          .lean();
        if (files.length !== attachmentIds.length)
          throw new BadRequestException("Adjunto inválido o ya utilizado");
        const [m] = await Message.create(
          [
            {
              ...find,
              senderType: a.kind === "customer" ? "customer" : "agent",
              content: p.content,
              attachments: files.map((f) => f._id),
              type: files.length
                ? files.every((f) => f.mimeType?.startsWith("image/"))
                  ? "image"
                  : "file"
                : "text",
            },
          ],
          { session },
        );
        if (!m) throw new Error("No se creó mensaje");
        if (files.length)
          await Attachment.updateMany(
            { ...scope(a), _id: { $in: files.map((f) => f._id) } },
            { $set: { messageId: m._id } },
            { session },
          );
        const updated = await Conversation.updateOne(
          { ...scope(a), _id: c._id, status: { $ne: "closed" } },
          {
            $set: {
              lastMessage: p.content || "Archivo adjunto",
              lastMessageAt: m.createdAt,
            },
            ...(a.kind === "customer" ? { $inc: { unreadCount: 1 } } : {}),
          },
          { session },
        );
        if (!updated.matchedCount)
          throw new BadRequestException("La conversación está cerrada");
        created = true;
      });
    } catch (err) {
      if ((err as { code?: number }).code !== 11000) throw err;
    } finally {
      await session.endSession();
    }
    result = await Message.findOne(find).populate(populate(a)).lean();
  }
  if (!result) throw new NotFoundException("Mensaje no encontrado");
  return {
    message: expose(result),
    created,
    conversation: await enrich(await getConversation(a, p.conversationId)),
  };
}
export async function markReceipt(
  a: Actor,
  p: { conversationId: string; messageId: string },
  read: boolean,
) {
  const c = await getConversation(a, p.conversationId);
  const query = {
    ...scope(a),
    conversationId: c._id,
    _id: oid(p.messageId),
    senderType: a.kind === "customer" ? "agent" : "customer",
  };
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const m = await Message.findOne(query).session(session).lean();
      if (!m) throw new NotFoundException();
      const now = new Date();
      const set: Record<string, Date> = {};
      if (!m.deliveredAt) set.deliveredAt = now;
      if (read && !m.readAt) set.readAt = now;
      if (Object.keys(set).length)
        await Message.updateOne(query, { $set: set }, { session });
      if (read && !m.readAt && a.kind === "staff")
        await Conversation.updateOne(
          { ...scope(a), _id: c._id, unreadCount: { $gt: 0 } },
          { $inc: { unreadCount: -1 } },
          { session },
        );
    });
  } finally {
    await session.endSession();
  }
  return expose(await Message.findOne(query).populate(populate(a)).lean());
}
