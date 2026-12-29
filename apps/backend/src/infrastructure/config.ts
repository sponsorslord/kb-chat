import dotenv from "dotenv";
import { resolve } from "node:path";
dotenv.config({ path: resolve(process.cwd(), "../../.env") });
dotenv.config();
export const env = {
  port: Number(process.env.PORT || 4000),
  maxUploadBytes: Math.min(
    20 * 1024 * 1024,
    Math.max(1024, Number(process.env.MAX_UPLOAD_BYTES || 20 * 1024 * 1024)),
  ),
  mongo: process.env.MONGO_URI || "",
  secret: process.env.JWT_SECRET || "",
  prod: process.env.NODE_ENV === "production",
  rootDomain: process.env.ROOT_DOMAIN || "localhost",
  dashboardOrigin: process.env.DASHBOARD_ORIGIN || "http://localhost:5173",
  customerOrigin: process.env.CUSTOMER_ORIGIN || "http://localhost:5173",
  defaultTenant: process.env.DEFAULT_TENANT || "demo",
  crossSiteCookies: process.env.CROSS_SITE_COOKIES === "true",
  trustProxy: Number(process.env.TRUST_PROXY_HOPS || 0),
  origins: (process.env.ALLOWED_ORIGINS || "http://localhost:5173")
    .split(",")
    .map((s) => s.trim()),
  vapid: {
    publicKey: process.env.VAPID_PUBLIC_KEY || "",
    privateKey: process.env.VAPID_PRIVATE_KEY || "",
    subject: process.env.VAPID_SUBJECT || "",
  },
};
export function allowedOrigin(origin?: string) {
  if (!origin) return true;
  if (env.origins.includes(origin)) return true;
  try {
    const u = new URL(origin);
    return (
      env.prod && env.rootDomain !== "localhost" && env.rootDomain !== "onrender.com" &&
      u.protocol === "https:" &&
      u.hostname.endsWith("." + env.rootDomain) &&
      u.hostname.split(".").length === env.rootDomain.split(".").length + 1
    );
  } catch {
    return false;
  }
}

// A shared frontend may deliberately host the profile, chat and CRM as paths.
// Dedicated tenant subdomains remain restricted to their own tenant.
export function customerOriginMatches(
  origin: string,
  slug: string,
  config: Pick<typeof env, "prod" | "rootDomain" | "customerOrigin" | "dashboardOrigin"> = env,
) {
  if (!config.prod) return origin === config.customerOrigin;
  try {
    const url = new URL(origin);
    if (url.protocol !== "https:" || url.origin !== origin) return false;
    if (config.customerOrigin === config.dashboardOrigin && origin === config.customerOrigin) return true;
    return config.rootDomain !== "localhost" && config.rootDomain !== "onrender.com" &&
      url.hostname === slug + "." + config.rootDomain;
  } catch { return false; }
}

export function sessionCookieOptions(prod: boolean, crossSite: boolean) {
  const partitioned = prod && crossSite;
  return {
    httpOnly: true,
    secure: prod,
    sameSite: partitioned ? "none" as const : "lax" as const,
    ...(partitioned ? { partitioned: true } : {}),
    path: "/",
  };
}

export function requireMongoUri() {
  if (
    !env.mongo ||
    !/^mongodb(?:\+srv)?:\/\//.test(env.mongo) ||
    env.mongo.includes("cluster.example.mongodb.net")
  ) {
    throw new Error("Configurá MONGO_URI con la URL de MongoDB Atlas en .env");
  }
  return env.mongo;
}
