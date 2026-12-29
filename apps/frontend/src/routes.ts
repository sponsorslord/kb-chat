export type SurfaceRoute =
  | { kind: "marketing" }
  | { kind: "dashboard"; basename: string }
  | { kind: "customer"; slug: string }
  | { kind: "not-found" };

const slugPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const reservedSlugs = ["api", "app", "www"];
const adminPath = "/app/admin";
const normalizePath = (path: string) => path.replace(/\/+$/, "") || "/";
const isAdminPath = (path: string) =>
  path === adminPath || path.startsWith(adminPath + "/");
const isTenantSlug = (value: string) => slugPattern.test(value) && !reservedSlugs.includes(value);

export function resolveSurface(
  hostname: string,
  pathname: string,
  rootDomain: string,
  defaultTenant = "demo",
): SurfaceRoute {
  const host = hostname.toLowerCase();
  const root = rootDomain.toLowerCase();
  const path = normalizePath(pathname);
  const sharedHost = root === "localhost" || host === root || host === "www." + root ||
    host === "localhost" || host === "127.0.0.1" || host.endsWith(".onrender.com");
  if (sharedHost) {
    if (isAdminPath(path)) return { kind: "dashboard", basename: adminPath };
    if (path === "/marketing") return { kind: "marketing" };
    if ((path === "/" || path === "/app") && isTenantSlug(defaultTenant))
      return { kind: "customer", slug: defaultTenant };
    // Preserve old customer links, and separate explicitly addressed tenants.
    const match = /^\/t\/([^/]+)(?:\/chat)?$/.exec(path);
    if (match?.[1] && isTenantSlug(match[1])) return { kind: "customer", slug: match[1] };
    return { kind: "not-found" };
  }

  // Dedicated subdomains remain supported for installations already using them.
  if (host === "app." + root)
    return { kind: "dashboard", basename: isAdminPath(path) ? adminPath : "/" };
  if (host.endsWith("." + root)) {
    const slug = host.slice(0, -root.length - 1);
    if (isTenantSlug(slug) && ["/", "/app", "/chat"].includes(path))
      return { kind: "customer", slug };
  }
  return { kind: "not-found" };
}

export function resolveTenantRoute(
  hostname: string,
  pathname: string,
  rootDomain: string,
  defaultTenant = "demo",
) {
  const surface = resolveSurface(hostname, pathname, rootDomain, defaultTenant);
  if (surface.kind !== "customer") return { slug: "", chat: false, profilePath: "/", chatPath: "/app" };
  const path = normalizePath(pathname);
  const explicitTenant = path.startsWith("/t/") && surface.slug !== defaultTenant;
  const profilePath = explicitTenant ? "/t/" + surface.slug : "/";
  const chatPath = explicitTenant ? profilePath + "/chat" : "/app";
  return {
    slug: surface.slug,
    chat: path === "/app" || path === "/chat" || path.endsWith("/chat"),
    profilePath,
    chatPath,
  };
}
