import React, { useEffect, useRef, useState } from "react";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import {
  Paperclip,
  Send,
  Check,
  CheckCheck,
  Download,
  X,
  LoaderCircle,
} from "lucide-react";
import type { Socket } from "socket.io-client";
import type {
  ClientEvents,
  ServerEvents,
  Message,
  Page,
  SendMessage,
} from "@kb/shared-types";
import { Button, Empty, ErrorState, Loading, dateLabel } from "./index";
import type { Client, Surface } from "./client";
import { followMessageListResize, scrollMessagesToEnd } from "./chat-scroll";
export type ChatSocket = Socket<ServerEvents, ClientEvents>;
export function useConnection(client: Client, enabled: boolean) {
  const [socket, setSocket] = useState<ChatSocket | null>(null);
  const [online, setOnline] = useState(false);
  const q = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    const s = client.socket();
    setSocket(s);
    const connected = () => {
      setOnline(true);
      void q.invalidateQueries({ queryKey: ["conversations"] });
      void q.invalidateQueries({ queryKey: ["messages"] });
    };
    const disconnected = () => setOnline(false);
    s.on("connect", connected);
    s.on("disconnect", disconnected);
    s.on("connect_error", () => {
      setOnline(false);
    });
    const refresh = async () => {
      try {
        if (await client.session(true) && !disposed) {
          if (!s.connected) s.connect();
        } else if (!disposed) setOnline(false);
      } catch {
        if (!disposed) setOnline(false);
      }
    };
    const interval = setInterval(() => {
      if (!s.connected) void refresh();
    }, 15000);
    s.on("disconnect", (reason) => {
      if (reason === "io server disconnect") void refresh();
    });
    s.on("conversation:new", () => {
      void q.invalidateQueries({ queryKey: ["conversations"] });
    });
    s.on("conversation:updated", () => {
      void q.invalidateQueries({ queryKey: ["conversations"] });
      void q.invalidateQueries({ queryKey: ["conversation"] });
    });
    s.on("conversation:assigned", () => {
      void q.invalidateQueries({ queryKey: ["conversations"] });
    });
    s.connect();
    return () => {
      disposed = true;
      clearInterval(interval);
      s.disconnect();
      setSocket(null);
      setOnline(false);
    };
  }, [client, enabled, q]);
  return { socket, online };
}
export function Chat({
  client,
  socket,
  online,
  conversationId,
  surface,
  closed = false,
}: {
  client: Client;
  socket: ChatSocket | null;
  online: boolean;
  conversationId: string;
  surface: Surface;
  closed?: boolean;
}) {
  const q = useQueryClient();
  const [draft, setDraft] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<unknown>(null);
  const [sending, setSending] = useState(false);
  const [typing, setTyping] = useState(false);
  const [pending, setPending] = useState<SendMessage | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const messageList = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const lastTyping = useRef(0);
  const delivered = useRef(new Set<string>());
  const read = useRef(new Set<string>());
  const h = useInfiniteQuery({
    queryKey: ["messages", conversationId],
    queryFn: ({ pageParam }) =>
      client.request<Page<Message>>(
        "/conversations/" +
          conversationId +
          "/messages" +
          (pageParam ? "?cursor=" + pageParam : ""),
      ),
    initialPageParam: "",
    getNextPageParam: (p) => p.nextCursor || undefined,
  });
  const messages =
    h.data?.pages
      .slice()
      .reverse()
      .flatMap((p) => p.items) || [];
  const append = (m: Message) => {
    if (m.conversationId !== conversationId) return;
    q.setQueryData<{ pages: Page<Message>[]; pageParams: string[] }>(
      ["messages", conversationId],
      (old) => {
        if (!old) return old;
        const exists = old.pages.some((p) =>
          p.items.some((i) => i._id === m._id),
        );
        return {
          ...old,
          pages: old.pages.map((p, i) =>
            exists
              ? { ...p, items: p.items.map((x) => (x._id === m._id ? m : x)) }
              : i === 0
                ? { ...p, items: [...p.items, m] }
                : p,
          ),
        };
      },
    );
  };
  useEffect(() => {
    setDraft("");
    setFiles([]);
    setError(null);
    setPending(null);
    delivered.current.clear();
    read.current.clear();
  }, [conversationId]);
  useEffect(() => {
    if (!socket) return;
    const start = (p: { conversationId: string }) => {
      if (p.conversationId !== conversationId) return;
      setTyping(true);
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setTyping(false), 4500);
    };
    const stop = (p: { conversationId: string }) => {
      if (p.conversationId === conversationId) setTyping(false);
    };
    const incoming = (m: Message) => {
      append(m);
      void q.invalidateQueries({ queryKey: ["conversations"] });
    };
    socket.on("message:new", incoming);
    socket.on("message:read:update", append);
    socket.on("typing:start", start);
    socket.on("typing:stop", stop);
    const view = () =>
      socket.emit("conversation:view", {
        conversationId:
          document.visibilityState === "visible" && document.hasFocus()
            ? conversationId
            : null,
      });
    view();
    document.addEventListener("visibilitychange", view);
    window.addEventListener("focus", view);
    window.addEventListener("blur", view);
    return () => {
      document.removeEventListener("visibilitychange", view);
      window.removeEventListener("focus", view);
      window.removeEventListener("blur", view);
      socket.off("message:new", incoming);
      socket.off("message:read:update", append);
      socket.off("typing:start", start);
      socket.off("typing:stop", stop);
      socket.emit("conversation:view", { conversationId: null });
      if (timer.current) clearTimeout(timer.current);
    };
  }, [socket, conversationId, q, online]);
  useEffect(() => {
    if (surface === "customer" && messageList.current) {
      scrollMessagesToEnd(messageList.current);
    } else {
      bottom.current?.scrollIntoView({ block: "end" });
    }
  }, [surface, conversationId, messages.at(-1)?._id]);
  useEffect(() => {
    const list = messageList.current;
    if (surface !== "customer" || !list || !window.matchMedia("(max-width: 760px), (hover: none) and (pointer: coarse) and (max-width: 1024px)").matches) return;
    return followMessageListResize(list);
  }, [surface, conversationId]);
  const mark = () => {
    if (!socket?.connected) return;
    for (const m of messages) {
      if (m.senderType === (surface === "staff" ? "agent" : "customer"))
        continue;
      if (!m.deliveredAt && !delivered.current.has(m._id)) {
        delivered.current.add(m._id);
        socket.emit(
          "message:delivered",
          { conversationId, messageId: m._id },
          (ack) => {
            if (!ack.ok) delivered.current.delete(m._id);
          },
        );
      }
      if (
        document.visibilityState === "visible" &&
        document.hasFocus() &&
        !m.readAt &&
        !read.current.has(m._id)
      ) {
        read.current.add(m._id);
        socket.emit(
          "message:read",
          { conversationId, messageId: m._id },
          (ack) => {
            if (!ack.ok) read.current.delete(m._id);
          },
        );
      }
    }
  };
  useEffect(() => {
    mark();
    window.addEventListener("focus", mark);
    document.addEventListener("visibilitychange", mark);
    return () => {
      window.removeEventListener("focus", mark);
      document.removeEventListener("visibilitychange", mark);
    };
  }, [messages, online, socket]);
  const send = async () => {
    if (sending || closed || (!pending && !draft.trim() && !files.length))
      return;
    setSending(true);
    setError(null);
    try {
      const payload = pending || {
        conversationId,
        clientMessageId: crypto.randomUUID(),
        content: draft.trim(),
        attachmentIds: await Promise.all(
          files.map((f) => client.upload(conversationId, f)),
        ),
      };
      setPending(payload);
      let m: Message;
      if (socket?.connected) {
        m = await new Promise<Message>((resolve, reject) => {
          socket.timeout(8000).emit("message:send", payload, (err, ack) => {
            if (err)
              reject(
                Error(
                  "Sin confirmación. Podés reintentar sin duplicar el mensaje.",
                ),
              );
            else if (ack?.ok) resolve(ack.data);
            else reject(Error(ack?.error || "No se pudo enviar"));
          });
        });
      } else {
        m = await client.post<Message>(
          "/conversations/" + conversationId + "/messages",
          payload,
        );
      }
      append(m);
      setDraft("");
      setFiles([]);
      setPending(null);
      socket?.emit("typing:stop", { conversationId });
      void h.refetch();
      void q.invalidateQueries({ queryKey: ["conversations"] });
    } catch (e) {
      setError(e);
    } finally {
      setSending(false);
    }
  };
  return (
    <div className="chat-body">
      <div ref={messageList} className="message-scroll" role="log" aria-live="polite">
        {h.isPending ? (
          <Loading />
        ) : h.isError ? (
          <ErrorState error={h.error} retry={() => void h.refetch()} />
        ) : (
          <>
            {h.hasNextPage && (
              <Button
                variant="ghost"
                onClick={() => void h.fetchNextPage()}
                disabled={h.isFetchingNextPage}
              >
                Ver mensajes anteriores
              </Button>
            )}
            {!messages.length && (
              <Empty
                title="Comenzá la conversación"
                description="Los mensajes se guardan de forma segura."
              />
            )}
            {messages.map((m) => {
              const own =
                m.senderType === (surface === "staff" ? "agent" : "customer");
              return (
                <div
                  className={"message-row " + (own ? "own" : "incoming")}
                  key={m._id}
                >
                  <div className="bubble">
                    {m.content && (
                      <div className="message-content">{m.content}</div>
                    )}
                    {m.attachments.map((a) => (
                      <button
                        key={a._id}
                        className="attachment"
                        onClick={async () => {
                          try {
                            await client.download(a._id, a.filename);
                          } catch (e) {
                            setError(e);
                          }
                        }}
                      >
                        <Download size={16} />
                        <span>{a.filename}</span>
                      </button>
                    ))}
                    <div className="message-meta">
                      {dateLabel(m.createdAt)}
                      {own &&
                        (m.readAt ? (
                          <CheckCheck size={14} className="read-check" />
                        ) : m.deliveredAt ? (
                          <CheckCheck size={14} />
                        ) : (
                          <Check size={14} />
                        ))}
                    </div>
                  </div>
                </div>
              );
            })}
            {typing && (
              <div className="typing">
                <span />
                <span />
                <span /> Escribiendo…
              </div>
            )}
            <div ref={bottom} />
          </>
        )}
      </div>
      {error != null && <ErrorState error={error} />}
      <div className="composer">
        {closed ? (
          <p className="muted">Conversación cerrada.</p>
        ) : (
          <>
            {files.length > 0 && (
              <div className="file-list">
                {files.map((f, i) => (
                  <span key={i}>
                    {f.name}
                    <button
                      aria-label="Quitar archivo"
                      onClick={() =>
                        setFiles((v) => v.filter((_, index) => index !== i))
                      }
                      disabled={!!pending}
                    >
                      <X size={14} />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <form
              className="composer-form"
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
            >
              <input
                ref={input}
                type="file"
                hidden
                multiple
                accept="image/jpeg,image/png,image/webp,image/gif,application/pdf,text/plain"
                onChange={(e) => {
                  setFiles((v) =>
                    [...v, ...Array.from(e.target.files || [])].slice(0, 5),
                  );
                  e.target.value = "";
                }}
              />
              <Button
                variant="ghost"
                size="icon"
                type="button"
                aria-label="Adjuntar archivo"
                disabled={sending || !!pending}
                onClick={() => input.current?.click()}
              >
                <Paperclip size={20} />
              </Button>
              <textarea
                placeholder="Escribí un mensaje…"
                aria-label="Mensaje"
                value={draft}
                disabled={sending || !!pending}
                rows={1}
                onChange={(e) => {
                  setDraft(e.target.value);
                  if (Date.now() - lastTyping.current > 1500) {
                    socket?.emit("typing:start", { conversationId });
                    lastTyping.current = Date.now();
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void send();
                  }
                }}
              />
              <Button
                aria-label={pending ? "Reintentar envío" : "Enviar mensaje"}
                disabled={
                  sending || (!pending && !draft.trim() && !files.length)
                }
                type="submit"
                size="icon"
              >
                {sending ? (
                  <LoaderCircle className="spin" size={18} />
                ) : (
                  <Send size={18} />
                )}
              </Button>
            </form>
            {pending && !sending && (
              <div className="retry-row">
                <span>Mensaje pendiente de confirmación.</span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setPending(null);
                    setError(null);
                  }}
                >
                  Descartar
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
