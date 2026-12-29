/** Estado efímero del único proceso API. No almacena mensajes ni credenciales. */
export class FixedWindowLimiter {
  private readonly windows = new Map<
    string,
    { count: number; expiresAt: number }
  >();
  constructor(
    private readonly capacity = 50_000,
    private readonly now = Date.now,
  ) {}
  take(key: string, max: number, seconds: number): boolean {
    const now = this.now();
    let window = this.windows.get(key);
    if (window && window.expiresAt <= now) {
      this.windows.delete(key);
      window = undefined;
    }
    if (!window) {
      if (this.windows.size >= this.capacity) {
        this.sweep(now);
        if (this.windows.size >= this.capacity) return false;
      }
      window = { count: 0, expiresAt: now + seconds * 1000 };
      this.windows.set(key, window);
    }
    if (window.count >= max) return false;
    window.count++;
    return true;
  }
  sweep(now = this.now()) {
    for (const [key, window] of this.windows) {
      if (window.expiresAt <= now) this.windows.delete(key);
    }
  }
}
type Connection = { tenantId: string; subjectId: string; view: string | null };
export class PresenceRegistry {
  private readonly sockets = new Map<string, Connection>();
  private readonly actors = new Map<string, Set<string>>();
  private key(tenantId: string, subjectId: string) {
    return tenantId + ":" + subjectId;
  }
  connect(socketId: string, tenantId: string, subjectId: string): boolean {
    this.disconnect(socketId);
    const key = this.key(tenantId, subjectId);
    const active = this.actors.get(key) || new Set<string>();
    const first = active.size === 0;
    active.add(socketId);
    this.actors.set(key, active);
    this.sockets.set(socketId, { tenantId, subjectId, view: null });
    return first;
  }
  disconnect(socketId: string): boolean {
    const c = this.sockets.get(socketId);
    if (!c) return false;
    this.sockets.delete(socketId);
    const key = this.key(c.tenantId, c.subjectId);
    const active = this.actors.get(key);
    active?.delete(socketId);
    if (!active?.size) {
      this.actors.delete(key);
      return true;
    }
    return false;
  }
  isOnline(tenantId: string, subjectId: string): boolean {
    return !!this.actors.get(this.key(tenantId, subjectId))?.size;
  }
  view(socketId: string, conversationId: string | null) {
    const c = this.sockets.get(socketId);
    if (c) c.view = conversationId;
  }
  isViewing(
    tenantId: string,
    subjectId: string,
    conversationId: string,
  ): boolean {
    const active = this.actors.get(this.key(tenantId, subjectId));
    if (!active) return false;
    return [...active].some(
      (id) => this.sockets.get(id)?.view === conversationId,
    );
  }
}
export const presence = new PresenceRegistry();
export const rateLimiter = new FixedWindowLimiter();
const cleanup = setInterval(() => rateLimiter.sweep(), 60_000);
cleanup.unref();
