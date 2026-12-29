import React, { useEffect, useMemo, useState } from "react";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { BrowserRouter, useNavigate, useLocation } from "react-router-dom";
import { create } from "zustand";
import {
  Inbox,
  UserRound,
  UserPlus,
  Clock3,
  CheckCircle2,
  Users,
  Settings,
  Search,
  ChevronDown,
  ArrowLeft,
  PanelRight,
  LogOut,
  Bell,
  Plus,
  Building2,
  Star,
  Ellipsis,
  Filter,
  MessageCircle,
  RefreshCw,
} from "lucide-react";
import {
  Button,
  Input,
  Textarea,
  Avatar,
  Field,
  Status,
  Empty,
  ErrorState,
  Loading,
  dateLabel,
} from "@kb/ui";
import { makeClient, type Session } from "@kb/ui/client";
import { Chat, useConnection, type ChatSocket } from "@kb/ui/chat";
import { landing, landingErrorMessage } from "@kb/validations";
import type {
  Conversation,
  Page,
  Staff,
  Customer,
  Note,
  Tenant,
  PublicProfile,
} from "@kb/shared-types";
import "./style.css";
import { ProfileImageInput } from "./profile-image";
import { AdminBrand, InstallAdminApp } from "./pwa-ui";
const client = makeClient("staff");
const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: 10000 } },
});
const useInbox = create<{
  selected: string | null;
  view: string;
  setSelected: (id: string | null) => void;
  setView: (v: string) => void;
}>((set) => ({
  selected: null,
  view: "all",
  setSelected: (selected) => set({ selected }),
  setView: (view) => set({ view, selected: null }),
}));
const nav = [
  { key: "all", label: "Todas", icon: Inbox },
  { key: "mine", label: "Mis conversaciones", icon: UserRound },
  { key: "unassigned", label: "Sin asignar", icon: UserPlus },
  { key: "pending", label: "Pendientes", icon: Clock3 },
  { key: "closed", label: "Cerradas", icon: CheckCircle2 },
];
function Login() {
  const q = useQueryClient();
  const [slug, setSlug] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const login = useMutation({
    mutationFn: async () => {
      const result = await client.post<Session>("/auth/login", { slug, email, password });
      return client.confirmSession(result);
    },
    onSuccess: (s) => q.setQueryData(["session"], s),
  });
  return (
    <main className="login-layout">
      <section className="login-brand">
        <AdminBrand />
        <div>
          <div className="login-orbit">
            <span />
            <span />
            <span />
            <MessageCircle size={95} strokeWidth={1.3} />
          </div>
          <h1>
            Una conversación
            <br />a la vez.
          </h1>
          <p>Un solo lugar para atender mejor a cada persona.</p>
        </div>
        <span className="login-caption">KB Chat · Atención al cliente</span>
      </section>
      <section className="login-form">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            login.mutate();
          }}
        >
          <div className="mobile-brand">
            <AdminBrand />
          </div>
          <h1>Ingresá a tu equipo</h1>
          <p className="muted">Accedé a tu espacio de atención.</p>
          <Field label="Empresa (slug)">
            <Input
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              autoComplete="organization"
              placeholder="mi-empresa"
              required
            />
          </Field>
          <Field label="Email">
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              placeholder="tu@email.com"
              required
            />
          </Field>
          <Field label="Contraseña">
            <Input
              type="password"
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
          </Field>
          {login.isError && <ErrorState error={login.error} />}
          <Button disabled={login.isPending} type="submit">
            {login.isPending ? "Ingresando…" : "Ingresar"}
          </Button>
          <InstallAdminApp />
        </form>
      </section>
    </main>
  );
}
function Dashboard({ session }: { session: Session }) {
  const q = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const sl = useInbox();
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("conversation");
    if (id && /^[a-f0-9]{24}$/i.test(id)) sl.setSelected(id);
  }, []);
  const { socket, online } = useConnection(client, true);
  const [pushStatus, setPushStatus] = useState("");
  const [pushBusy, setPushBusy] = useState(false);
  const [pushError, setPushError] = useState<unknown>();
  const [mobileNav, setMobileNav] = useState(false);
  const [availability, setAvailability] = useState(
    (session.profile as Staff).availability || "available",
  );
  const availabilityMutation = useMutation({
    mutationFn: (v: string) =>
      client.patch<{ availability: "available" | "away" }>(
        "/users/me/availability",
        { availability: v },
      ),
    onSuccess: (r) => {
      setAvailability(r.availability);
      void q.invalidateQueries({ queryKey: ["team"] });
    },
  });
  const logout = useMutation({
    mutationFn: async () => {
      await client.disablePush().catch(() => {});
      return client.post("/auth/logout");
    },
    onSuccess: () => {
      sl.setView("all");
      q.clear();
      q.setQueryData(["session"], null);
    },
  });
  useEffect(() => {
    let active = true;
    const check = () => void client.getPushStatus().then((enabled) => {
      if (active) setPushStatus(enabled ? "Notificaciones activadas" : "");
    }).catch(() => {});
    check();
    window.addEventListener("focus", check);
    return () => { active = false; window.removeEventListener("focus", check); };
  }, [session.actor.subjectId]);
  const section = location.pathname.startsWith("/contacts")
    ? "contacts"
    : location.pathname.startsWith("/team")
      ? "team"
      : location.pathname.startsWith("/settings")
        ? "settings"
        : "inbox";
  const analytics = useQuery({
    queryKey: ["analytics"],
    queryFn: () => client.request<Record<string, number>>("/analytics"),
    refetchInterval: 30000,
  });
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const handler = (e: MessageEvent) => {
      if (e.data?.type === "conversation" && typeof e.data.id === "string" && /^[a-f0-9]{24}$/i.test(e.data.id)) {
        sl.setView("all");
        sl.setSelected(e.data.id);
        setMobileNav(false);
        navigate("/");
      }
    };
    navigator.serviceWorker.addEventListener("message", handler);
    return () =>
      navigator.serviceWorker.removeEventListener("message", handler);
  }, [navigate]);
  return (
    <div className="app-shell">
      <aside className={"sidebar " + (mobileNav ? "mobile-open" : "")}>
        <div className="workspace-top">
          <AdminBrand />
          <button
            className="workspace"
            onClick={() => {
              navigate("/settings");
              setMobileNav(false);
            }}
          >
            <span className="workspace-logo">
              <Building2 size={18} />
            </span>
            <span>
              <strong>{session.tenant.name}</strong>
              <small>Espacio de trabajo</small>
            </span>
            <ChevronDown size={16} />
          </button>
        </div>
        <div className="nav-group">
          <div className="nav-title">Bandeja de entrada</div>
          {nav.map((n) => (
            <button
              key={n.key}
              className={
                "nav-item " +
                (section === "inbox" && sl.view === n.key ? "active" : "")
              }
              onClick={() => {
                sl.setView(n.key);
                navigate("/");
                setMobileNav(false);
              }}
            >
              <n.icon size={17} />
              <span>{n.label}</span>
              {n.key === "unassigned" && analytics.data?.unassigned ? (
                <span className="nav-count">{analytics.data.unassigned}</span>
              ) : null}
            </button>
          ))}
        </div>
        <div className="nav-group">
          <div className="nav-title">Organización</div>
          {[
            { key: "contacts", label: "Contactos", icon: Users },
            { key: "team", label: "Equipo", icon: UserPlus },
            { key: "settings", label: "Configuración", icon: Settings },
          ].map((n) => (
            <button
              key={n.key}
              className={"nav-item " + (section === n.key ? "active" : "")}
              onClick={() => {
                navigate("/" + n.key);
                setMobileNav(false);
              }}
            >
              <n.icon size={17} />
              {n.label}
            </button>
          ))}
        </div>
        <div className="sidebar-bottom">
          <div className="connection">
            <span className={"presence-dot " + (online ? "online" : "")} />
            {online ? "Conectado" : "Reconectando…"}
            <select
              aria-label="Disponibilidad"
              value={availability}
              disabled={availabilityMutation.isPending}
              onChange={(e) => availabilityMutation.mutate(e.target.value)}
            >
              <option value="available">Disponible</option>
              <option value="away">Ausente</option>
            </select>
          </div>
          {availabilityMutation.isError && (
            <ErrorState error={availabilityMutation.error} />
          )}
          <Button
            variant="ghost"
            disabled={pushBusy}
            onClick={async () => {
              setPushBusy(true);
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
              } finally {
                setPushBusy(false);
              }
            }}
          >
            <Bell size={17} />
            {pushBusy ? "Actualizando…" : pushStatus
              ? "Desactivar notificaciones"
              : "Activar notificaciones"}
          </Button>
          {pushError != null && <ErrorState error={pushError} />}
          <InstallAdminApp />
          <div className="profile">
            <Avatar name={session.profile.name} size={36} />
            <div>
              <strong>{session.profile.name}</strong>
              <small>{session.actor.role}</small>
            </div>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => logout.mutate()}
              aria-label="Cerrar sesión"
            >
              <LogOut size={16} />
            </Button>
          </div>
        </div>
      </aside>
      <div className="mobile-header">
        <Button
          variant="ghost"
          size="icon"
          onClick={() => setMobileNav((v) => !v)}
          aria-label="Abrir menú"
        >
          <Inbox size={22} />
        </Button>
        <AdminBrand />
        <span className={"presence-dot " + (online ? "online" : "")} />
      </div>
      {section === "inbox" ? (
        <InboxView session={session} socket={socket} online={online} />
      ) : (
        <main className="section-page">
          {section === "contacts" ? (
            <Contacts />
          ) : section === "team" ? (
            <Team session={session} socket={socket} />
          ) : (
            <SettingsPage session={session} />
          )}
        </main>
      )}
    </div>
  );
}
function InboxView({
  session,
  socket,
  online,
}: {
  session: Session;
  socket: ChatSocket | null;
  online: boolean;
}) {
  const { selected, view, setSelected } = useInbox();
  const [search, setSearch] = useState("");
  const [priority, setPriority] = useState("");
  const [sort, setSort] = useState("newest");
  const [details, setDetails] = useState(() => window.innerWidth > 1050);
  const q = useQueryClient();
  const list = useInfiniteQuery({
    queryKey: ["conversations", view, search, priority, sort],
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ view, search, priority, sort });
      if (pageParam) params.set("cursor", pageParam);
      return client.request<Page<Conversation>>("/conversations?" + params);
    },
    initialPageParam: "",
    getNextPageParam: (p) => p.nextCursor || undefined,
  });
  const items = list.data?.pages.flatMap((p) => p.items) || [];
  const current = useQuery({
    queryKey: ["conversation", selected],
    queryFn: () => client.request<Conversation>("/conversations/" + selected),
    enabled: !!selected,
  });
  const currentConversation = current.data;
  const team = useQuery({
    queryKey: ["team"],
    queryFn: () => client.request<(Staff & { online: boolean })[]>("/users"),
  });
  useEffect(() => {
    if (!socket) return;
    const handler = () => void q.invalidateQueries({ queryKey: ["team"] });
    socket.on("presence:update", handler);
    return () => {
      socket.off("presence:update", handler);
    };
  }, [socket, q]);
  const patch = useMutation({
    mutationFn: (p: Partial<Conversation>) =>
      client.patch<Conversation>("/conversations/" + selected, p),
    onSuccess: (c) => {
      q.setQueryData(["conversation", selected], c);
      void q.invalidateQueries({ queryKey: ["conversations"] });
    },
  });
  return (
    <main className={"inbox-layout " + (selected ? "has-selected" : "")}>
      <section className="conversation-list">
        <header className="list-header">
          <div className="list-title">
            <h1>
              {nav.find((n) => n.key === view)?.label || "Conversaciones"}
            </h1>
            <Button
              variant="ghost"
              size="icon"
              onClick={() => void list.refetch()}
              aria-label="Actualizar conversaciones"
            >
              <RefreshCw size={17} />
            </Button>
          </div>
          <div className="search-box">
            <Search size={17} />
            <input
              aria-label="Buscar conversaciones"
              placeholder="Buscar conversación…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="list-filter">
            <span className="list-filter-count">{items.length} conversaciones</span>
            <label className="list-filter-control">
              <Clock3 size={15} className="list-filter-icon" aria-hidden="true" />
              <select
                aria-label="Ordenar conversaciones"
                value={sort}
                onChange={(e) => setSort(e.target.value)}
              >
                <option value="newest">Recientes</option>
                <option value="oldest">Antiguas</option>
              </select>
              <ChevronDown size={15} className="list-filter-chevron" aria-hidden="true" />
            </label>
            <label className="list-filter-control">
              <Filter size={15} className="list-filter-icon" aria-hidden="true" />
              <select
                aria-label="Filtrar prioridad"
                value={priority}
                onChange={(e) => setPriority(e.target.value)}
              >
                <option value="">Prioridad</option>
                <option value="normal">Normal</option>
                <option value="high">Alta</option>
                <option value="urgent">Urgente</option>
              </select>
              <ChevronDown size={15} className="list-filter-chevron" aria-hidden="true" />
            </label>
          </div>
        </header>
        <div className="list-scroll">
          {list.isPending ? (
            <Loading />
          ) : list.isError ? (
            <ErrorState error={list.error} retry={() => void list.refetch()} />
          ) : !items.length ? (
            <Empty
              title="No hay conversaciones"
              description="Las nuevas conversaciones aparecerán acá."
            />
          ) : (
            items.map((c) => (
              <button
                key={c._id}
                className={
                  "conversation-card " + (c._id === selected ? "selected" : "")
                }
                onClick={() => setSelected(c._id)}
              >
                <Avatar name={c.customer?.name} size={43} />
                <div className="card-info">
                  <div className="card-top">
                    <strong>{c.customer?.name || "Visitante"}</strong>
                    <time>{dateLabel(c.lastMessageAt)}</time>
                  </div>
                  <div className="card-preview">
                    {c.lastMessage || "Nueva conversación"}
                  </div>
                  <div className="card-bottom">
                    <Status status={c.status} />
                    {c.assignedTo && (
                      <span className="agent-tag">
                        {team.data?.find((u) => u._id === c.assignedTo)?.name ||
                          "Asignada"}
                      </span>
                    )}
                    {c.priority !== "normal" && (
                      <span className={"priority " + c.priority}>
                        <Star size={10} fill="currentColor" />
                      </span>
                    )}
                    {c.unreadCount > 0 && (
                      <span className="unread">{c.unreadCount}</span>
                    )}
                  </div>
                </div>
              </button>
            ))
          )}
          {list.hasNextPage && (
            <Button
              className="load-more"
              variant="ghost"
              onClick={() => void list.fetchNextPage()}
            >
              Cargar más
            </Button>
          )}
        </div>
      </section>
      <section className="conversation-pane">
        {!selected ? (
          <div className="empty-pane">
            <Empty
              title="Elegí una conversación"
              description="Seleccioná un contacto para responder desde tu bandeja de entrada."
            />
          </div>
        ) : current.isPending ? (
          <Loading />
        ) : current.isError ? (
          <ErrorState error={current.error} />
        ) : (
          currentConversation && (
            <>
              <header className="chat-header">
                <Button
                  className="mobile-back"
                  variant="ghost"
                  size="icon"
                  aria-label="Volver a conversaciones"
                  onClick={() => setSelected(null)}
                >
                  <ArrowLeft size={20} />
                </Button>
                <Avatar name={currentConversation.customer?.name} size={42} />
                <div className="chat-heading">
                  <strong>
                    {currentConversation.customer?.name || "Visitante"}
                  </strong>
                  <Status status={currentConversation.status} />
                </div>
                <div className="chat-header-actions">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={patch.isPending}
                    onClick={() =>
                      patch.mutate({
                        status:
                          currentConversation.status === "closed"
                            ? "open"
                            : "closed",
                      })
                    }
                  >
                    {currentConversation.status === "closed"
                      ? "Reabrir"
                      : "Cerrar"}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label="Detalles de conversación"
                    onClick={() => setDetails((v) => !v)}
                  >
                    <PanelRight size={19} />
                  </Button>
                </div>
              </header>
              {patch.isError && <ErrorState error={patch.error} />}
              <div className="thread-layout">
                <Chat
                  key={selected}
                  client={client}
                  socket={socket}
                  online={online}
                  conversationId={selected}
                  surface="staff"
                  closed={currentConversation.status === "closed"}
                />
                {details && (
                  <Details
                    session={session}
                    conversation={currentConversation}
                    team={team.data || []}
                    update={(p) => patch.mutate(p)}
                    socket={socket}
                  />
                )}
              </div>
            </>
          )
        )}
      </section>
    </main>
  );
}
function Details({
  session,
  conversation,
  team,
  update,
  socket,
}: {
  session: Session;
  conversation: Conversation;
  team: (Staff & { online: boolean })[];
  update: (p: Partial<Conversation>) => void;
  socket: ChatSocket | null;
}) {
  const [note, setNote] = useState("");
  const [tags, setTags] = useState(conversation.tags.join(", "));
  const q = useQueryClient();
  useEffect(
    () => setTags(conversation.tags.join(", ")),
    [conversation._id, conversation.tags.join(",")],
  );
  const notes = useQuery({
    queryKey: ["notes", conversation._id],
    queryFn: () =>
      client.request<Note[]>("/conversations/" + conversation._id + "/notes"),
  });
  const add = useMutation({
    mutationFn: () =>
      client.post("/conversations/" + conversation._id + "/notes", {
        content: note,
      }),
    onSuccess: () => {
      setNote("");
      void notes.refetch();
    },
  });
  useEffect(() => {
    if (!socket) return;
    const handler = (p: { conversationId: string }) => {
      if (p.conversationId === conversation._id)
        void q.invalidateQueries({ queryKey: ["notes", conversation._id] });
    };
    socket.on("note:new", handler);
    return () => {
      socket.off("note:new", handler);
    };
  }, [socket, conversation._id, q]);
  return (
    <aside className="details">
      <h3>Contacto</h3>
      <div className="contact-profile">
        <Avatar name={conversation.customer?.name} size={50} />
        <strong>{conversation.customer?.name}</strong>
        <small>
          {conversation.customer?.email ||
            conversation.customer?.phone ||
            "Visitante web"}
        </small>
      </div>
      <div className="detail-group">
        <Field label="Operador">
          <select
            className="kb-input"
            value={conversation.assignedTo || ""}
            onChange={(e) => update({ assignedTo: e.target.value || null })}
          >
            <option value="">Sin asignar</option>
            {team
              .filter((u) => u.status === "active")
              .map((u) => (
                <option key={u._id} value={u._id}>
                  {u.name}
                  {u._id === session.actor.subjectId ? " (vos)" : ""}
                </option>
              ))}
          </select>
        </Field>
        <Field label="Estado">
          <select
            className="kb-input"
            value={conversation.status}
            onChange={(e) =>
              update({ status: e.target.value as Conversation["status"] })
            }
          >
            <option value="open">Abierta</option>
            <option value="pending">Pendiente</option>
            <option value="closed">Cerrada</option>
          </select>
        </Field>
        <Field label="Prioridad">
          <select
            className="kb-input"
            value={conversation.priority}
            onChange={(e) =>
              update({ priority: e.target.value as Conversation["priority"] })
            }
          >
            <option value="normal">Normal</option>
            <option value="high">Alta</option>
            <option value="urgent">Urgente</option>
          </select>
        </Field>
        <Field label="Etiquetas">
          <Input
            placeholder="facturación, soporte"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            onBlur={() => {
              const next = tags
                .split(",")
                .map((t) => t.trim())
                .filter(Boolean);
              if (next.join(",") !== conversation.tags.join(","))
                update({ tags: next });
            }}
          />
        </Field>
      </div>
      <div className="detail-group">
        <h3>Notas internas</h3>
        <p className="muted">Solo visibles para tu equipo.</p>
        {notes.isError && <ErrorState error={notes.error} />}
        <div className="notes">
          {notes.data?.map((n) => (
            <div key={n._id} className="note">
              <strong>
                {team.find((u) => u._id === n.actorId)?.name || "Equipo"}
              </strong>
              <p>{n.content}</p>
              <small>{dateLabel(n.createdAt)}</small>
            </div>
          ))}
        </div>
        <Textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="Agregar nota privada…"
        />
        <Button
          size="sm"
          variant="outline"
          disabled={!note.trim() || add.isPending}
          onClick={() => add.mutate()}
        >
          Guardar nota
        </Button>
        {add.isError && <ErrorState error={add.error} />}
      </div>
    </aside>
  );
}
function Contacts() {
  const [search, setSearch] = useState("");
  const contacts = useQuery({
    queryKey: ["contacts"],
    queryFn: () => client.request<Customer[]>("/customers"),
  });
  return (
    <>
      <h1>Contactos</h1>
      <p className="muted">
        Personas que iniciaron una conversación con tu empresa.
      </p>
      <Input
        className="page-search"
        placeholder="Buscar contacto…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      {contacts.isPending ? (
        <Loading />
      ) : contacts.isError ? (
        <ErrorState error={contacts.error} />
      ) : (
        <div className="data-table">
          <div className="data-row table-head">
            <span>Nombre</span>
            <span>Email</span>
            <span>Teléfono</span>
          </div>
          {contacts.data
            .filter((c) =>
              [c.name, c.email, c.phone].some((v) =>
                v?.toLowerCase().includes(search.toLowerCase()),
              ),
            )
            .map((c) => (
              <div className="data-row" key={c._id}>
                <span>
                  <Avatar name={c.name} size={33} />
                  {c.name}
                </span>
                <span>{c.email || "—"}</span>
                <span>{c.phone || "—"}</span>
              </div>
            ))}
        </div>
      )}
    </>
  );
}
function Team({
  session,
  socket,
}: {
  session: Session;
  socket: ChatSocket | null;
}) {
  const q = useQueryClient();
  const [show, setShow] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("agent");
  const team = useQuery({
    queryKey: ["team"],
    queryFn: () => client.request<(Staff & { online: boolean })[]>("/users"),
  });
  useEffect(() => {
    if (!socket) return;
    const updated = () => void team.refetch();
    socket.on("presence:update", updated);
    return () => {
      socket.off("presence:update", updated);
    };
  }, [socket]);
  const add = useMutation({
    mutationFn: () => client.post("/users", { name, email, password, role }),
    onSuccess: () => {
      setShow(false);
      setName("");
      setEmail("");
      setPassword("");
      void q.invalidateQueries({ queryKey: ["team"] });
    },
  });
  const toggle = useMutation({
    mutationFn: (u: Staff) =>
      client.patch("/users/" + u._id + "/status", {
        status: u.status === "active" ? "disabled" : "active",
      }),
    onSuccess: () => void team.refetch(),
  });
  const admin = session.actor.role !== "agent";
  return (
    <>
      <div className="page-heading">
        <div>
          <h1>Equipo</h1>
          <p className="muted">Gestioná a los operadores de tu empresa.</p>
        </div>
        {admin && (
          <Button onClick={() => setShow((v) => !v)}>
            <Plus size={16} /> Agregar operador
          </Button>
        )}
      </div>
      {show && (
        <form
          className="settings-form"
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate();
          }}
        >
          <Field label="Nombre">
            <Input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          <Field label="Email">
            <Input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
          <Field label="Contraseña temporal">
            <Input
              required
              minLength={12}
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Field>
          <Field label="Rol">
            <select
              className="kb-input"
              value={role}
              onChange={(e) => setRole(e.target.value)}
            >
              <option value="agent">Operador</option>
              {session.actor.role === "owner" && (
                <option value="admin">Administrador</option>
              )}
            </select>
          </Field>
          <Button disabled={add.isPending}>Crear operador</Button>
          {add.isError && <ErrorState error={add.error} />}
        </form>
      )}
      {team.isPending ? (
        <Loading />
      ) : team.isError ? (
        <ErrorState error={team.error} />
      ) : (
        <div className="data-table">
          <div className="data-row team-row table-head">
            <span>Nombre</span>
            <span>Rol</span>
            <span>Disponibilidad</span>
            <span>Acción</span>
          </div>
          {team.data.map((u) => (
            <div className="data-row team-row" key={u._id}>
              <span>
                <Avatar name={u.name} size={34} />
                <span>
                  {u.name}
                  <small>{u.email}</small>
                </span>
              </span>
              <span>{u.role}</span>
              <span>
                <i className={"presence-dot " + (u.online ? "online" : "")} />
                {u.status === "disabled"
                  ? "Desactivado"
                  : u.online
                    ? u.availability === "away"
                      ? "Ausente"
                      : "En línea"
                    : "Desconectado"}
              </span>
              <span>
                {admin &&
                  u.role !== "owner" &&
                  u._id !== session.actor.subjectId &&
                  (u.role !== "admin" || session.actor.role === "owner") && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={toggle.isPending}
                      onClick={() => toggle.mutate(u)}
                    >
                      {u.status === "active" ? "Desactivar" : "Activar"}
                    </Button>
                  )}
              </span>
            </div>
          ))}
        </div>
      )}
      {toggle.isError && <ErrorState error={toggle.error} />}
    </>
  );
}
function SettingsPage({ session }: { session: Session }) {
  const q = useQueryClient();
  const [form, setForm] = useState(session.tenant);
  const [saved, setSaved] = useState(false);
  const [pendingImages, setPendingImages] = useState(0);
  const onImageProcessing = (processing: boolean) => setPendingImages((n) => Math.max(0, n + (processing ? 1 : -1)));
  const mutation = useMutation({
    mutationFn: async () => {
      const result = landing.safeParse({
        name: form.name,
        logo: form.logo?.trim() || "",
        primaryColor: form.primaryColor,
        secondaryColor: form.secondaryColor,
        landingConfig: {
          ...form.landingConfig,
          socials: form.landingConfig.socials
            ?.map((social) => ({ label: social.label.trim(), url: social.url.trim() }))
            .filter((social) => social.label || social.url),
          profile: form.landingConfig.profile && {
            ...form.landingConfig.profile,
            avatarUrl: form.landingConfig.profile.avatarUrl?.trim(),
            coverUrl: form.landingConfig.profile.coverUrl?.trim(),
            photos: form.landingConfig.profile.photos
              ?.map((photo) => ({ url: photo.url.trim(), caption: photo.caption?.trim() }))
              .filter((photo) => photo.url || photo.caption),
          },
        },
        chatConfig: form.chatConfig || {},
        settings: { autoAssign: form.settings?.autoAssign ?? false },
      });
      if (!result.success) throw new Error(landingErrorMessage(result.error));
      return client.patch<Tenant>("/tenants/settings", result.data);
    },
    onSuccess: (tenant) => {
      q.setQueryData(["session"], { ...session, tenant });
      setForm(tenant);
      setSaved(true);
    },
  });
  const config = form.landingConfig;
  const profile = config.profile || {};
  const sampleProfile = session.tenant.slug === "demo" && !profile.displayName;
  const change = (patch: Partial<Tenant["landingConfig"]>) =>
    setForm((v) => ({ ...v, landingConfig: { ...v.landingConfig, ...patch } }));
  const changeProfile = (patch: Partial<PublicProfile>) =>
    setForm((v) => ({
      ...v,
      landingConfig: {
        ...v.landingConfig,
        profile: { ...v.landingConfig.profile, ...patch },
      },
    }));
  const changePhoto = (index: number, patch: Partial<NonNullable<PublicProfile["photos"]>[number]>) =>
    setForm((v) => ({ ...v, landingConfig: { ...v.landingConfig, profile: {
      ...v.landingConfig.profile,
      photos: (v.landingConfig.profile?.photos || []).map((p, i) => i === index ? { ...p, ...patch } : p),
    } } }));
  return (
    <>
      <h1>Configuración</h1>
      <p className="muted">
        Personalizá el perfil público, sus enlaces y los colores de tu empresa.
      </p>
      {session.actor.role === "agent" ? (
        <Empty
          title="Acceso restringido"
          description="Solo un administrador puede modificar la configuración."
        />
      ) : (
        <form
          className="settings-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (pendingImages || mutation.isPending) return;
            setSaved(false);
            mutation.mutate();
          }}
        >
          <Field label="Nombre de empresa">
            <Input
              value={form.name}
              onChange={(e) => setForm((v) => ({ ...v, name: e.target.value }))}
              required
            />
          </Field>
          <ProfileImageInput label="Logo de la empresa" maxSide={512} value={form.logo} disabled={mutation.isPending} onChange={(value) => setForm((v) => ({ ...v, logo: value }))} onProcessing={onImageProcessing} />
          <div className="color-fields">
            <Field label="Color principal">
              <Input
                type="color"
                value={form.primaryColor}
                onChange={(e) =>
                  setForm((v) => ({ ...v, primaryColor: e.target.value }))
                }
              />
            </Field>
            <Field label="Color secundario">
              <Input
                type="color"
                value={form.secondaryColor}
                onChange={(e) =>
                  setForm((v) => ({ ...v, secondaryColor: e.target.value }))
                }
              />
            </Field>
          </div>
          <h3>Perfil público</h3>
          <Field label="Nombre visible del perfil">
            <Input value={profile.displayName || ""} maxLength={100} placeholder={form.name}
              onChange={(e) => changeProfile({ displayName: e.target.value })} />
          </Field>
          <Field label="Usuario o alias">
            <Input value={profile.handle || ""} maxLength={64} placeholder="@usuario"
              onChange={(e) => changeProfile({ handle: e.target.value })} />
          </Field>
          <ProfileImageInput label="Foto de perfil" variant="avatar" maxSide={512} value={profile.avatarUrl} clearFallback={sampleProfile && profile.avatarUrl === undefined} disabled={mutation.isPending} onChange={(value) => changeProfile({ avatarUrl: value })} onProcessing={onImageProcessing} />
          <ProfileImageInput label="Foto de portada" variant="cover" maxSide={1400} value={profile.coverUrl} clearFallback={sampleProfile && profile.coverUrl === undefined} disabled={mutation.isPending} onChange={(value) => changeProfile({ coverUrl: value })} onProcessing={onImageProcessing} />
          <Field label="Telegram (usuario o enlace)">
            <Input value={profile.telegram || ""} placeholder="@usuario o https://t.me/usuario"
              onChange={(e) => changeProfile({ telegram: e.target.value })} />
          </Field>
          <Field label="Presentación del perfil">
            <Input
              value={config.title}
              onChange={(e) => change({ title: e.target.value })}
              required
            />
          </Field>
          <Field label="Biografía">
            <Textarea
              value={config.description}
              onChange={(e) => change({ description: e.target.value })}
            />
          </Field>
          <h3>Galería de fotos</h3>
          <p className="muted">Hasta 9 imágenes. Se comprimen antes de guardarse; podés escribir una descripción debajo de cada una.</p>
          {sampleProfile && profile.photos === undefined && <Button type="button" variant="ghost" size="sm" onClick={() => changeProfile({ photos: [] })}>Ocultar fotos de ejemplo</Button>}
          {(profile.photos || []).map((photo, i) => (
            <div className="service-editor" key={i}>
              <ProfileImageInput label={`Foto ${i + 1}`} maxSide={960} value={photo.url} disabled={mutation.isPending} onChange={(value) => changePhoto(i, { url: value, ...(value ? {} : { caption: "" }) })} onProcessing={onImageProcessing} />
              <Field label={`Texto de foto ${i + 1}`}>
                <Input placeholder="Texto de la foto (opcional)" maxLength={180} value={photo.caption || ""}
                  onChange={(e) => changePhoto(i, { caption: e.target.value })} />
              </Field>
              <Button type="button" variant="ghost" size="sm" disabled={!!pendingImages || mutation.isPending}
                onClick={() => changeProfile({ photos: (profile.photos || []).filter((_, j) => j !== i) })}>Eliminar foto de la galería</Button>
            </div>
          ))}
          <Button type="button" variant="outline" disabled={!!pendingImages || mutation.isPending || (profile.photos?.length || 0) >= 9}
            onClick={() => changeProfile({ photos: [...(profile.photos || []), { url: "", caption: "" }] })}>
            Agregar foto
          </Button>
          <Field label="Contacto">
            <Input
              value={config.contact || ""}
              onChange={(e) => change({ contact: e.target.value })}
            />
          </Field>
          <Field label="Mensaje de bienvenida">
            <Input
              value={form.chatConfig?.welcome || ""}
              onChange={(e) =>
                setForm((v) => ({
                  ...v,
                  chatConfig: { welcome: e.target.value },
                }))
              }
            />
          </Field>
          <label className="field">
            <span>Asignación automática a operadores en línea</span>
            <input
              type="checkbox"
              checked={form.settings?.autoAssign || false}
              onChange={(e) =>
                setForm((v) => ({
                  ...v,
                  settings: { autoAssign: e.target.checked },
                }))
              }
            />
          </label>
          <h3>Servicios</h3>
          {config.services.map((service, i) => (
            <div className="service-editor" key={i}>
              <Input
                placeholder="Título"
                value={service.title}
                onChange={(e) =>
                  change({
                    services: config.services.map((s, j) =>
                      j === i ? { ...s, title: e.target.value } : s,
                    ),
                  })
                }
              />
              <Textarea
                placeholder="Descripción"
                value={service.description}
                onChange={(e) =>
                  change({
                    services: config.services.map((s, j) =>
                      j === i ? { ...s, description: e.target.value } : s,
                    ),
                  })
                }
              />
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() =>
                  change({
                    services: config.services.filter((_, j) => j !== i),
                  })
                }
              >
                Quitar servicio
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              change({
                services: [...config.services, { title: "", description: "" }],
              })
            }
          >
            Agregar servicio
          </Button>
          <h3>Redes sociales</h3>
          {(config.socials || []).map((social, i) => (
            <div className="service-editor" key={i}>
              <Input
                placeholder="Nombre"
                value={social.label}
                onChange={(e) =>
                  change({
                    socials: (config.socials || []).map((s, j) =>
                      j === i ? { ...s, label: e.target.value } : s,
                    ),
                  })
                }
              />
              <Input
                placeholder="https://..."
                value={social.url}
                onChange={(e) =>
                  change({
                    socials: (config.socials || []).map((s, j) =>
                      j === i ? { ...s, url: e.target.value } : s,
                    ),
                  })
                }
              />
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() =>
                  change({
                    socials: (config.socials || []).filter((_, j) => j !== i),
                  })
                }
              >
                Quitar enlace
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            onClick={() =>
              change({
                socials: [...(config.socials || []), { label: "", url: "" }],
              })
            }
          >
            Agregar enlace
          </Button>
          <Button disabled={mutation.isPending || !!pendingImages}>{pendingImages ? "Procesando imágenes…" : mutation.isPending ? "Guardando…" : "Guardar cambios"}</Button>
          {saved && (
            <p role="status" className="success">
              Cambios guardados.
            </p>
          )}
          {mutation.isError && <ErrorState error={mutation.error} />}
        </form>
      )}
    </>
  );
}
function App() {
  const session = useQuery({
    queryKey: ["session"],
    queryFn: client.session,
    retry: false,
    staleTime: Infinity,
  });
  return session.isPending ? (
    <Loading />
  ) : session.isError ? (
    <ErrorState error={session.error} retry={() => void session.refetch()} />
  ) : session.data ? (
    <Dashboard session={session.data} />
  ) : (
    <Login />
  );
}
export default function DashboardRoot({
  basename = "/",
}: {
  basename?: string;
}) {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter basename={basename}>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
