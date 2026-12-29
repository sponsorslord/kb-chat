import webpush from "web-push";
import { randomUUID } from "node:crypto";
import { env } from "../../infrastructure/config";
import {
  NotificationJob,
  PushSubscription,
  User,
  oid,
  Conversation,
  Tenant,
} from "../../infrastructure/models";
import type { Actor } from "../../common/security";
import { presence } from "../../common/runtime";
import { scope } from "../conversations/service";
import { deliverBatch, endpointHash, notificationEventKey, pendingSubscriptions } from "./delivery";
type Job = {
  tenantId: string;
  conversationId: string;
  kind: "new" | "message" | "assigned";
  recipientId?: string;
  senderKind?: string;
  messageId?: string;
};
let enabled = false;
let timer: ReturnType<typeof setInterval> | undefined;
let processing: Promise<void> | undefined;
let stopping = false;
const maxAttempts = 3;
const leaseMs = 5 * 60_000;
async function deliver(p: Job, jobKey: { _id: unknown; tenantId: unknown; lockId: string; state: string }, delivered: string[], notificationId: string) {
  const c = await Conversation.findOne({
    _id: oid(p.conversationId),
    tenantId: oid(p.tenantId),
  }).lean();
  if (!c) return;
  const tenant = await Tenant.findById(oid(p.tenantId))
    .select("slug status")
    .lean();
  if (!tenant || tenant.status !== "active") return;
  const targetKind = p.senderKind === "staff" ? "customer" : "staff";
  const url =
    targetKind === "staff"
      ? "/app/admin?conversation=" + p.conversationId
      : env.customerOrigin === env.dashboardOrigin && tenant.slug !== env.defaultTenant
        ? "/t/" + tenant.slug + "/chat"
        : "/app";
  const recipients =
    targetKind === "customer"
      ? [c.customerId]
      : (
          await User.find({
            tenantId: c.tenantId,
            status: "active",
            ...(p.recipientId || c.assignedTo
              ? { _id: p.recipientId ? oid(p.recipientId) : c.assignedTo }
              : {}),
          })
            .select("_id")
            .lean()
        ).map((u) => u._id);
  const records = await PushSubscription.find({
    tenantId: c.tenantId,
    kind: targetKind,
    subjectId: { $in: recipients },
    // Staff only use the scoped admin worker. Old root registrations are
    // automatically migrated when the current CRM opens, not broadcast to.
    ...(targetKind === "staff" ? { channel: "admin-pwa" } : {}),
  }).lean();
  const subs = pendingSubscriptions(records.filter((sub) => !presence.isViewing(p.tenantId, String(sub.subjectId), p.conversationId)), delivered);
  // Limitar salida concurrente, no mantener una conexión HTTP abierta del visitante.
  for (let i = 0; i < subs.length; i += 10) {
    await deliverBatch(subs.slice(i, i + 10), async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint!,
              keys: sub.keys as { p256dh: string; auth: string },
            },
            JSON.stringify({
              title:
                p.kind === "assigned"
                  ? "Conversación asignada"
                  : p.kind === "new" ? "Nueva conversación" : "Nuevo mensaje",
              body: "Abrí KBchat para responder.",
              conversationId: p.conversationId,
              notificationId,
              url,
            }),
            { timeout: 10000, topic: notificationId.slice(0, 32) },
          );
        } catch (e) {
          if ([404, 410].includes((e as { statusCode: number }).statusCode))
            await PushSubscription.deleteMany({
              endpoint: sub.endpoint,
              tenantId: c.tenantId,
            });
          else throw e;
          return;
        }
        await NotificationJob.updateOne(jobKey, { $addToSet: { deliveredEndpointHashes: endpointHash(sub.endpoint!) } });
      });
  }
}
async function drain() {
  for (let i = 0; i < 10 && !stopping; i++) {
    const now = new Date();
    const lockId = randomUUID();
    const job = await NotificationJob.findOneAndUpdate(
      {
        attempts: { $lt: maxAttempts },
        $or: [
          { state: "pending", availableAt: { $lte: now } },
          { state: "processing", lockedUntil: { $lte: now } },
        ],
      },
      {
        $set: {
          state: "processing",
          lockId,
          lockedUntil: new Date(Date.now() + leaseMs),
        },
        $inc: { attempts: 1 },
      },
      { sort: { availableAt: 1 }, new: true },
    );
    if (!job) return;
    const key = {
      _id: job._id,
      tenantId: job.tenantId,
      lockId,
      state: "processing",
    };
    try {
      await deliver({
        tenantId: String(job.tenantId),
        conversationId: String(job.conversationId),
        kind: job.kind as Job["kind"],
        recipientId: job.recipientId ? String(job.recipientId) : undefined,
        senderKind: job.senderKind || undefined,
      }, key, job.deliveredEndpointHashes || [], String(job._id));
      await NotificationJob.updateOne(key, {
        $set: { state: "done", expiresAt: new Date(Date.now() + 86400000) },
        $unset: { lockId: 1, lockedUntil: 1 },
      });
    } catch {
      const attempts = job.attempts || 1;
      await NotificationJob.updateOne(key, {
        $set: {
          state: attempts >= maxAttempts ? "failed" : "pending",
          availableAt: new Date(Date.now() + 2000 * 2 ** (attempts - 1)),
        },
        $unset: { lockId: 1, lockedUntil: 1 },
      });
    }
  }
}
function kick() {
  if (stopping || !enabled || processing) return;
  processing = drain()
    .catch(() =>
      console.warn(
        "No se pudo procesar la cola de notificaciones; se reintentará.",
      ),
    )
    .finally(() => {
      processing = undefined;
    });
}
export async function initPush() {
  if (!env.vapid.publicKey || !env.vapid.privateKey) return;
  webpush.setVapidDetails(
    env.vapid.subject,
    env.vapid.publicKey,
    env.vapid.privateKey,
  );
  enabled = true;
  stopping = false;
  timer = setInterval(kick, 2000);
  timer.unref();
  kick();
}
export async function notify(p: Job) {
  if (!enabled || stopping) return;
  const eventKey = notificationEventKey(p.kind, p.messageId);
  const record = {
    tenantId: oid(p.tenantId),
    conversationId: oid(p.conversationId),
    kind: p.kind,
    recipientId: p.recipientId ? oid(p.recipientId) : undefined,
    senderKind: p.senderKind,
    expiresAt: new Date(Date.now() + 7 * 86400000),
  };
  if (eventKey) {
    try {
      await NotificationJob.updateOne({ tenantId: record.tenantId, eventKey }, { $setOnInsert: { ...record, eventKey } }, { upsert: true });
    } catch (error) {
      if ((error as {code?: number}).code !== 11000) throw error;
    }
  } else await NotificationJob.create(record);
  kick();
}
export async function subscribe(
  a: Actor,
  p: { endpoint: string; keys: { p256dh: string; auth: string }; channel?: "admin-pwa" | "customer-web" },
) {
  if (!enabled) throw Error("Push no configurado");
  await PushSubscription.updateOne(
    { ...scope(a), subjectId: oid(a.subjectId), endpoint: p.endpoint },
    { $set: { keys: p.keys, kind: a.kind, ...(p.channel ? { channel: p.channel } : {}) } },
    { upsert: true },
  );
}
export async function closePush() {
  stopping = true;
  enabled = false;
  clearInterval(timer);
  await processing;
}
