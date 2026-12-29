import "reflect-metadata";
import { beforeAll, afterAll, describe, it, expect } from "vitest";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { spawn, ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { io, Socket } from "socket.io-client";
import { env } from "./infrastructure/config";
import { profileFixture, jpegDataUrl } from "./test-fixtures/profile";
import {
  Tenant,
  User,
  Conversation,
  Message,
  Attachment,
  models,
} from "./infrastructure/models";
const run = process.env.RUN_INTEGRATION === "1";
const base = "http://localhost:4041";
const headers = { "Content-Type": "application/json" };
const tenantSlugFrom = (cookie?: string) =>
  cookie?.match(/(?:^|; )kb_access_customer_([^=]+)=/)?.[1] || "";
const request = async (
  path: string,
  method = "GET",
  body?: unknown,
  cookie?: string,
  customer = false,
) =>
  fetch(base + "/api" + path, {
    method,
    headers: {
      ...headers,
      "X-KB-Surface": customer ? "customer" : "staff",
      ...(customer
        ? {
            "X-KB-Tenant-Slug":
              tenantSlugFrom(cookie) || path.split("/").at(-1) || "",
          }
        : {}),
      Origin: "http://localhost:5173",
      ...(cookie ? { Cookie: cookie } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const cookieOf = (r: Response) =>
  r.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
let server: ChildProcess | undefined;
const sockets: Socket[] = [];
let tenantA = "",
  tenantB = "",
  slugA = "",
  slugB = "",
  a = "",
  b = "",
  agent = "",
  customerA = "",
  customerB = "",
  customerA2 = "",
  convA = "",
  convB = "",
  convA2 = "";
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function login(slug: string, email: string) {
  const r = await request("/auth/login", "POST", {
    slug,
    email,
    password: "IntegrationPass2026!",
  });
  expect(r.status).toBe(201);
  return cookieOf(r);
}
async function visitor(slug: string, name: string) {
  const r = await request(
    "/auth/visitor/" + slug,
    "POST",
    { name },
    undefined,
    true,
  );
  expect(r.status).toBe(201);
  const data = (await r.json()) as { conversation: { _id: string } };
  return { cookie: cookieOf(r), id: data.conversation._id };
}
async function connect(cookie: string, customer = false) {
  const s = io(base, {
    autoConnect: false,
    transports: ["websocket"],
    auth: {
      surface: customer ? "customer" : "staff",
      tenantSlug: tenantSlugFrom(cookie),
    },
    extraHeaders: {
      Cookie: cookie,
      Origin: "http://localhost:5173",
    },
  });
  sockets.push(s);
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error("Socket timeout")), 7000);
    s.once("connect", () => {
      clearTimeout(timeout);
      resolve();
    });
    s.once("connect_error", (e) => {
      clearTimeout(timeout);
      reject(e);
    });
    s.connect();
  });
  return s;
}
describe.runIf(run)("API y WebSockets con MongoDB y Socket.IO reales", () => {
  beforeAll(async () => {
    if (!env.mongo || new URL(env.mongo).pathname !== "/kbchat_integration")
      throw Error("Utilizá una base kbchat_integration separada");
    await mongoose.connect(env.mongo);
    for (const m of models) await m.createIndexes();
    const suffix = randomUUID().slice(0, 8);
    slugA = "test-a-" + suffix;
    slugB = "test-b-" + suffix;
    const ta = await Tenant.create({ name: "Tenant A", slug: slugA });
    const tb = await Tenant.create({ name: "Tenant B", slug: slugB });
    tenantA = String(ta._id);
    tenantB = String(tb._id);
    const passwordHash = await bcrypt.hash("IntegrationPass2026!", 10);
    await User.create([
      {
        tenantId: ta._id,
        name: "Owner A",
        email: "owner@test.invalid",
        role: "owner",
        passwordHash,
      },
      {
        tenantId: ta._id,
        name: "Agent A",
        email: "agent@test.invalid",
        role: "agent",
        passwordHash,
      },
      {
        tenantId: tb._id,
        name: "Owner B",
        email: "owner@test.invalid",
        role: "owner",
        passwordHash,
      },
    ]);
    server = spawn(process.execPath, ["--import", "tsx", "src/main.ts"], {
      env: { ...process.env, PORT: "4041" },
      stdio: "inherit",
    });
    for (let i = 0; i < 60; i++) {
      try {
        if ((await fetch(base + "/api/health")).ok) break;
      } catch {}
      if (i === 59) throw Error("API no inició");
      await delay(500);
    }
    a = await login(slugA, "owner@test.invalid");
    b = await login(slugB, "owner@test.invalid");
    agent = await login(slugA, "agent@test.invalid");
    const ca = await visitor(slugA, "Cliente A");
    customerA = ca.cookie;
    convA = ca.id;
    const cb = await visitor(slugB, "Cliente B");
    customerB = cb.cookie;
    convB = cb.id;
    const ca2 = await visitor(slugA, "Otro Cliente");
    customerA2 = ca2.cookie;
    convA2 = ca2.id;
  }, 60000);
  afterAll(async () => {
    for (const s of sockets) s.disconnect();
    server?.kill("SIGTERM");
    if (tenantA && tenantB) {
      if (mongoose.connection.db) {
        const bucket = new mongoose.mongo.GridFSBucket(mongoose.connection.db, {
          bucketName: "kb_files",
        });
        const files = await Attachment.find({
          tenantId: { $in: [tenantA, tenantB] },
        })
          .select("storageKey")
          .lean();
        for (const f of files)
          if (/^[a-f0-9]{24}$/i.test(f.storageKey))
            await bucket
              .delete(new mongoose.Types.ObjectId(f.storageKey))
              .catch(() => {});
      }
      for (const model of models.filter((m) => m !== Tenant))
        await model.deleteMany({ tenantId: { $in: [tenantA, tenantB] } });
      await Tenant.deleteMany({ _id: { $in: [tenantA, tenantB] } });
    }
    await mongoose.disconnect();
  });
  it("owner A no puede consultar conversación, mensajes o usuarios de B", async () => {
    expect(
      (await request("/conversations/" + convB, "GET", undefined, a)).status,
    ).toBe(404);
    expect(
      (
        await request(
          "/conversations/" + convB + "/messages",
          "GET",
          undefined,
          a,
        )
      ).status,
    ).toBe(404);
    const users = (await (
      await request("/users", "GET", undefined, a)
    ).json()) as { name: string }[];
    expect(users.some((u) => u.name === "Owner B")).toBe(false);
    expect(
      (await request("/conversations/" + convA, "GET", undefined, b)).status,
    ).toBe(404);
  });
  it("comprueba una sesión anónima, conserva una válida y renueva una vencida", async () => {
    const anonymous = await request("/auth/session", "POST", {});
    expect(anonymous.status).toBe(200);
    expect(await anonymous.json()).toEqual({ session: null });
    expect((await request("/auth/me")).status).toBe(401);
    const current = await request("/auth/session", "POST", {}, a);
    expect(current.status).toBe(200);
    expect((await current.json()).session.actor.tenantId).toBe(tenantA);
    const refreshOnly = a.split("; ").filter((c) => c.startsWith("kb_refresh_staff=")).join("; ");
    const renewed = await request("/auth/session", "POST", {}, refreshOnly);
    expect(renewed.status).toBe(200);
    expect((await renewed.json()).session.actor.tenantId).toBe(tenantA);
    a = cookieOf(renewed);
    expect(a).toContain("kb_access_staff=");
    const publicSession = await request("/auth/session", "POST", {}, customerA, true);
    expect(publicSession.status).toBe(200);
    expect((await publicSession.json()).session.actor.kind).toBe("customer");
  });
  it("clientes no leen conversaciones ajenas ni notas internas", async () => {
    expect(
      (
        await request(
          "/conversations/" + convA2,
          "GET",
          undefined,
          customerA,
          true,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await request(
          "/conversations/" + convB,
          "GET",
          undefined,
          customerA,
          true,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await request(
          "/conversations/" + convA + "/notes",
          "GET",
          undefined,
          customerA,
          true,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await request(
          "/conversations/" + convA + "/notes",
          "POST",
          { content: "Solo equipo" },
          a,
        )
      ).status,
    ).toBe(201);
    expect(
      (
        await request(
          "/conversations/" + convA + "/notes",
          "GET",
          undefined,
          customerA2,
          true,
        )
      ).status,
    ).toBe(403);
  });
  it("agent no puede modificar configuración administrativa", async () => {
    expect(
      (await request("/tenants/settings", "PATCH", {}, agent)).status,
    ).toBe(403);
    expect((await request("/users", "POST", { name: "X" }, agent)).status).toBe(
      403,
    );
  });
  it("el owner guarda una foto Base64 de más de 100 KB y se publica desde MongoDB", async () => {
    const image = jpegDataUrl(profileFixture(100000));
    const body = { name: "Tenant A", primaryColor: "#123456", secondaryColor: "#abcdef",
      landingConfig: { title: "Perfil", description: "Hola", services: [], profile: {
        avatarUrl: image, coverUrl: image, photos: [{ url: image, caption: "Foto de prueba" }],
      } } };
    const response = await request("/tenants/settings", "PATCH", body, a);
    expect(response.status).toBe(200);
    const saved = await Tenant.findById(tenantA).lean();
    expect(saved?.landingConfig.profile.avatarUrl).toBe(image);
    const publicResponse = await request("/tenants/public/" + slugA, "GET");
    expect(publicResponse.status).toBe(200);
    expect((await publicResponse.json()).landingConfig.profile.photos[0].url).toBe(image);
    expect((await request("/tenants/settings", "PATCH", body, agent)).status).toBe(403);
  });

  it("envía y recibe con ACK persistido, reintento idempotente y recibos", async () => {
    const staffSocket = await connect(a);
    const other = await connect(b);
    const visitorSocket = await connect(customerA, true);
    const visitorB = await connect(customerB, true);
    let leak = false;
    other.on("message:new", () => {
      leak = true;
    });
    visitorB.on("message:new", () => {
      leak = true;
    });
    const delivered = new Promise<{ _id: string }>((resolve) =>
      staffSocket.once("message:new", resolve),
    );
    const p = {
      conversationId: convA,
      clientMessageId: randomUUID(),
      content: "Hola integración",
      attachmentIds: [],
    };
    const ack = await visitorSocket
      .timeout(10000)
      .emitWithAck("message:send", p);
    expect(ack.ok).toBe(true);
    const m = await delivered;
    expect(m._id).toBe(ack.data._id);
    const retry = await visitorSocket
      .timeout(10000)
      .emitWithAck("message:send", p);
    expect(retry.data._id).toBe(m._id);
    expect(
      await Message.countDocuments({
        tenantId: tenantA,
        conversationId: convA,
        clientMessageId: p.clientMessageId,
      }),
    ).toBe(1);
    const receipt = await staffSocket
      .timeout(10000)
      .emitWithAck("message:read", { conversationId: convA, messageId: m._id });
    expect(receipt.ok).toBe(true);
    expect(receipt.data.readAt).toBeTruthy();
    const denied = await visitorSocket
      .timeout(10000)
      .emitWithAck("message:send", {
        ...p,
        conversationId: convB,
        clientMessageId: randomUUID(),
      });
    expect(denied.ok).toBe(false);
    await delay(250);
    expect(leak).toBe(false);
    const history = (await (
      await request(
        "/conversations/" + convA + "/messages",
        "GET",
        undefined,
        customerA,
        true,
      )
    ).json()) as { items: { _id: string }[] };
    expect(history.items.some((x) => x._id === m._id)).toBe(true);
  }, 30000);
  it("sube archivo a GridFS y no permite acceso de otro tenant", async () => {
    const contents = "archivo de integración";
    const params = new URLSearchParams({
      conversationId: convA,
      filename: "prueba.txt",
      mimeType: "text/plain",
      size: String(Buffer.byteLength(contents)),
    });
    const uploaded = await fetch(base + "/api/attachments/upload?" + params, {
      method: "POST",
      headers: {
        "Content-Type": "application/octet-stream",
        "X-KB-Surface": "customer",
        "X-KB-Tenant-Slug": slugA,
        Origin: "http://localhost:5173",
        Cookie: customerA,
      },
      body: contents,
    });
    expect(uploaded.status).toBe(201);
    const { id } = (await uploaded.json()) as { id: string };
    const sent = await request(
      "/conversations/" + convA + "/messages",
      "POST",
      { clientMessageId: randomUUID(), content: "", attachmentIds: [id] },
      customerA,
      true,
    );
    expect(sent.ok).toBe(true);
    const download = await request(
      "/attachments/" + id + "/download",
      "GET",
      undefined,
      a,
    );
    expect(download.ok).toBe(true);
    expect(await download.text()).toBe(contents);
    expect(
      (await request("/attachments/" + id + "/download", "GET", undefined, b))
        .status,
    ).toBe(404);
    expect(
      (
        await request(
          "/attachments/" + id + "/download",
          "GET",
          undefined,
          customerA2,
          true,
        )
      ).status,
    ).toBe(404);
  }, 30000);
  it("asigna operador, cierra y reabre con persistencia", async () => {
    const user = await User.findOne({ tenantId: tenantA, role: "agent" });
    const r = await request(
      "/conversations/" + convA,
      "PATCH",
      { assignedTo: String(user!._id), priority: "high", status: "pending" },
      a,
    );
    expect(r.ok).toBe(true);
    expect((await Conversation.findById(convA))?.priority).toBe("high");
    expect(
      (
        await request(
          "/conversations/" + convA,
          "PATCH",
          { status: "closed" },
          a,
        )
      ).ok,
    ).toBe(true);
    expect(
      (await request("/conversations/" + convA, "PATCH", { status: "open" }, a))
        .ok,
    ).toBe(true);
  });
});
