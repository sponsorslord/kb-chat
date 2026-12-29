import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { IoAdapter } from "@nestjs/platform-socket.io";
import mongoose from "mongoose";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import type { Request, Response, NextFunction } from "express";
import { json } from "express";
import { AppModule } from "./app.module";
import { env, allowedOrigin, requireMongoUri } from "./infrastructure/config";
import { models } from "./infrastructure/models";
import { limit } from "./common/security";
import { initPush, closePush } from "./modules/notifications/service";
async function bootstrap() {
  if (env.secret.length < 32 || env.secret.startsWith("replace-with-"))
    throw new Error("JWT_SECRET debe tener 32 caracteres como mínimo");
  await mongoose.connect(requireMongoUri(), { autoIndex: false });
  for (const m of models) await m.createIndexes();
  const app = await NestFactory.create(AppModule, {
    logger: ["log", "error", "warn"],
    bodyParser: true,
  });
  app.useWebSocketAdapter(new IoAdapter(app));
  app.setGlobalPrefix("api");
  if (env.trustProxy > 0)
    app.getHttpAdapter().getInstance().set("trust proxy", env.trustProxy);
  app.use(helmet());
  app.use(cookieParser());
  app.enableCors({
    origin: (origin: string | undefined, cb: (error: Error | null, allow?: boolean) => void) =>
      cb(
        allowedOrigin(origin) ? null : new Error("Origen no permitido"),
        allowedOrigin(origin),
      ),
    credentials: true,
    allowedHeaders: ["Content-Type", "X-KB-Surface", "X-KB-Tenant-Slug"],
  });
  app.use(async (req: Request, res: Response, next: NextFunction) => {
    if (
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      !allowedOrigin(req.get("origin"))
    ) {
      res.status(403).json({ message: "Origen no autorizado" });
      return;
    }
    try {
      await limit("http:" + req.ip, 300, 60);
      next();
    } catch {
      res.status(429).json({ message: "Demasiadas solicitudes" });
    }
  });
  // Only the admin profile editor needs a larger JSON body (up to 12 small
  // Base64 photos). All other JSON endpoints keep the default parser limit.
  const profileJson = json({ limit: "3mb", inflate: false });
  app.use("/api/tenants/settings", (req: Request, res: Response, next: NextFunction) => {
    if (req.method === "PATCH") return profileJson(req, res, next);
    next();
  });
  await initPush();
  await app.listen(env.port, "0.0.0.0");
  const shutdown = async () => {
    await app.close();
    await closePush();
    await mongoose.disconnect();
    process.exit(0);
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
  console.log(JSON.stringify({ event: "api.ready", port: env.port }));
}
bootstrap().catch((e) => {
  console.error(
    "Error iniciando KB Chat:",
    e instanceof Error
      ? e.name === "MongoServerError" || e.name.includes("Mongo")
        ? "MongoDB no disponible; revisá MONGO_URI, credenciales y acceso de red de Atlas"
        : e.message
      : "unknown",
  );
  process.exit(1);
});
