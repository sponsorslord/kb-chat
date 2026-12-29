export type SurfaceRoute =
  | { kind: "marketing" }
  | { kind: "dashboard"; basename: string }
  | { kind: "customer"; slug: string }
  | { kind: "not-found" };
const slugPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
export function resolveSurface(
  hostname: string,
  path: string,
  rootDomain: string,
): SurfaceRoute {
  const host = hostname.toLowerCase();
  const root = rootDomain.toLowerCase();
  if (root !== "localhost" && host === "app." + root)
    return { kind: "dashboard", basename: "/" };
  if (root !== "localhost" && host.endsWith("." + root)) {
    const slug = host.slice(0, -root.length - 1);
    if (!["api", "app", "www"].includes(slug) && slugPattern.test(slug))
      return { kind: "customer", slug };
    if (slug === "www") return { kind: "marketing" };
    return { kind: "not-found" };
  }
  // Local routes are intentionally separate from production subdomains.
  if (root === "localhost") {
    if (path === "/app" || path.startsWith("/app/"))
      return { kind: "dashboard", basename: "/app" };
    const parts = path.split("/").filter(Boolean);
    if (parts[0] === "t" && parts[1] && slugPattern.test(parts[1]))
      return { kind: "customer", slug: parts[1] };
    if (path !== "/") return { kind: "not-found" };
  }
  return { kind: "marketing" };
}
export function resolveTenantRoute(
  hostname: string,
  path: string,
  rootDomain: string,
) {
  const surface = resolveSurface(hostname, path, rootDomain);
  if (surface.kind !== "customer") return { slug: "", chat: false, base: "" };
  const base = rootDomain === "localhost" ? "/t/" + surface.slug : "";
  return {
    slug: surface.slug,
    chat: path === base + "/chat" || path === base + "/chat/",
    base,
  };
}
