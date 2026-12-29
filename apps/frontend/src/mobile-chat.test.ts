import { afterEach, describe, expect, it, vi } from "vitest";
import { followMessageListResize, scrollMessagesToEnd } from "../../../packages/ui/src/chat-scroll";
import { makeClient } from "@kb/ui/client";

afterEach(() => vi.unstubAllGlobals());

describe("chat del cliente con teclado", () => {
  it("ajusta solamente el historial cuando cambia su altura y no salta si el usuario lee mensajes anteriores", () => {
    let resize: () => void = () => {};
    let scroll: () => void = () => {};
    const disconnect = vi.fn();
    vi.stubGlobal("ResizeObserver", class { constructor(callback: () => void) { resize = callback; } observe() {} disconnect() { disconnect(); } });
    const list = { scrollHeight: 900, clientHeight: 500, scrollTop: 400, addEventListener: (_: string, callback: () => void) => { scroll = callback; }, removeEventListener: vi.fn() };
    const element = list as unknown as HTMLElement;
    const dispose = followMessageListResize(element);
    list.clientHeight = 260; resize();
    expect(list.scrollTop).toBe(900); // the browser clamps this to its new maximum
    list.scrollTop = 100; scroll();
    list.clientHeight = 240; resize();
    expect(list.scrollTop).toBe(100);
    scrollMessagesToEnd(element);
    expect(list.scrollTop).toBe(900);
    dispose();
    expect(disconnect).toHaveBeenCalledOnce();
  });
});

describe("renovación compartida de sesión del CRM instalado", () => {
  it("declara modo instalado y hace una sola solicitud para renovaciones simultáneas", async () => {
    vi.stubGlobal("window", { matchMedia: () => ({ matches: true }) });
    vi.stubGlobal("navigator", {});
    const session = { actor: { subjectId: "a", tenantId: "t", kind: "staff" } };
    const fetch = vi.fn(async (_url: string, options: RequestInit) => {
      expect(JSON.parse(String(options.body))).toEqual({ installed: true, renew: true });
      return Response.json({ session });
    });
    vi.stubGlobal("fetch", fetch);
    const client = makeClient("staff");
    expect(await Promise.all([client.session(true), client.session(true), client.session()])).toEqual([session, session, session]);
    expect(fetch).toHaveBeenCalledOnce();
  });
});
