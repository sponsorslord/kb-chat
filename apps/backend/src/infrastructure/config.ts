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
      env.prod &&
      u.protocol === "https:" &&
      u.hostname.endsWith("." + env.rootDomain) &&
      u.hostname.split(".").length === env.rootDomain.split(".").length + 1
    );
  } catch {
    return false;
  }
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
