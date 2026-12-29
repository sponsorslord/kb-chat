import {
  Body,
  Controller,
  Post,
  Get,
  Req,
  Res,
  UnauthorizedException,
  ForbiddenException,
  Param,
  Header,
  HttpCode,
} from "@nestjs/common";
import type { Request, Response } from "express";
import bcrypt from "bcryptjs";
import { env } from "../../infrastructure/config";
import { User, Tenant, Customer, oid } from "../../infrastructure/models";
import {
  Actor,
  auth,
  issue,
  rotate,
  logout,
  parse,
  limit,
  resolveTenant,
} from "../../common/security";
import { login, visitor, slug } from "@kb/validations";
import { createConversation, customerSafe } from "../conversations/service";
import { emitConversation } from "../realtime/gateway";
import { notify } from "../notifications/service";
async function account(a: Actor) {
  const tenant = await Tenant.findById(oid(a.tenantId))
    .select(
      "name slug logo primaryColor secondaryColor landingConfig chatConfig settings",
    )
    .lean();
  const profile =
    a.kind === "staff"
      ? await User.findOne({ _id: oid(a.subjectId), tenantId: oid(a.tenantId) })
          .select("name email role status avatar availability")
          .lean()
      : await Customer.findOne({
          _id: oid(a.subjectId),
          tenantId: oid(a.tenantId),
        })
          .select("name email phone avatar")
          .lean();
  return { actor: a, tenant, profile };
}
@Controller("auth")
export class AuthController {
  @Post("login") async login(
    @Body() raw: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (req.get("origin") && req.get("origin") !== env.dashboardOrigin)
      throw new ForbiddenException();
    await limit("login:" + req.ip, 12, 60);
    const p = parse(login, raw);
    const t = await Tenant.findOne({ slug: p.slug, status: "active" }).lean();
    const u = t
      ? await User.findOne({
          tenantId: t._id,
          email: p.email.toLowerCase(),
          status: "active",
        })
          .select("+passwordHash")
          .lean()
      : null;
    if (
      !u ||
      !u.passwordHash ||
      !(await bcrypt.compare(p.password, u.passwordHash))
    )
      throw new UnauthorizedException("Credenciales incorrectas");
    const a: Actor = {
      tenantId: String(t!._id),
      subjectId: String(u._id),
      kind: "staff",
      role: u.role as Actor["role"],
    };
    await issue(a, res);
    return account(a);
  }
  @Post("visitor/:slug") async visitor(
    @Param("slug") s: string,
    @Body() raw: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (
      !env.prod &&
      req.get("origin") &&
      req.get("origin") !== env.customerOrigin
    )
      throw new ForbiddenException();
    await limit("visitor:" + req.ip, 20, 60);
    const t = await resolveTenant(parse(slug, s), req.get("origin"));
    const p = parse(visitor, raw);
    let a: Actor | undefined;
    try {
      const previous = await auth(req);
      if (previous.kind === "customer" && previous.tenantId === String(t._id))
        a = previous;
    } catch {}
    if (!a) {
      const c = await Customer.create({ tenantId: t._id, ...p });
      a = {
        tenantId: String(t._id),
        subjectId: String(c._id),
        kind: "customer",
        tenantSlug: s,
      };
      await issue(a, res);
    }
    const result = await createConversation(a);
    if (result.created) {
      emitConversation(result.conversation, "conversation:new", a.tenantId);
      void notify({
        tenantId: a.tenantId,
        conversationId: result.conversation._id,
        kind: "new",
      }).catch(() => {});
    }
    return {
      ...(await account(a)),
      conversation: customerSafe(result.conversation),
    };
  }
  @Get("me") async me(@Req() req: Request) {
    return account(await auth(req));
  }
  // Anonymous visitors are expected when opening the CRM or chat. Keep /me
  // protected, but offer a non-error session check that can renew expired cookies.
  @Post("session")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async session(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    let actor: Actor;
    try {
      actor = await auth(req);
    } catch (error) {
      if (!(error instanceof UnauthorizedException)) throw error;
      try {
        actor = await rotate(req, res);
      } catch (error) {
        if (!(error instanceof UnauthorizedException)) throw error;
        return { session: null };
      }
    }
    return { session: await account(actor) };
  }
  @Post("refresh") async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return account(await rotate(req, res));
  }
  @Post("logout") async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await logout(req, res);
    return { ok: true };
  }
}
