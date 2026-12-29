import "reflect-metadata";
import mongoose from "mongoose";
import jwt from "jsonwebtoken";
import { randomUUID } from "node:crypto";
import { io, Socket } from "socket.io-client";
import { env } from "./infrastructure/config";
import {
  Tenant,
  Customer,
  Conversation,
  User,
  models,
} from "./infrastructure/models";
const url = process.env.LOAD_URL || "http://localhost:4000";
const count = Number(process.env.LOAD_CLIENTS || 1000);
if (
  env.prod ||
  !env.mongo ||
  new URL(env.mongo).pathname !== "/kbchat_load" ||
  !new URL(url).hostname.match(/^(localhost|127\.0\.0\.1)$/) ||
  !Number.isInteger(count) ||
  count < 1 ||
  count > 3000
)
  throw Error(
    "Usá una API local con una base kbchat_load separada y LOAD_CLIENTS entre 1 y 3000",
  );
const sockets: Socket[] = [];
const tenantIds: string[] = [];
let received = 0;
const sign = (
  tenantId: string,
  subjectId: string,
  kind: "customer" | "staff",
) =>
  jwt.sign({ tenantId, subjectId, kind }, env.secret, {
    issuer: "kb-chat",
    expiresIn: "15m",
  });
async function connect(
  token: string,
  kind: "customer" | "staff",
  tenantSlug?: string,
) {
  const s = io(url, {
    autoConnect: false,
    transports: ["websocket"],
    auth: { surface: kind, tenantSlug },
    extraHeaders: {
      Cookie:
        "kb_access_" +
        (kind === "customer" ? "customer_" + tenantSlug : "staff") +
        "=" +
        token,
      Origin: "http://localhost:5173",
    },
  });
  sockets.push(s);
  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(Error("connect timeout")), 15000);
    s.once("connect", () => {
      clearTimeout(t);
      resolve();
    });
    s.once("connect_error", (e) => {
      clearTimeout(t);
      reject(e);
    });
    s.connect();
  });
  return s;
}
async function run() {
  await mongoose.connect(env.mongo);
  const clients: { socket: Socket; conversationId: string }[] = [];
  for (let group = 0; group < 5; group++) {
    const tenant = await Tenant.create({
      name: "Load " + group,
      slug: "load-" + randomUUID().slice(0, 8),
    });
    const tid = String(tenant._id);
    tenantIds.push(tid);
    const staff = await User.create({
      tenantId: tenant._id,
      email: "load@test.invalid",
      name: "Load",
      role: "agent",
      status: "active",
    });
    const listener = await connect(
      sign(tid, String(staff._id), "staff"),
      "staff",
    );
    listener.on("message:new", () => {
      received++;
    });
    const n = Math.floor(count / 5) + (group < count % 5 ? 1 : 0);
    const customers = await Customer.insertMany(
      Array.from({ length: n }, (_, i) => ({
        tenantId: tenant._id,
        name: "Load " + i,
      })),
    );
    const conversations = await Conversation.insertMany(
      customers.map((c) => ({ tenantId: tenant._id, customerId: c._id })),
    );
    for (let start = 0; start < n; start += 50) {
      const batch = await Promise.all(
        customers.slice(start, start + 50).map(async (c, i) => ({
          socket: await connect(
            sign(tid, String(c._id), "customer"),
            "customer",
            tenant.slug!,
          ),
          conversationId: String(conversations[start + i]!._id),
        })),
      );
      clients.push(...batch);
    }
  }
  const durations: number[] = [];
  let failed = 0;
  await Promise.all(
    clients.map(async ({ socket, conversationId }) => {
      const start = performance.now();
      try {
        const ack = await socket.timeout(20000).emitWithAck("message:send", {
          conversationId,
          clientMessageId: randomUUID(),
          content: "Load test",
          attachmentIds: [],
        });
        if (!ack.ok) throw Error(ack.error);
        durations.push(performance.now() - start);
      } catch {
        failed++;
      }
    }),
  );
  await new Promise((r) => setTimeout(r, 1000));
  const reconnect = clients.slice(0, Math.min(100, clients.length));
  await Promise.all(
    reconnect.map(
      ({ socket }) =>
        new Promise<void>((resolve, reject) => {
          socket.disconnect();
          const timeout = setTimeout(
            () => reject(Error("reconnect timeout")),
            15000,
          );
          socket.once("connect", () => {
            clearTimeout(timeout);
            resolve();
          });
          socket.connect();
        }),
    ),
  );
  durations.sort((a, b) => a - b);
  console.log(
    JSON.stringify(
      {
        clients: clients.length,
        staffListeners: 5,
        acks: durations.length,
        failed,
        received,
        reconnected: reconnect.length,
        p50Ms: durations[Math.floor(durations.length * 0.5)],
        p95Ms: durations[Math.floor(durations.length * 0.95)],
      },
      null,
      2,
    ),
  );
  if (failed || received !== count) process.exitCode = 1;
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    for (const s of sockets) s.disconnect();
    for (const m of models.filter((m) => m !== Tenant))
      await m.deleteMany({ tenantId: { $in: tenantIds } });
    await Tenant.deleteMany({ _id: { $in: tenantIds } });
    await mongoose.disconnect();
  });
