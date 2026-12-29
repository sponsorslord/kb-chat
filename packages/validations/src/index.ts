import { z } from "zod";
export const id = z.string().regex(/^[a-f0-9]{24}$/i, "ID inválido");
export const slug = z.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/);
export const login = z.object({
  slug,
  email: z.string().email().max(254),
  password: z.string().min(8).max(128),
});
export const visitor = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().email().max(254).optional().or(z.literal("")),
  phone: z.string().trim().max(32).optional(),
});
export const message = z
  .object({
    conversationId: id,
    clientMessageId: z.string().uuid(),
    content: z.string().trim().max(10000).default(""),
    attachmentIds: z.array(id).max(5).default([]),
  })
  .refine(
    (v) => v.content.length > 0 || v.attachmentIds.length > 0,
    "Mensaje vacío",
  );
export const receipt = z.object({ conversationId: id, messageId: id });
export const conversationPatch = z
  .object({
    assignedTo: id.nullable().optional(),
    status: z.enum(["open", "pending", "closed"]).optional(),
    priority: z.enum(["normal", "high", "urgent"]).optional(),
    tags: z.array(z.string().trim().min(1).max(32)).max(20).optional(),
  })
  .strict();
export const note = z.object({ content: z.string().trim().min(1).max(4000) });
export const invite = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().email().max(254),
  password: z.string().min(12).max(128),
  role: z.enum(["admin", "agent"]),
});
const safeUrl = z
  .string()
  .url()
  .max(2000)
  .refine((v) => v.startsWith("https://"), "Usá HTTPS");
export const telegramLink = z.string().trim().max(300)
  .transform((value) => /^@?[a-z0-9_]{5,32}$/i.test(value) ? `https://t.me/${value.replace(/^@/, "")}` : value)
  .refine((value) => {
    if (!value) return true;
    try {
      const url = new URL(value);
      return url.protocol === "https:" && ["t.me", "telegram.me"].includes(url.hostname) &&
        !url.username && !url.password && !url.port && url.pathname.length > 1;
    } catch { return false; }
  }, "Ingresá un @usuario o un enlace válido de Telegram (https://t.me/...)");
const publicProfile = z.object({
  displayName: z.string().trim().max(100).optional(),
  handle: z.string().trim().max(64).optional(),
  avatarUrl: safeUrl.or(z.literal("")).optional(),
  coverUrl: safeUrl.or(z.literal("")).optional(),
  telegram: telegramLink.optional(),
  photos: z.array(z.object({ url: safeUrl, caption: z.string().trim().max(180).optional() })).max(9).optional(),
});
export const landing = z.object({
  name: z.string().trim().min(2).max(100),
  logo: safeUrl.optional().or(z.literal("")),
  primaryColor: z.string().regex(/^#[0-9a-f]{6}$/i),
  secondaryColor: z.string().regex(/^#[0-9a-f]{6}$/i),
  landingConfig: z.object({
    title: z.string().min(2).max(160),
    description: z.string().max(2000),
    services: z
      .array(
        z.object({
          title: z.string().max(100),
          description: z.string().max(500),
        }),
      )
      .max(12),
    contact: z.string().max(500).optional(),
    socials: z
      .array(z.object({ label: z.string().max(40), url: safeUrl }))
      .max(8)
      .optional(),
    profile: publicProfile.optional(),
  }),
  chatConfig: z.object({ welcome: z.string().max(300).optional() }).optional(),
  settings: z.object({ autoAssign: z.boolean().default(false) }).optional(),
});
export function landingErrorMessage(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "Datos de configuración inválidos";
  const [section, field, index, property] = issue.path;
  let label = "Configuración";
  if (section === "landingConfig") {
    switch (field) {
      case "title": label = "Título de la página"; break;
      case "description": label = "Descripción"; break;
      case "contact": label = "Contacto"; break;
      case "services":
        label = typeof index === "number"
          ? `Servicio ${index + 1} (${property === "title" ? "título" : "descripción"})`
          : "Servicios";
        break;
      case "socials":
        label = typeof index === "number"
          ? `Enlace ${index + 1} (${property === "url" ? "URL" : "nombre"})`
          : "Redes sociales";
        break;
      case "profile":
        label = index === "displayName" ? "Nombre del perfil" : index === "handle" ? "Usuario del perfil" : index === "avatarUrl" ? "Foto de perfil" : index === "coverUrl" ? "Foto de portada" : index === "telegram" ? "Telegram" : "Galería de fotos";
        break;
    }
  } else if (section === "name") label = "Nombre de empresa";
  else if (section === "logo") label = "Logo";
  else if (section === "primaryColor") label = "Color principal";
  else if (section === "secondaryColor") label = "Color secundario";
  else if (section === "chatConfig") label = "Mensaje de bienvenida";
  else if (section === "settings") label = "Asignación automática";
  const urlField = section === "logo" || (field === "socials" && property === "url") ||
    (field === "profile" && (index === "avatarUrl" || index === "coverUrl" || (index === "photos" && issue.path[4] === "url")));
  return `${label}: ${urlField ? "ingresá una URL válida que comience con https://" : issue.message}`;
}
export const upload = z.object({
  conversationId: id,
  filename: z.string().min(1).max(180),
  mimeType: z.enum([
    "image/jpeg",
    "image/png",
    "image/webp",
    "image/gif",
    "application/pdf",
    "text/plain",
  ]),
  size: z
    .number()
    .int()
    .positive()
    .max(20 * 1024 * 1024),
});
export const push = z.object({
  endpoint: safeUrl,
  keys: z.object({
    p256dh: z.string().min(20).max(200),
    auth: z.string().min(10).max(100),
  }),
});
