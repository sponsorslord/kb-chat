import {
  BadRequestException,
  ForbiddenException,
  UnauthorizedException,
  HttpException,
} from "@nestjs/common";
import { z } from "zod";
import { randomBytes, createHash } from "node:crypto";
import jwt from "jsonwebtoken";
import type { Request, Response } from "express";
import { env, allowedOrigin, customerOriginMatches, sessionCookieOptions } from "../infrastructure/config";
import { Customer, Session, Tenant, User, oid } from "../infrastructure/models";
import type { Role } from "@kb/shared-types";
import { rateLimiter } from "./runtime";
import { ACCESS_MS, sessionPolicy } from "./session-policy";
export type Actor = {
  tenantId: string;
  subjectId: string;
  kind: "staff" | "customer";
  role?: Role;
  tenantSlug?: string;
};
export const parse = <S extends z.ZodTypeAny>(
  schema: S,
  v: unknown,
): z.output<S> => {
  const r = schema.safeParse(v);
  if (!r.success)
    throw new BadRequestException(
      r.error.issues[0]?.message || "Datos inválidos",
    );
  return r.data;
};
export function staff(a: Actor, admin = false) {
  if (
    a.kind !== "staff" ||
    !a.role ||
    (admin && !["owner", "admin"].includes(a.role))
  )
    throw new ForbiddenException("Permiso insuficiente");
  return a;
}
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const bits = () => randomBytes(48).toString("base64url");
export function cookies(header?: string) {
  return Object.fromEntries(
    (header || "").split(";").flatMap((c) => {
      const i = c.indexOf("=");
      return i > 0 ? [[c.slice(0, i).trim(), c.slice(i + 1).trim()]] : [];
    }),
  );
}
export function assertOrigin(origin?: string) {
  if (!allowedOrigin(origin))
    throw new ForbiddenException("Origen no autorizado");
}
export async function resolveTenant(slug: string, origin?: string) {
  assertOrigin(origin);
  if (origin && !customerOriginMatches(origin, slug))
    throw new ForbiddenException("Dominio no autorizado");
  const t = await Tenant.findOne({ slug, status: "active" }).lean();
  if (!t) throw new BadRequestException("Empresa no disponible");
  return t;
}
export async function actorFromToken(token?: string): Promise<Actor> {
  if (!token) throw new UnauthorizedException("Iniciá sesión");
  let p: Actor;
  try {
    p = jwt.verify(token, env.secret, {
      algorithms: ["HS256"],
      issuer: "kb-chat",
    }) as Actor;
  } catch {
    throw new UnauthorizedException("Sesión vencida");
  }
  const tenant = await Tenant.findOne({
    _id: oid(p.tenantId),
    status: "active",
  })
    .select("slug")
    .lean();
  if (!tenant) throw new UnauthorizedException();
  if (p.kind === "staff") {
    const u = await User.findOne({
      _id: oid(p.subjectId),
      tenantId: oid(p.tenantId),
      status: "active",
    }).lean();
    if (!u) throw new UnauthorizedException();
    return { ...p, role: u.role as Role, tenantSlug: tenant.slug! };
  }
  if (
    p.kind !== "customer" ||
    !(await Customer.exists({
      _id: oid(p.subjectId),
      tenantId: oid(p.tenantId),
    }))
  )
    throw new UnauthorizedException();
  return { ...p, tenantSlug: tenant.slug! };
}
export const surface = (req: Request): Actor["kind"] =>
  req.header("x-kb-surface") === "customer" ? "customer" : "staff";
export function cookieSuffix(kind: Actor["kind"], slug?: string) {
  if (kind === "staff") return "staff";
  if (!slug || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug))
    throw new UnauthorizedException("Empresa no indicada");
  return "customer_" + slug;
}
export async function assertActorOrigin(
  a: Actor,
  origin?: string,
  slug?: string,
) {
  assertOrigin(origin);
  if (a.kind === "customer" && a.tenantSlug !== slug)
    throw new ForbiddenException("Empresa no autorizada");
  if (!origin) return;
  if (a.kind === "staff") {
    if (origin !== env.dashboardOrigin)
      throw new ForbiddenException("Origen del panel no autorizado");
  } else if (!customerOriginMatches(origin, a.tenantSlug || ""))
    throw new ForbiddenException("Origen del chat no autorizado");
}
export const auth = async (req: Request) => {
  const kind = surface(req);
  const slug = req.header("x-kb-tenant-slug");
  const a = await actorFromToken(
    req.cookies?.["kb_access_" + cookieSuffix(kind, slug)],
  );
  if (a.kind !== kind) throw new UnauthorizedException();
  await assertActorOrigin(a, req.get("origin"), slug);
  return a;
};
const cookieOpts = sessionCookieOptions(env.prod, env.crossSiteCookies);
function writeSessionCookies(actor: Actor, res: Response, refresh: string, refreshMs: number) {
  const suffix = cookieSuffix(actor.kind, actor.tenantSlug);
  res.cookie(
    "kb_access_" + suffix,
    jwt.sign(actor, env.secret, {
      algorithm: "HS256",
      issuer: "kb-chat",
      expiresIn: "15m",
    }),
    { ...cookieOpts, maxAge: ACCESS_MS },
  );
  res.cookie("kb_refresh_" + suffix, refresh, {
    ...cookieOpts,
    maxAge: refreshMs,
  });
}
export async function issue(actor: Actor, res: Response, installed = false) {
  const refresh = bits();
  const policy = sessionPolicy(actor.kind, installed);
  await Session.create({
    tenantId: oid(actor.tenantId),
    subjectId: oid(actor.subjectId),
    kind: actor.kind,
    mode: policy.mode,
    hash: hash(refresh),
    expiresAt: new Date(Date.now() + policy.refreshMs),
  });
  writeSessionCookies(actor, res, refresh, policy.refreshMs);
}
export async function rotate(req: Request, res: Response, installed = false) {
  const kind = surface(req);
  const slug = req.header("x-kb-tenant-slug");
  const suffix = cookieSuffix(kind, slug);
  const r = req.cookies?.["kb_refresh_" + suffix];
  if (!r) throw new UnauthorizedException();
  const old = await Session.findOne({
    hash: hash(r),
    kind,
    expiresAt: { $gt: new Date() },
  });
  if (!old) throw new UnauthorizedException("Sesión vencida");
  const actor: Actor = {
    tenantId: String(old.tenantId),
    subjectId: String(old.subjectId),
    kind: old.kind as Actor["kind"],
  };
  const current = await actorFromToken(
    jwt.sign(actor, env.secret, { issuer: "kb-chat", expiresIn: "1m" }),
  );
  await assertActorOrigin(current, req.get("origin"), slug);
  const refresh = bits();
  const policy = sessionPolicy(kind, installed, old.mode || undefined);
  // Atomic rotation avoids deleting a valid session before its replacement
  // is saved. Only one request can consume the same refresh token.
  const consumed = await Session.updateOne({ _id: old._id, hash: hash(r), expiresAt: { $gt: new Date() } }, {
    $set: { hash: hash(refresh), mode: policy.mode, expiresAt: new Date(Date.now() + policy.refreshMs) },
  });
  if (!consumed.modifiedCount) throw new UnauthorizedException("Sesión rotada");
  writeSessionCookies(current, res, refresh, policy.refreshMs);
  return current;
}
export async function logout(req: Request, res: Response) {
  const kind = surface(req);
  const slug = req.header("x-kb-tenant-slug");
  const suffix = cookieSuffix(kind, slug);
  const origin = req.get("origin");
  assertOrigin(origin);
  if (
    origin &&
    (kind === "staff"
      ? origin !== env.dashboardOrigin
      : !customerOriginMatches(origin, slug || ""))
  )
    throw new ForbiddenException();
  const r = req.cookies?.["kb_refresh_" + suffix];
  if (r) await Session.deleteOne({ hash: hash(r), kind });
  res.clearCookie("kb_access_" + suffix, cookieOpts);
  res.clearCookie("kb_refresh_" + suffix, cookieOpts);
}
export async function limit(key: string, max: number, seconds: number) {
  if (!rateLimiter.take(key, max, seconds))
    throw new HttpException("Demasiadas solicitudes. Intentá más tarde.", 429);
}
