import { describe, expect, it } from "vitest";
import { resolveSurface, resolveTenantRoute } from "./routes";

describe("routing del frontend unificado", () => {
  for (const [host, root] of [
    ["localhost", "localhost"],
    ["kb-chat-frontend.onrender.com", "localhost"],
    ["kb-chat-frontend.onrender.com", "example.com"],
    ["example.com", "example.com"],
    ["www.example.com", "example.com"],
  ] as const) {
    it(`resuelve las rutas públicas y administrativas en ${host} (${root})`, () => {
      expect(resolveSurface(host, "/", root)).toEqual({ kind: "customer", slug: "demo" });
      expect(resolveTenantRoute(host, "/app", root)).toEqual({ slug: "demo", chat: true, profilePath: "/", chatPath: "/app" });
      expect(resolveSurface(host, "/app/admin", root)).toEqual({ kind: "dashboard", basename: "/app/admin" });
      expect(resolveSurface(host, "/app/admin/settings", root)).toEqual({ kind: "dashboard", basename: "/app/admin" });
      expect(resolveSurface(host, "/app/administer", root)).toEqual({ kind: "not-found" });
      expect(resolveSurface(host, "/marketing", root)).toEqual({ kind: "marketing" });
      expect(resolveSurface(host, "/unknown", root)).toEqual({ kind: "not-found" });
    });
  }
  it("conserva enlaces antiguos del tenant principal y otros tenants", () => {
    expect(resolveTenantRoute("localhost", "/t/demo", "localhost")).toEqual({ slug: "demo", chat: false, profilePath: "/", chatPath: "/app" });
    expect(resolveTenantRoute("localhost", "/t/demo/chat/", "localhost")).toEqual({ slug: "demo", chat: true, profilePath: "/", chatPath: "/app" });
    expect(resolveTenantRoute("localhost", "/t/otro/chat", "localhost")).toEqual({ slug: "otro", chat: true, profilePath: "/t/otro", chatPath: "/t/otro/chat" });
    expect(resolveSurface("localhost", "/", "localhost", "otro")).toEqual({ kind: "customer", slug: "otro" });
  });
  it("conserva el aislamiento entre subdominios de producción", () => {
    expect(resolveSurface("app.example.com", "/team", "example.com")).toEqual({ kind: "dashboard", basename: "/" });
    expect(resolveSurface("app.example.com", "/app/admin/team", "example.com")).toEqual({ kind: "dashboard", basename: "/app/admin" });
    expect(resolveTenantRoute("otro.example.com", "/chat", "example.com")).toEqual({ slug: "otro", chat: true, profilePath: "/", chatPath: "/app" });
    expect(resolveSurface("demo.example.com", "/app/admin", "example.com")).toEqual({ kind: "not-found" });
    expect(resolveSurface("api.example.com", "/", "example.com")).toEqual({ kind: "not-found" });
  });
});
