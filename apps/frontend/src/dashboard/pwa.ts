export type InstallPrompt = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
let deferred: InstallPrompt | undefined;
let initialized = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());
export const standalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
export const appleMobile = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export function installMode(): "installed" | "prompt" | "apple" | "none" {
  return standalone() ? "installed" : deferred ? "prompt" : appleMobile() ? "apple" : "none";
}
export function subscribeInstall(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export async function requestInstall() {
  const prompt = deferred;
  if (!prompt) return;
  deferred = undefined;
  changed();
  await prompt.prompt();
  await prompt.userChoice;
  changed();
}
export function initializeAdminPwa() {
  if (initialized) return;
  initialized = true;
  const link = (rel: string, href: string) => {
    const element = document.createElement("link");
    element.rel = rel;
    element.href = href;
    document.head.append(element);
  };
  link("manifest", "/admin.webmanifest");
  link("apple-touch-icon", "/pwa/kbchat-180.png");
  link("icon", "/pwa/kbchat-192.png");
  document.title = "KBchat · CRM";
  for (const [name, content] of [["apple-mobile-web-app-capable", "yes"], ["apple-mobile-web-app-title", "KBchat"], ["apple-mobile-web-app-status-bar-style", "default"]] as const) {
    const meta = document.createElement("meta");
    meta.name = name;
    meta.content = content;
    document.head.append(meta);
  }
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferred = event as InstallPrompt;
    changed();
  });
  window.addEventListener("appinstalled", () => { deferred = undefined; changed(); });
  window.matchMedia("(display-mode: standalone)").addEventListener("change", changed);
  if ("serviceWorker" in navigator && window.isSecureContext) {
    void navigator.serviceWorker.register("/admin-sw.js", { scope: "/app/admin" }).catch((error) => console.warn("No se pudo preparar KBchat PWA", error));
  }
}
