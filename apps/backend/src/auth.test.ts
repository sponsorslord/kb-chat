import "reflect-metadata";
import { describe, expect, it } from "vitest";
import type { Request, Response } from "express";
import { UnauthorizedException } from "@nestjs/common";
import { AuthController } from "./modules/auth/controller";
import { sessionPolicy, ACCESS_MS } from "./common/session-policy";
import { login } from "@kb/validations";

const controller = new AuthController();
const response = {} as Response;
function request(kind: "staff" | "customer", cookies: Record<string, string> = {}) {
  return {
    cookies,
    header: (name: string) => name === "x-kb-surface" ? kind : name === "x-kb-tenant-slug" ? "demo" : undefined,
    get: () => undefined,
  } as unknown as Request;
}

describe("comprobación de sesión al abrir la aplicación", () => {
  it("devuelve sesión nula al abrir el CRM sin cookies", async () => {
    expect(await controller.session(request("staff"), response)).toEqual({ session: null });
  });
  it("devuelve sesión nula al abrir el chat sin cookies", async () => {
    expect(await controller.session(request("customer"), response)).toEqual({ session: null });
  });
  it("devuelve sesión nula si la cookie de acceso es inválida y no existe una de renovación", async () => {
    expect(await controller.session(request("staff", { kb_access_staff: "invalid" }), response)).toEqual({ session: null });
  });
  it("mantiene /auth/me protegido cuando no hay sesión", async () => {
    await expect(controller.me(request("staff"))).rejects.toBeInstanceOf(UnauthorizedException);
  });
});

describe("acceso del CRM y duración renovable", () => {
  it("acepta email normalizado sin empresa y conserva compatibilidad con el login viejo", () => {
    expect(login.parse({ email: " ADMIN@EXAMPLE.COM ", password: "Password2026!", installed: true })).toEqual({ email: "admin@example.com", password: "Password2026!", installed: true });
    expect(login.parse({ slug: "demo", email: "admin@example.com", password: "Password2026!" }).installed).toBe(false);
  });
  it("mantiene acceso corto, navegador 24 horas, PWA 90 días y visitante 30 días", () => {
    const day = 86_400_000;
    expect(ACCESS_MS).toBe(15 * 60_000);
    expect(sessionPolicy("staff")).toEqual({ mode: "web", refreshMs: day });
    expect(sessionPolicy("staff", true)).toEqual({ mode: "pwa", refreshMs: 90 * day });
    expect(sessionPolicy("staff", false, "pwa")).toEqual({ mode: "pwa", refreshMs: 90 * day });
    expect(sessionPolicy("customer", true)).toEqual({ mode: "web", refreshMs: 30 * day });
  });
});
