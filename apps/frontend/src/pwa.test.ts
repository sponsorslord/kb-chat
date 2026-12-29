import { afterEach, describe, expect, it, vi } from "vitest";
import manifest from "../public/admin.webmanifest?raw";
import adminWorker from "../public/admin-sw.js?raw";
import { resolveSurface } from "./routes";
import { installMobileViewport } from "./mobile-viewport";

afterEach(() => vi.unstubAllGlobals());

describe("PWA del CRM", () => {
  it("abre el panel y queda fuera del perfil y del chat público", () => {
    const m = JSON.parse(manifest);
    expect(m.short_name).toBe("KBchat");
    expect(m.display).toBe("standalone");
    expect(m.start_url).toBe("/app/admin");
    expect(m.scope).toBe("/app/admin");
    expect(resolveSurface("localhost", m.start_url, "localhost").kind).toBe("dashboard");
    expect(resolveSurface("localhost", "/app", "localhost").kind).toBe("customer");
    expect(resolveSurface("localhost", "/", "localhost").kind).toBe("customer");
    expect(m.icons).toEqual(expect.arrayContaining([expect.objectContaining({sizes:"192x192"}), expect.objectContaining({sizes:"512x512", purpose:"maskable"})]));
  });
  function worker() {
    const handlers = new Map<string, (event: any) => void>();
    const focus = vi.fn();
    const navigate = vi.fn(async () => ({ focus }));
    const openWindow = vi.fn();
    const showNotification = vi.fn(async () => {});
    const self = {
      location: { origin: "https://example.com" },
      addEventListener: (name: string, handler: (event: any) => void) => handlers.set(name, handler),
      registration: { showNotification },
      clients: { matchAll: async () => [{ url: "https://example.com/app", navigate: vi.fn() }, { url: "https://example.com/app/admin/settings", navigate }], openWindow },
    };
    // Load the actual worker's listeners with browser APIs stubbed. No network.
    new Function("self", adminWorker)(self);
    return { handlers, focus, navigate, openWindow, showNotification };
  }
  it("abre una conversación desde una notificación sin reutilizar la ventana pública", async () => {
    const w = worker();
    const id = "507f1f77bcf86cd799439011";
    const waitUntil = vi.fn();
    w.handlers.get("push")?.({ data: { json: () => ({ conversationId: id, title: "Nuevo mensaje" }) }, waitUntil });
    expect(w.showNotification).toHaveBeenCalledWith("Nuevo mensaje", expect.objectContaining({ tag: id, data: { conversationId: id } }));
    w.handlers.get("notificationclick")?.({ notification: { close: vi.fn(), data: { conversationId: id } }, waitUntil });
    await waitUntil.mock.lastCall?.[0];
    expect(w.navigate).toHaveBeenCalledWith("https://example.com/app/admin?conversation=" + id);
    expect(w.focus).toHaveBeenCalledOnce();
    expect(w.openWindow).not.toHaveBeenCalled();
  });
  it("no intercepta API, adjuntos ni navegación pública", () => {
    const w = worker();
    const respondWith = vi.fn();
    for (const [url, mode] of [["https://example.com/app", "navigate"], ["https://example.com/api/conversations", "cors"], ["https://backend.example.com/api/attachments/1", "cors"]]) {
      w.handlers.get("fetch")?.({ request: { url, mode }, respondWith });
    }
    expect(respondWith).not.toHaveBeenCalled();
  });
});

describe("viewport mobile", () => {
  it("reduce el alto al abrir el teclado, lo restaura y respeta el zoom manual", () => {
    const styles = new Map<string, string>();
    const handlers: Record<string, () => void> = {};
    const viewport = { height: 800, offsetTop: 0, scale: 1, addEventListener: (name: string, callback: () => void) => { handlers[name] = callback; } };
    const dataset: Record<string, string> = {};
    vi.stubGlobal("window", { matchMedia: () => ({ matches: true, addEventListener: () => {} }), innerWidth: 390, innerHeight: 800, visualViewport: viewport, addEventListener: () => {} });
    vi.stubGlobal("document", { documentElement: { style: { setProperty: (name: string, value: string) => styles.set(name, value), removeProperty: (name: string) => styles.delete(name) }, dataset }, activeElement: { matches: () => true }, addEventListener: () => {} });
    vi.stubGlobal("requestAnimationFrame", (callback: () => void) => { callback(); return 1; });
    vi.stubGlobal("cancelAnimationFrame", () => {});
    installMobileViewport();
    expect(styles.get("--kb-viewport-height")).toBe("800px");
    viewport.height = 490; viewport.offsetTop = 20; handlers.resize?.();
    expect(styles.get("--kb-viewport-height")).toBe("490px");
    expect(styles.get("--kb-viewport-top")).toBe("20px");
    expect(dataset.keyboardOpen).toBe("true");
    viewport.height = 800; viewport.offsetTop = 0; handlers.resize?.();
    expect(styles.get("--kb-viewport-height")).toBe("800px");
    expect(dataset.keyboardOpen).toBe("false");
    viewport.scale = 2; viewport.height = 400; handlers.resize?.();
    expect(styles.get("--kb-viewport-height")).toBe("800px");
  });
});
