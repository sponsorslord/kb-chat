import "reflect-metadata";
import { describe, expect, it } from "vitest";
import type { Request, Response } from "express";
import { UnauthorizedException } from "@nestjs/common";
import { AuthController } from "./modules/auth/controller";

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
