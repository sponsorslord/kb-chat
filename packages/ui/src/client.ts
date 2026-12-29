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
  let refreshing: Promise<boolean> | null = null;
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
      refreshing ||= fetch(apiUrl + "/api/auth/refresh", {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "X-KB-Surface": surface,
          ...(tenantSlug ? { "X-KB-Tenant-Slug": tenantSlug() } : {}),
        },
      })
        .then((r) => r.ok)
        .finally(() => {
          refreshing = null;
        });
      if (await refreshing) return raw(path, options, false);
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
  const session = async () =>
    (await post<{ session: Session | null }>("/auth/session")).session;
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
  const enablePush = async () => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window))
      throw Error("Este navegador no admite notificaciones");
    const { publicKey } = await request<{ publicKey: string | null }>(
      "/notifications/key",
    );
    if (!publicKey)
      throw Error("Las notificaciones todavía no están configuradas");
    const permission = await Notification.requestPermission();
    if (permission !== "granted")
      throw Error("Activá el permiso de notificaciones en el navegador");
    await navigator.serviceWorker.register("/sw.js");
    const registration = await navigator.serviceWorker.ready;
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
    await post("/notifications/subscribe", sub.toJSON());
  };
  const disablePush = async () => {
    if (!("serviceWorker" in navigator)) return;
    const registration = await navigator.serviceWorker.getRegistration();
    const sub = await registration?.pushManager.getSubscription();
    if (!sub) return;
    await request("/notifications/subscribe", {
      method: "DELETE",
      body: JSON.stringify({ endpoint: sub.endpoint }),
    });
    await sub.unsubscribe();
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
  };
}
export type Client = ReturnType<typeof makeClient>;
