import React, { useEffect, useState } from "react";
import { BrowserRouter, useLocation, useNavigate } from "react-router-dom";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import {
  ArrowUpRight,
  ArrowLeft,
  MessageCircle,
  ShieldCheck,
  Bell,
  Plus,
} from "lucide-react";
import {
  Brand,
  Button,
  Input,
  Field,
  Empty,
  ErrorState,
  Loading,
  Avatar,
  Status,
} from "@kb/ui";
import { makeClient, type Session } from "@kb/ui/client";
import { Chat, useConnection } from "@kb/ui/chat";
import type { Tenant, Conversation, Page } from "@kb/shared-types";
import "./style.css";
import ProfilePage, { profileName } from "./profile";
import { resolveTenantRoute } from "../routes";
const client = makeClient(
  "customer",
  () => route(window.location.pathname).slug,
);
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false } },
});
function route(path: string) {
  return resolveTenantRoute(
    window.location.hostname,
    path,
    import.meta.env.VITE_ROOT_DOMAIN || "localhost",
    import.meta.env.VITE_DEFAULT_TENANT || "demo",
  );
}
function CompanyLogo({ tenant }: { tenant: Tenant }) {
  return (
    <div className="company-logo">
      {tenant.logo ? (
        <img src={tenant.logo} alt={tenant.name} />
      ) : (
        <span className="company-symbol">
          {tenant.name.slice(0, 1).toUpperCase()}
        </span>
      )}
      <strong>{tenant.name}</strong>
    </div>
  );
}
function ChatPage({ tenant, profilePath }: { tenant: Tenant; profilePath: string }) {
  const q = useQueryClient();
  const navigate = useNavigate();
  useEffect(() => {
    document.documentElement.classList.add("public-chat-open");
    return () => document.documentElement.classList.remove("public-chat-open");
  }, []);
  const me = useQuery({
    queryKey: ["visitor", tenant.slug],
    queryFn: async () => {
      const s = await client.session();
      return s?.tenant.slug === tenant.slug ? s : null;
    },
    staleTime: Infinity,
  });
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [pushStatus, setPushStatus] = useState("");
  const [pushError, setPushError] = useState<unknown>();
  const identified = useMutation({
    mutationFn: async () => {
      const result = await client.post<Session & { conversation: Conversation }>(
        "/auth/visitor/" + tenant.slug,
        { name, email, phone },
      );
      await client.confirmSession(result);
      return result;
    },
    onSuccess: (r) => {
      q.setQueryData(["visitor", tenant.slug], r);
      setSelected(r.conversation._id);
      void q.invalidateQueries({ queryKey: ["conversations"] });
    },
  });
  const list = useQuery({
    queryKey: ["conversations", "visitor", tenant.slug],
    queryFn: () =>
      client.request<Page<Conversation>>("/conversations?view=all"),
    enabled: !!me.data,
  });
  const { socket, online } = useConnection(client, !!me.data);
  const c = useQuery({
    queryKey: ["conversation", selected],
    queryFn: () => client.request<Conversation>("/conversations/" + selected),
    enabled: !!selected,
  });
  const create = useMutation({
    mutationFn: () => client.post<Conversation>("/conversations"),
    onSuccess: (r) => {
      setSelected(r._id);
      void q.invalidateQueries({ queryKey: ["conversations"] });
    },
  });
  useEffect(() => {
    if (me.data && list.data && !selected) {
      const existing =
        list.data.items.find((c) => c.status !== "closed") ||
        list.data.items[0];
      if (existing) setSelected(existing._id);
      else create.mutate();
    }
  }, [me.data, list.data, selected]);
  return (
    <main className={"public-chat" + (me.data && selected && c.data ? " public-chat--conversation" : "")}>
      <header className="public-chat-header">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Volver a la página"
          onClick={() => navigate(profilePath)}
        >
          <ArrowLeft size={20} />
        </Button>
        <CompanyLogo tenant={tenant} />
        <div className="header-end">
          {me.data && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={
                pushStatus
                  ? "Desactivar notificaciones"
                  : "Activar notificaciones"
              }
              onClick={async () => {
                setPushError(null);
                try {
                  if (pushStatus) {
                    await client.disablePush();
                    setPushStatus("");
                  } else {
                    await client.enablePush();
                    setPushStatus("Notificaciones activadas");
                  }
                } catch (e) {
                  setPushError(e);
                }
              }}
            >
              <Bell size={20} />
            </Button>
          )}
        </div>
      </header>
      {pushStatus && (
        <div className="push-banner" role="status">
          {pushStatus}
        </div>
      )}
      {pushError != null && <ErrorState error={pushError} />}
      <div className="public-chat-shell">
        {me.isPending ? (
          <Loading />
        ) : me.isError ? (
          <ErrorState error={me.error} retry={() => void me.refetch()} />
        ) : !me.data ? (
          <div className="visitor-card">
            <div className="visitor-icon">
              <MessageCircle size={35} />
            </div>
            <h1>{tenant.chatConfig?.welcome || "¡Hola! Hablemos."}</h1>
            <p>Contanos quién sos para empezar.</p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                identified.mutate();
              }}
            >
              <Field label="Tu nombre">
                <Input
                  autoComplete="name"
                  required
                  minLength={2}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Nombre y apellido"
                />
              </Field>
              <Field label="Email (opcional)">
                <Input
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="tu@email.com"
                />
              </Field>
              <Field label="Teléfono (opcional)">
                <Input
                  type="tel"
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+54 9 …"
                />
              </Field>
              {identified.isError && <ErrorState error={identified.error} />}
              <Button disabled={identified.isPending}>
                Empezar chat <ArrowUpRight size={17} />
              </Button>
              <span className="visitor-privacy">
                <ShieldCheck size={15} /> No necesitás crear una cuenta.
              </span>
            </form>
          </div>
        ) : (
          <div className="public-thread">
            <div className="public-thread-head">
              <Avatar name={tenant.name} size={43} />
              <div>
                <strong>{tenant.name}</strong>
                <span className="muted">
                  {online ? "Conectado" : "Reconectando…"}
                </span>
              </div>
              {list.data && list.data.items.length > 1 && (
                <select
                  className="kb-input history-select"
                  aria-label="Conversaciones anteriores"
                  value={selected || ""}
                  onChange={(e) => setSelected(e.target.value)}
                >
                  {list.data.items.map((v, i) => (
                    <option key={v._id} value={v._id}>
                      Conversación {list.data!.items.length - i} ·{" "}
                      {v.status === "closed" ? "Cerrada" : "Activa"}
                    </option>
                  ))}
                </select>
              )}
            </div>
            {create.isError && <ErrorState error={create.error} />}{" "}
            {list.isError && <ErrorState error={list.error} />}{" "}
            {c.isError && <ErrorState error={c.error} />}{" "}
            {selected && c.data ? (
              <>
                <Chat
                  key={selected}
                  client={client}
                  socket={socket}
                  online={online}
                  surface="customer"
                  conversationId={selected}
                  closed={c.data.status === "closed"}
                />
                {c.data.status === "closed" && (
                  <div className="new-chat">
                    <Button
                      onClick={() => create.mutate()}
                      disabled={create.isPending}
                    >
                      <Plus size={17} /> Nueva conversación
                    </Button>
                  </div>
                )}
              </>
            ) : (
              <Loading />
            )}
          </div>
        )}
      </div>
      <div className="public-powered">
        Atención con <Brand />
      </div>
    </main>
  );
}
function App() {
  const { pathname, search, hash } = useLocation();
  const navigate = useNavigate();
  const { slug, chat, profilePath, chatPath } = route(pathname);
  useEffect(() => {
    const canonical = chat ? chatPath : profilePath;
    if (slug && pathname !== canonical)
      navigate(canonical + search + hash, { replace: true });
  }, [slug, chat, pathname, profilePath, chatPath, search, hash, navigate]);
  const tenant = useQuery({
    queryKey: ["tenant", slug],
    queryFn: () => client.request<Tenant>("/tenants/public/" + slug),
    enabled: !!slug,
  });
  useEffect(() => {
    if (!tenant.data) return;
    document.title = (chat ? tenant.data.name : profileName(tenant.data)) + " · Contacto";
    document
      .querySelector('meta[name="description"]')
      ?.setAttribute(
        "content",
        tenant.data.landingConfig.description || "Contactá con nuestro equipo",
      );
    document.documentElement.style.setProperty(
      "--accent",
      tenant.data.primaryColor,
    );
    document.documentElement.style.setProperty(
      "--accent-soft",
      tenant.data.secondaryColor,
    );
  }, [tenant.data, chat]);
  if (!slug)
    return (
      <Empty
        title="Empresa no indicada"
        description="Abrí el enlace de atención de tu empresa."
      />
    );
  if (tenant.isPending) return <Loading />;
  if (tenant.isError)
    return (
      <ErrorState error={tenant.error} retry={() => void tenant.refetch()} />
    );
  return chat ? (
    <ChatPage tenant={tenant.data} profilePath={profilePath} />
  ) : (
    <ProfilePage tenant={tenant.data} chatPath={chatPath} />
  );
}
export default function CustomerRoot() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
