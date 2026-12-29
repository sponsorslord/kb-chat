export type SessionMode = "web" | "pwa";
export const ACCESS_MS = 15 * 60_000;
const DAY = 86_400_000;
export function sessionPolicy(kind: "staff" | "customer", installed = false, previous?: string) {
  // Installed and browser contexts can share a cookie jar. Don't shorten an
  // existing PWA session just because another tab in that jar is not installed.
  const mode: SessionMode = kind === "staff" && (installed || previous === "pwa") ? "pwa" : "web";
  return { mode, refreshMs: kind === "customer" ? 30 * DAY : mode === "pwa" ? 90 * DAY : DAY };
}
