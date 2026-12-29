import { describe, expect, it } from "vitest";
import { resolveSurface, resolveTenantRoute } from "./routes";
describe("routing del frontend unificado", () => {
  it("separa marketing, dashboard y sitio local", () => {
    expect(resolveSurface("localhost", "/", "localhost")).toEqual({
      kind: "marketing",
    });
    expect(resolveSurface("localhost", "/app/settings", "localhost")).toEqual({
      kind: "dashboard",
      basename: "/app",
    });
    expect(
      resolveTenantRoute("localhost", "/t/demo/chat", "localhost"),
    ).toEqual({ slug: "demo", chat: true, base: "/t/demo" });
    expect(resolveSurface("localhost", "/unknown", "localhost")).toEqual({
      kind: "not-found",
    });
  });
  it("resuelve dominios de producción sin mezclar empresas y rutas de staff", () => {
    expect(resolveSurface("example.com", "/", "example.com")).toEqual({
      kind: "marketing",
    });
    expect(resolveSurface("app.example.com", "/team", "example.com")).toEqual({
      kind: "dashboard",
      basename: "/",
    });
    expect(
      resolveTenantRoute("demo.example.com", "/chat", "example.com"),
    ).toEqual({ slug: "demo", chat: true, base: "" });
    expect(resolveSurface("demo.example.com", "/app", "example.com")).toEqual({
      kind: "customer",
      slug: "demo",
    });
    expect(resolveSurface("api.example.com", "/", "example.com")).toEqual({
      kind: "not-found",
    });
  });
});
