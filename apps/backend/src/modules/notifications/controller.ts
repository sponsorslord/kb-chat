import {
  Controller,
  Get,
  Post,
  Delete,
  Req,
  Body,
  BadRequestException,
} from "@nestjs/common";
import type { Request } from "express";
import { auth, parse } from "../../common/security";
import { push } from "@kb/validations";
import { env } from "../../infrastructure/config";
import { PushSubscription, oid } from "../../infrastructure/models";
import { subscribe } from "./service";
import { scope } from "../conversations/service";
import { z } from "zod";
@Controller("notifications")
export class NotificationsController {
  @Get("key") key() {
    return { publicKey: env.vapid.publicKey && env.vapid.privateKey && env.vapid.subject ? env.vapid.publicKey : null };
  }
  @Post("status") async status(@Req() req: Request, @Body() raw: unknown) {
    const a = await auth(req);
    const p = parse(push.pick({ endpoint: true }), raw);
    if (!env.vapid.publicKey || !env.vapid.privateKey || !env.vapid.subject) return { subscribed: false };
    const subscription = await PushSubscription.findOne({ ...scope(a), subjectId: oid(a.subjectId), kind: a.kind, endpoint: p.endpoint }).select("channel").lean();
    return { subscribed: !!subscription, channel: subscription?.channel || null };
  }
  @Post("subscribe") async subscribe(
    @Req() req: Request,
    @Body() raw: unknown,
  ) {
    const a = await auth(req);
    const p = parse(push.extend({ channel: z.enum(["admin-pwa", "customer-web"]).optional() }), raw);
    if (p.channel && p.channel !== (a.kind === "staff" ? "admin-pwa" : "customer-web"))
      throw new BadRequestException("Canal de notificación no permitido");
    const h = new URL(p.endpoint).hostname;
    if (
      ![
        "fcm.googleapis.com",
        "updates.push.services.mozilla.com",
        "web.push.apple.com",
      ].includes(h) &&
      !h.endsWith(".notify.windows.com") &&
      !h.endsWith(".push.apple.com")
    )
      throw new BadRequestException("Proveedor push no permitido");
    await subscribe(a, p);
    return { ok: true };
  }
  @Delete("subscribe") async remove(@Req() req: Request, @Body() raw: unknown) {
    const a = await auth(req);
    const p = parse(push.pick({ endpoint: true }), raw);
    await PushSubscription.deleteOne({
      ...scope(a),
      subjectId: oid(a.subjectId),
      endpoint: p.endpoint,
    });
    return { ok: true };
  }
}
