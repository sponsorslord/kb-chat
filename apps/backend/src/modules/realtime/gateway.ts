import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from "@nestjs/websockets";
import { Server, Socket } from "socket.io";
import jwt from "jsonwebtoken";
import { HttpException } from "@nestjs/common";
import {
  actorFromToken,
  assertActorOrigin,
  Actor,
  cookies,
  cookieSuffix,
  limit,
  parse,
} from "../../common/security";
import {
  getConversation,
  customerSafe,
  enrich,
} from "../conversations/service";
import { sendMessage, markReceipt } from "../messages/service";
import { presence } from "../../common/runtime";
import { User, oid } from "../../infrastructure/models";
import { notify } from "../notifications/service";
import { allowedOrigin } from "../../infrastructure/config";
import { id, message, receipt } from "@kb/validations";
import { z } from "zod";
import type { Conversation, Message } from "@kb/shared-types";
let io: Server | undefined;
const tenantRoom = (t: string) => "tenant:" + t;
const customerRoom = (t: string, c: string) => "customer:" + t + ":" + c;
export function emitConversation(
  c: Conversation & { tenantId?: string },
  event = "conversation:updated",
  tenantId?: string,
) {
  const t = tenantId || c.tenantId;
  if (!t) return;
  io?.to(tenantRoom(t)).emit(event, c);
  io?.to(customerRoom(t, c.customerId)).emit(event, customerSafe(c));
}
export function emitMessage(
  t: string,
  c: string,
  m: Message,
  event = "message:new",
) {
  io?.to(tenantRoom(t)).to(customerRoom(t, c)).emit(event, m);
}
export function emitStaff(t: string, event: string, payload: unknown) {
  io?.to(tenantRoom(t)).emit(event, payload);
}
export function disconnectActor(tenantId: string, subjectId: string) {
  io?.in("user:" + tenantId + ":" + subjectId).disconnectSockets(true);
}
function failure(e: unknown) {
  return {
    ok: false,
    error: e instanceof HttpException ? e.message : "No se pudo completar",
  };
}
@WebSocketGateway({
  cors: {
    origin: (
      origin: string | undefined,
      cb: (err: Error | null, ok?: boolean) => void,
    ) =>
      cb(
        allowedOrigin(origin) ? null : new Error("Origen no permitido"),
        allowedOrigin(origin),
      ),
    credentials: true,
  },
})
export class RealtimeGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  @WebSocketServer() server!: Server;
  afterInit(server: Server) {
    io = server;
    server.use(async (s, next) => {
      try {
        const kind =
          s.handshake.auth?.surface === "customer" ? "customer" : "staff";
        const slug = s.handshake.auth?.tenantSlug as string | undefined;
        const token = cookies(s.handshake.headers.cookie)[
          "kb_access_" + cookieSuffix(kind, slug)
        ];
        const a = await actorFromToken(token);
        if (a.kind !== kind) throw Error();
        await assertActorOrigin(
          a,
          s.handshake.headers.origin,
          s.handshake.auth?.tenantSlug,
        );
        await limit("socket:" + a.subjectId, 25, 60);
        s.data.actor = a;
        s.data.token = token;
        next();
      } catch {
        next(new Error("Sesión no autorizada"));
      }
    });
  }
  async handleConnection(s: Socket) {
    try {
      const a = s.data.actor as Actor;
      if (a.kind === "staff") await s.join(tenantRoom(a.tenantId));
      else await s.join(customerRoom(a.tenantId, a.subjectId));
      await s.join("user:" + a.tenantId + ":" + a.subjectId);
      if (!s.connected) return;
      const first = presence.connect(s.id, a.tenantId, a.subjectId);
      if (first && a.kind === "staff") {
        emitStaff(a.tenantId, "presence:update", {
          userId: a.subjectId,
          online: true,
        });
        emitStaff(a.tenantId, "agent:online", { userId: a.subjectId });
      }
      const claims = jwt.decode(s.data.token) as { exp?: number } | null;
      const expires = setTimeout(
        () => s.disconnect(true),
        Math.max(1, (claims?.exp || 0) * 1000 - Date.now() - 1000),
      );
      s.data.expires = expires;
    } catch {
      s.disconnect(true);
    }
  }
  async handleDisconnect(s: Socket) {
    clearTimeout(s.data.expires);
    const a = s.data.actor as Actor | undefined;
    const last = presence.disconnect(s.id);
    if (a?.kind === "staff" && last) {
      emitStaff(a.tenantId, "presence:update", {
        userId: a.subjectId,
        online: false,
      });
      emitStaff(a.tenantId, "agent:offline", { userId: a.subjectId });
      try {
        await User.updateOne(
          { tenantId: oid(a.tenantId), _id: oid(a.subjectId) },
          { $set: { lastSeenAt: new Date() } },
        );
      } catch {
        /* presence is ephemeral; DB can be unavailable on shutdown */
      }
    }
  }
  private async actor(s: Socket): Promise<Actor> {
    if (!s.data.actor) throw Error("Sesión no autorizada");
    const a = await actorFromToken(s.data.token);
    await assertActorOrigin(
      a,
      s.handshake.headers.origin,
      s.handshake.auth?.tenantSlug,
    );
    return a;
  }
  @SubscribeMessage("message:send") async send(
    @ConnectedSocket() s: Socket,
    @MessageBody() raw: unknown,
  ) {
    try {
      const a = await this.actor(s);
      const p = parse(message, raw);
      const result = await sendMessage(a, p);
      if (result.created) {
        emitMessage(a.tenantId, result.conversation.customerId, result.message);
        emitConversation(
          result.conversation,
          "conversation:updated",
          a.tenantId,
        );
        void notify({
          tenantId: a.tenantId,
          conversationId: p.conversationId,
          kind: "message",
          messageId: result.message._id,
          senderKind: a.kind,
        }).catch(() => {});
      }
      return { ok: true, data: result.message };
    } catch (e) {
      return failure(e);
    }
  }
  private async received(s: Socket, raw: unknown, read: boolean) {
    try {
      const a = await this.actor(s);
      const p = parse(receipt, raw);
      const m = await markReceipt(a, p, read);
      const c = await getConversation(a, p.conversationId);
      emitMessage(a.tenantId, String(c.customerId), m, "message:read:update");
      if (read && a.kind === "staff")
        emitConversation(await enrich(c), "conversation:updated", a.tenantId);
      return { ok: true, data: m };
    } catch (e) {
      return failure(e);
    }
  }
  @SubscribeMessage("message:delivered") delivered(
    @ConnectedSocket() s: Socket,
    @MessageBody() raw: unknown,
  ) {
    return this.received(s, raw, false);
  }
  @SubscribeMessage("message:read") read(
    @ConnectedSocket() s: Socket,
    @MessageBody() raw: unknown,
  ) {
    return this.received(s, raw, true);
  }
  private async typing(s: Socket, raw: unknown, event: string) {
    try {
      const a = await this.actor(s);
      await limit("typing:" + a.subjectId, 60, 60);
      const p = parse(z.object({ conversationId: id }), raw);
      const c = await getConversation(a, p.conversationId);
      const target =
        a.kind === "staff"
          ? customerRoom(a.tenantId, String(c.customerId))
          : tenantRoom(a.tenantId);
      s.to(target).emit(event, {
        conversationId: p.conversationId,
        senderType: a.kind === "staff" ? "agent" : "customer",
      });
    } catch {}
  }
  @SubscribeMessage("typing:start") typingStart(
    @ConnectedSocket() s: Socket,
    @MessageBody() raw: unknown,
  ) {
    return this.typing(s, raw, "typing:start");
  }
  @SubscribeMessage("typing:stop") typingStop(
    @ConnectedSocket() s: Socket,
    @MessageBody() raw: unknown,
  ) {
    return this.typing(s, raw, "typing:stop");
  }
  @SubscribeMessage("conversation:view") async view(
    @ConnectedSocket() s: Socket,
    @MessageBody() raw: unknown,
  ) {
    try {
      const a = await this.actor(s);
      const p = parse(z.object({ conversationId: id.nullable() }), raw);
      if (p.conversationId) await getConversation(a, p.conversationId);
      presence.view(s.id, p.conversationId);
    } catch {}
  }
}
