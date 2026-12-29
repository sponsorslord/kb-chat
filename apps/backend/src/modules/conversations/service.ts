import {
  BadRequestException,
  NotFoundException,
  ForbiddenException,
} from "@nestjs/common";
import {
  Conversation,
  Customer,
  User,
  ConversationEvent,
  Note,
  Tenant,
  oid,
} from "../../infrastructure/models";
import { Actor, staff } from "../../common/security";
import { presence } from "../../common/runtime";
import type {
  Conversation as DTO,
  Customer as CustomerDTO,
} from "@kb/shared-types";
export const scope = (a: Actor) => ({ tenantId: oid(a.tenantId) });
export const serialize = (d: unknown) => JSON.parse(JSON.stringify(d));
export async function getConversation(a: Actor, id: string) {
  const filter = {
    ...scope(a),
    _id: oid(id),
    ...(a.kind === "customer" ? { customerId: oid(a.subjectId) } : {}),
  };
  const c = await Conversation.findOne(filter).lean();
  if (!c) throw new NotFoundException("Conversación no encontrada");
  return c;
}
export async function enrich(
  c: Omit<Awaited<ReturnType<typeof getConversation>>, "__v">,
): Promise<DTO> {
  const customer = await Customer.findOne({
    _id: c.customerId,
    tenantId: c.tenantId,
  })
    .select("name email phone avatar")
    .lean();
  return serialize({ ...c, customer });
}
export function customerSafe(c: DTO): DTO {
  return {
    ...c,
    assignedTo: null,
    tags: [],
    priority: "normal",
    unreadCount: 0,
  };
}
export async function createConversation(a: Actor) {
  if (a.kind !== "customer") throw new ForbiddenException();
  const existing = await Conversation.findOne({
    ...scope(a),
    customerId: oid(a.subjectId),
    status: { $ne: "closed" },
  })
    .sort({ lastMessageAt: -1 })
    .lean();
  if (existing) return { conversation: await enrich(existing), created: false };
  let assignedTo: string | null = null;
  const tenant = await Tenant.findOne({ _id: oid(a.tenantId) })
    .select("settings")
    .lean();
  if (tenant?.settings?.autoAssign === true) {
    const candidates = await User.find({
      ...scope(a),
      role: "agent",
      status: "active",
      availability: { $ne: "away" },
    })
      .select("_id")
      .limit(100)
      .lean();
    const eligible = candidates
      .map((u) => ({ id: String(u._id) }))
      .filter((u) => presence.isOnline(a.tenantId, u.id));
    if (eligible.length) {
      const loads = await Conversation.aggregate<{
        _id: unknown;
        count: number;
      }>([
        {
          $match: {
            ...scope(a),
            status: { $in: ["open", "pending"] },
            assignedTo: { $in: eligible.map((u) => oid(u.id)) },
          },
        },
        { $group: { _id: "$assignedTo", count: { $sum: 1 } } },
      ]);
      const map = new Map(loads.map((v) => [String(v._id), v.count]));
      eligible.sort((a, b) => (map.get(a.id) || 0) - (map.get(b.id) || 0));
      assignedTo = eligible[0]?.id || null;
    }
  }
  let t;
  try {
    t = await Conversation.create({
      ...scope(a),
      customerId: oid(a.subjectId),
      assignedTo,
    });
  } catch (e) {
    if ((e as { code?: number }).code !== 11000) throw e;
    const active = await Conversation.findOne({
      ...scope(a),
      customerId: oid(a.subjectId),
      status: { $in: ["open", "pending"] },
    }).lean();
    if (!active) throw e;
    return { conversation: await enrich(active), created: false };
  }
  await ConversationEvent.create({
    ...scope(a),
    conversationId: t._id,
    actorId: oid(a.subjectId),
    type: "created",
  });
  return { conversation: await enrich(t.toObject()), created: true };
}
export async function listConversations(
  a: Actor,
  q: {
    view?: string;
    search?: string;
    cursor?: string;
    status?: string;
    priority?: string;
    sort?: "newest" | "oldest";
  },
) {
  const f: Record<string, unknown> = { ...scope(a) };
  const direction = q.sort === "oldest" ? 1 : -1;
  const comparator = direction === 1 ? "$gt" : "$lt";
  if (a.kind === "customer") f.customerId = oid(a.subjectId);
  else {
    if (q.view === "mine") f.assignedTo = oid(a.subjectId);
    if (q.view === "unassigned") f.assignedTo = null;
  }
  if (q.view === "pending" || q.view === "closed") f.status = q.view;
  else if (q.status && ["open", "pending", "closed"].includes(q.status))
    f.status = q.status;
  else if (q.view !== "all") f.status = { $ne: "closed" };
  if (q.priority && ["normal", "high", "urgent"].includes(q.priority))
    f.priority = q.priority;
  if (q.search) {
    const s = q.search.slice(0, 100).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const customers = await Customer.find({
      ...scope(a),
      name: { $regex: s, $options: "i" },
    })
      .select("_id")
      .limit(200)
      .lean();
    f.$or = [
      { customerId: { $in: customers.map((c) => c._id) } },
      { lastMessage: { $regex: s, $options: "i" } },
    ];
  }
  if (q.cursor) {
    try {
      const [date, id] = JSON.parse(
        Buffer.from(q.cursor, "base64url").toString(),
      );
      if (!Number.isFinite(Date.parse(date))) throw Error();
      f.$and = [
        {
          $or: [
            { lastMessageAt: { [comparator]: new Date(date) } },
            { lastMessageAt: new Date(date), _id: { [comparator]: oid(id) } },
          ],
        },
      ];
    } catch {
      throw new BadRequestException("Cursor inválido");
    }
  }
  const docs = await Conversation.find(f)
    .sort({ lastMessageAt: direction, _id: direction })
    .limit(31)
    .lean();
  const rows = docs.slice(0, 30);
  const customers = await Customer.find({
    ...scope(a),
    _id: { $in: rows.map((c) => c.customerId) },
  })
    .select("name email phone avatar")
    .lean();
  const map = new Map(
    customers.map((c) => [String(c._id), serialize(c) as CustomerDTO]),
  );
  const last = rows.at(-1);
  return {
    items: rows.map((c) => {
      const dto = serialize({
        ...c,
        customer: map.get(String(c.customerId)),
      }) as DTO;
      return a.kind === "customer" ? customerSafe(dto) : dto;
    }),
    nextCursor:
      docs.length > 30 && last
        ? Buffer.from(JSON.stringify([last.lastMessageAt, last._id])).toString(
            "base64url",
          )
        : null,
  };
}
export async function patchConversation(
  a: Actor,
  id: string,
  p: {
    assignedTo?: string | null;
    status?: string;
    priority?: string;
    tags?: string[];
  },
) {
  staff(a);
  const existing = await getConversation(a, id);
  if (
    p.assignedTo &&
    !(await User.exists({
      ...scope(a),
      _id: oid(p.assignedTo),
      status: "active",
    }))
  )
    throw new BadRequestException("Operador inválido");
  const c = await Conversation.findOneAndUpdate(
    { ...scope(a), _id: existing._id },
    { $set: p },
    { new: true },
  ).lean();
  if (!c) throw new NotFoundException();
  await ConversationEvent.create({
    ...scope(a),
    conversationId: c._id,
    actorId: oid(a.subjectId),
    type: p.assignedTo !== undefined ? "assigned" : "updated",
    metadata: p,
  });
  return enrich(c);
}
export async function getNotes(a: Actor, id: string) {
  staff(a);
  await getConversation(a, id);
  return serialize(
    await Note.find({ ...scope(a), conversationId: oid(id) })
      .sort({ createdAt: 1 })
      .limit(100)
      .lean(),
  );
}
export async function addNote(a: Actor, id: string, content: string) {
  staff(a);
  await getConversation(a, id);
  return serialize(
    await Note.create({
      ...scope(a),
      conversationId: oid(id),
      actorId: oid(a.subjectId),
      content,
    }),
  );
}
