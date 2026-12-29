import { io, Socket } from "socket.io-client";
import type {
  Staff,
  Customer,
  Tenant,
  ServerEvents,
  ClientEvents,
  Role,
} from "@kb/shared-types";
export type Surface = "staff" | "customer";
export interface Session {
  actor: { subjectId: string; tenantId: string; kind: Surface; role?: Role };
  tenant: Tenant;
  profile: Staff | Customer;
}
export const apiUrl = (
  import.meta.env.VITE_API_URL || "http://localhost:4000"
).replace(/\/$/, "");
export function makeClient(surface: Surface, tenantSlug?: () => string) {
  let restoring: Promise<Session | null> | null = null;
  const installed = () => surface === "staff" && typeof window !== "undefined" && (
    window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
  const raw = async (
    path: string,
    options: RequestInit = {},
    retry = true,
  ): Promise<Response> => {
    const response = await fetch(apiUrl + "/api" + path, {
      ...options,
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        "X-KB-Surface": surface,
        ...(tenantSlug ? { "X-KB-Tenant-Slug": tenantSlug() } : {}),
        ...options.headers,
      },
    });
    if (
      response.status === 401 &&
      retry &&
      !path.startsWith("/auth/refresh") &&
      !path.startsWith("/auth/login") &&
      !path.startsWith("/auth/session")
    ) {
      if (await session(true)) return raw(path, options, false);
    }
    if (!response.ok) {
      let error: string = "No se pudo completar la solicitud";
      try {
        const data = await response.json();
        error = Array.isArray(data.message)
          ? data.message.join(", ")
          : data.message || error;
      } catch {}
      throw new Error(error);
    }
    return response;
  };
  const request = async <T>(
    path: string,
    options: RequestInit = {},
  ): Promise<T> => (await raw(path, options)).json() as Promise<T>;
  const post = <T>(path: string, data: unknown = {}) =>
    request<T>(path, { method: "POST", body: JSON.stringify(data) });
  const patch = <T>(path: string, data: unknown) =>
    request<T>(path, { method: "PATCH", body: JSON.stringify(data) });
  const session = (renew = false): Promise<Session | null> => {
    if (restoring) return restoring;
    const getSession = async () => {
      const body = { installed: installed(), renew };
      const result = await post<{ session: Session | null }>("/auth/session", body);
      if (result.session || !renew) return result.session;
      // Another tab using an older browser may have just rotated the cookie.
      await new Promise((resolve) => setTimeout(resolve, 250));
      return (await post<{ session: Session | null }>("/auth/session", { ...body, renew: false })).session;
    };
    // Serialize refresh across tabs when Web Locks is available; all calls
    // within this client (HTTP, socket reconnect and session check) share a promise.
    const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
    const task = async (): Promise<Session | null> => {
      if (!locks?.request) return getSession();
      try {
        return await locks.request("kb-session-" + surface + (tenantSlug?.() || ""), getSession);
      } catch (error) {
        if (error instanceof DOMException && (error.name === "SecurityError" || error.name === "NotSupportedError")) return getSession();
        throw error;
      }
    };
    const shared = task().finally(() => { restoring = null; });
    restoring = shared;
    return shared;
  };
  const confirmSession = async (expected: Session) => {
    const current = await session();
    if (!current || current.actor.subjectId !== expected.actor.subjectId || current.actor.tenantId !== expected.actor.tenantId || current.actor.kind !== expected.actor.kind)
      throw new Error("No se pudo guardar la sesión. Revisá que el navegador permita las cookies y que el servidor esté configurado para el dominio del frontend.");
    return current;
  };
  const socket = (): Socket<ServerEvents, ClientEvents> =>
    io(apiUrl, {
      withCredentials: true,
      auth: { surface, tenantSlug: tenantSlug?.() },
      autoConnect: false,
      transports: ["websocket"],
    });
  const upload = async (conversationId: string, file: File) => {
    const params = new URLSearchParams({
      conversationId,
      filename: file.name,
      mimeType: file.type,
      size: String(file.size),
    });
    const r = await request<{ id: string }>("/attachments/upload?" + params, {
      method: "POST",
      body: file,
      headers: { "Content-Type": "application/octet-stream" },
    });
    return r.id;
  };
  const download = async (id: string, filename: string) => {
    const response = await raw("/attachments/" + id + "/download");
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const pushScope = surface === "staff" ? "/app/admin" : "/";
  const pushChannel = surface === "staff" ? "admin-pwa" : "customer-web";
  const pushSupported = () => window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const pushRegistration = async () => {
    if (!("serviceWorker" in navigator)) return undefined;
    const registration = await navigator.serviceWorker.getRegistration(pushScope);
    return registration && new URL(registration.scope).pathname === pushScope ? registration : undefined;
  };
  const removePushEndpoint = (endpoint: string) => request("/notifications/subscribe", { method: "DELETE", body: JSON.stringify({ endpoint }) });
  const removeLegacyStaffPush = async (currentEndpoint?: string) => {
    if (surface !== "staff") return;
    const legacy = await navigator.serviceWorker.getRegistration("/");
    const previous = await legacy?.pushManager.getSubscription();
    if (previous && previous.endpoint !== currentEndpoint)
      await removePushEndpoint(previous.endpoint);
  };
  const getPushStatus = async () => {
    if (!pushSupported() || Notification.permission !== "granted") return false;
    const subscription = await (await pushRegistration())?.pushManager.getSubscription();
    if (!subscription) return false;
    const status = await post<{ subscribed: boolean; channel?: string | null }>("/notifications/status", { endpoint: subscription.endpoint });
    if (!status.subscribed) return false;
    if (status.channel !== pushChannel)
      await post("/notifications/subscribe", { ...subscription.toJSON(), channel: pushChannel });
    // Also reconcile already-enabled installations, not just a manual toggle.
    // Only the legacy endpoint of this actor/browser is removed.
    await removeLegacyStaffPush(subscription.endpoint).catch(() => {});
    return true;
  };
  const enablePush = async () => {
    if (!pushSupported())
      throw Error("Las notificaciones no están disponibles. En iPhone o iPad, instalá KBchat desde Safari y abrilo desde la pantalla de inicio.");
    // Safari requires this call directly within the user's tap, before network requests.
    const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();
    if (permission !== "granted")
      throw Error("Activá el permiso de notificaciones en el navegador");
    const { publicKey } = await request<{ publicKey: string | null }>("/notifications/key");
    if (!publicKey) throw Error("Las notificaciones todavía no están configuradas en el servidor");
    const registration = await navigator.serviceWorker.register(surface === "staff" ? "/admin-sw.js" : "/sw.js", { scope: pushScope });
    // A scoped registration may not yet control this page (e.g. a legacy admin URL).
    // Wait for that specific worker, not navigator.serviceWorker.ready (possibly root).
    for (let i = 0; !registration.active && i < 100; i++)
      await new Promise((resolve) => setTimeout(resolve, 100));
    if (!registration.active) throw Error("No se pudo preparar las notificaciones. Recargá KBchat e intentá nuevamente.");
    const bytes = Uint8Array.from(
      atob(
        publicKey
          .replace(/-/g, "+")
          .replace(/_/g, "/")
          .padEnd(Math.ceil(publicKey.length / 4) * 4, "="),
      ),
      (c) => c.charCodeAt(0),
    );
    const sub =
      (await registration.pushManager.getSubscription()) ||
      (await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: bytes,
      }));
    await post("/notifications/subscribe", { ...sub.toJSON(), channel: pushChannel });
    if (surface === "staff") {
      // Old releases used the root notification worker. Remove only the old
      // staff subscription from the server; don't disturb a customer's worker.
      await removeLegacyStaffPush(sub.endpoint).catch(() => {});
    }
  };
  const disablePush = async () => {
    if (!("serviceWorker" in navigator)) return;
    const registration = await pushRegistration();
    const sub = await registration?.pushManager.getSubscription();
    await removeLegacyStaffPush(sub?.endpoint).catch(() => {});
    if (!sub) return;
    try {
      await removePushEndpoint(sub.endpoint);
    } finally {
      await sub.unsubscribe();
    }
  };
  return {
    request,
    post,
    patch,
    session,
    confirmSession,
    socket,
    upload,
    download,
    enablePush,
    disablePush,
    getPushStatus,
  };
}
export type Client = ReturnType<typeof makeClient>;
