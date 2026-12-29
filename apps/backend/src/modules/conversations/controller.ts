import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Req,
  Param,
  Query,
} from "@nestjs/common";
import { z } from "zod";
import type { Request } from "express";
import { auth, parse, staff } from "../../common/security";
import { id, conversationPatch, note, message, receipt } from "@kb/validations";
import {
  customerSafe,
  createConversation,
  listConversations,
  getConversation,
  enrich,
  patchConversation,
  getNotes,
  addNote,
} from "./service";
import { emitConversation, emitStaff, emitMessage } from "../realtime/gateway";
import { notify } from "../notifications/service";
import { history, sendMessage, markReceipt } from "../messages/service";
@Controller("conversations")
export class ConversationsController {
  @Get() async list(@Req() req: Request, @Query() raw: unknown) {
    const q = parse(
      z.object({
        view: z.string().optional(),
        search: z.string().max(100).optional(),
        cursor: z.string().max(300).optional(),
        status: z.string().optional(),
        priority: z.string().optional(),
        sort: z.enum(["newest", "oldest"]).optional(),
      }),
      raw,
    );
    return listConversations(await auth(req), q);
  }
  @Post() async create(@Req() req: Request) {
    const a = await auth(req);
    const r = await createConversation(a);
    if (r.created) {
      emitConversation(r.conversation, "conversation:new", a.tenantId);
      void notify({
        tenantId: a.tenantId,
        conversationId: r.conversation._id,
        kind: "new",
      }).catch(() => {});
    }
    return customerSafe(r.conversation);
  }
  @Get(":id") async one(@Req() req: Request, @Param("id") v: string) {
    const a = await auth(req);
    const c = await enrich(await getConversation(a, parse(id, v)));
    return a.kind === "customer" ? customerSafe(c) : c;
  }
  @Patch(":id") async patch(
    @Req() req: Request,
    @Param("id") v: string,
    @Body() raw: unknown,
  ) {
    const a = staff(await auth(req));
    const p = parse(conversationPatch, raw);
    const c = await patchConversation(a, parse(id, v), p);
    emitConversation(c, "conversation:updated", a.tenantId);
    if (p.assignedTo) {
      emitConversation(c, "conversation:assigned", a.tenantId);
      void notify({
        tenantId: a.tenantId,
        conversationId: c._id,
        kind: "assigned",
        recipientId: p.assignedTo,
      }).catch(() => {});
    }
    if (p.status === "closed")
      emitConversation(c, "conversation:closed", a.tenantId);
    return c;
  }
  @Get(":id/messages") async history(
    @Req() req: Request,
    @Param("id") v: string,
    @Query("cursor") cursor?: string,
  ) {
    return history(await auth(req), parse(id, v), cursor);
  }
  @Post(":id/messages") async send(
    @Req() req: Request,
    @Param("id") v: string,
    @Body() raw: unknown,
  ) {
    const a = await auth(req);
    const result = await sendMessage(
      a,
      parse(message, { ...(raw as object), conversationId: parse(id, v) }),
    );
    if (result.created) {
      emitMessage(a.tenantId, result.conversation.customerId, result.message);
      emitConversation(result.conversation, "conversation:updated", a.tenantId);
      void notify({
        tenantId: a.tenantId,
        conversationId: v,
        kind: "message",
        messageId: result.message._id,
        senderKind: a.kind,
      }).catch(() => {});
    }
    return result.message;
  }
  @Post(":id/receipt") async receipt(
    @Req() req: Request,
    @Param("id") v: string,
    @Body() raw: unknown,
  ) {
    const a = await auth(req);
    const p = parse(receipt, {
      ...(raw as object),
      conversationId: parse(id, v),
    });
    const read = parse(z.object({ read: z.boolean() }), raw).read;
    const m = await markReceipt(a, p, read);
    const c = await getConversation(a, v);
    emitMessage(a.tenantId, String(c.customerId), m, "message:read:update");
    if (read && a.kind === "staff")
      emitConversation(await enrich(c), "conversation:updated", a.tenantId);
    return m;
  }
  @Get(":id/notes") async notes(@Req() req: Request, @Param("id") v: string) {
    return getNotes(await auth(req), parse(id, v));
  }
  @Post(":id/notes") async note(
    @Req() req: Request,
    @Param("id") v: string,
    @Body() raw: unknown,
  ) {
    const a = await auth(req);
    const n = await addNote(a, parse(id, v), parse(note, raw).content);
    emitStaff(a.tenantId, "note:new", { conversationId: v, note: n });
    return n;
  }
}
