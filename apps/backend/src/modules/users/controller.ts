import {
  Controller,
  Get,
  Post,
  Patch,
  Req,
  Body,
  Param,
  BadRequestException,
  ForbiddenException,
} from "@nestjs/common";
import { z } from "zod";
import type { Request } from "express";
import bcrypt from "bcryptjs";
import {
  User,
  Customer,
  Conversation,
  AdminAudit,
  oid,
} from "../../infrastructure/models";
import { auth, staff, parse } from "../../common/security";
import { presence } from "../../common/runtime";
import { invite, id } from "@kb/validations";
import { scope } from "../conversations/service";
import { disconnectActor } from "../realtime/gateway";
@Controller()
export class UsersController {
  @Get("users") async team(@Req() req: Request) {
    const a = staff(await auth(req));
    const users = await User.find(scope(a))
      .select("name email role status avatar lastSeenAt availability")
      .limit(200)
      .lean();
    return users.map((u) => ({
      ...u,
      online:
        u.status === "active" && presence.isOnline(a.tenantId, String(u._id)),
    }));
  }
  @Patch("users/me/availability") async availability(
    @Req() req: Request,
    @Body() raw: unknown,
  ) {
    const a = staff(await auth(req));
    const p = parse(
      z.object({ availability: z.enum(["available", "away"]) }),
      raw,
    );
    await User.updateOne({ ...scope(a), _id: oid(a.subjectId) }, { $set: p });
    return p;
  }
  @Post("users") async create(@Req() req: Request, @Body() raw: unknown) {
    const a = staff(await auth(req), true);
    const p = parse(invite, raw);
    if (a.role !== "owner" && p.role === "admin")
      throw new ForbiddenException();
    const email = p.email.toLowerCase();
    if (await User.exists({ email }))
      throw new BadRequestException("Email ya registrado");
    const u = await User.create({
      ...scope(a),
      name: p.name,
      email,
      loginEmail: email,
      role: p.role,
      passwordHash: await bcrypt.hash(p.password, 12),
    }).catch((error) => {
      if ((error as { code?: number }).code === 11000) throw new BadRequestException("Email ya registrado");
      throw error;
    });
    await AdminAudit.create({
      ...scope(a),
      actorId: oid(a.subjectId),
      resourceId: u._id,
      type: "user.created",
      metadata: { role: u.role },
    });
    return {
      _id: u._id,
      name: u.name,
      email: u.email,
      role: u.role,
      status: u.status,
    };
  }
  @Patch("users/:id/status") async status(
    @Req() req: Request,
    @Param("id") v: string,
    @Body() raw: unknown,
  ) {
    const a = staff(await auth(req), true);
    const p = parse(z.object({ status: z.enum(["active", "disabled"]) }), raw);
    const u = await User.findOne({ ...scope(a), _id: oid(parse(id, v)) });
    if (
      !u ||
      u.role === "owner" ||
      (u.role === "admin" && a.role !== "owner") ||
      String(u._id) === a.subjectId
    )
      throw new ForbiddenException();
    u.status = p.status;
    await u.save();
    if (p.status === "disabled") disconnectActor(a.tenantId, String(u._id));
    await AdminAudit.create({
      ...scope(a),
      actorId: oid(a.subjectId),
      resourceId: u._id,
      type: "user.status.updated",
      metadata: { status: p.status },
    });
    return { ok: true };
  }
  @Get("customers") async customers(@Req() req: Request) {
    const a = staff(await auth(req));
    return Customer.find(scope(a))
      .select("name email phone avatar createdAt")
      .sort({ createdAt: -1 })
      .limit(200)
      .lean();
  }
  @Get("analytics") async analytics(@Req() req: Request) {
    const a = staff(await auth(req));
    const [open, pending, closed, unassigned, contacts] = await Promise.all([
      Conversation.countDocuments({ ...scope(a), status: "open" }),
      Conversation.countDocuments({ ...scope(a), status: "pending" }),
      Conversation.countDocuments({ ...scope(a), status: "closed" }),
      Conversation.countDocuments({
        ...scope(a),
        assignedTo: null,
        status: { $ne: "closed" },
      }),
      Customer.countDocuments(scope(a)),
    ]);
    return { open, pending, closed, unassigned, contacts };
  }
}
