import { describe, expect, it } from "vitest";
import {
  message,
  visitor,
  conversationPatch,
  upload,
  landing,
  landingErrorMessage,
  login,
  telegramLink,
} from "@kb/validations";
const id = "507f1f77bcf86cd799439011";
const clientMessageId = "123e4567-e89b-42d3-a456-426614174000";
describe("contratos compartidos", () => {
  it("rechaza mensajes vacíos y acepta texto/archivo", () => {
    expect(
      message.safeParse({ conversationId: id, clientMessageId, content: " " })
        .success,
    ).toBe(false);
    expect(
      message.safeParse({
        conversationId: id,
        clientMessageId,
        content: " Hola ",
      }).success,
    ).toBe(true);
    expect(
      message.safeParse({
        conversationId: id,
        clientMessageId,
        attachmentIds: [id],
      }).success,
    ).toBe(true);
  });
  it("rechaza identificadores inválidos y campos administrativos adicionales", () => {
    expect(conversationPatch.safeParse({ assignedTo: "not-id" }).success).toBe(
      false,
    );
    expect(conversationPatch.safeParse({ tenantId: id }).success).toBe(false);
  });
  it("limita tipo y tamaño de archivos", () => {
    expect(
      upload.safeParse({
        conversationId: id,
        filename: "test.exe",
        mimeType: "application/x-executable",
        size: 100,
      }).success,
    ).toBe(false);
    expect(
      upload.safeParse({
        conversationId: id,
        filename: "test.png",
        mimeType: "image/png",
        size: 21 * 1024 * 1024,
      }).success,
    ).toBe(false);
    expect(
      upload.safeParse({
        conversationId: id,
        filename: "test.png",
        mimeType: "image/png",
        size: 100,
      }).success,
    ).toBe(true);
  });
  it("valida identidad y email", () => {
    expect(visitor.safeParse({ name: "A" }).success).toBe(false);
    expect(visitor.safeParse({ name: "Ana", email: "" }).success).toBe(true);
    expect(
      login.safeParse({
        slug: "../other",
        email: "a@b.com",
        password: "password",
      }).success,
    ).toBe(false);
  });
  it("no permite JavaScript en links de landing", () => {
    expect(
      landing.safeParse({
        name: "Empresa",
        logo: "javascript:alert(1)",
        primaryColor: "#123456",
        secondaryColor: "#abcdef",
        landingConfig: { title: "Hola", description: "Atención", services: [] },
      }).success,
    ).toBe(false);
  });
  it("permite guardar la configuración de un tenant con settings vacío", () => {
    const tenant = {
      name: "Empresa",
      primaryColor: "#123456",
      secondaryColor: "#abcdef",
      landingConfig: { title: "Hola", description: "Atención", services: [] },
    };
    expect(landing.parse({ ...tenant, settings: {} }).settings).toEqual({
      autoAssign: false,
    });
    expect(landing.parse({ ...tenant, settings: { autoAssign: true } }).settings).toEqual({
      autoAssign: true,
    });
    expect(landing.safeParse({ ...tenant, settings: { autoAssign: "true" } }).success).toBe(false);
    const invalid = landing.safeParse({
      ...tenant,
      landingConfig: {
        ...tenant.landingConfig,
        socials: [{ label: "Instagram", url: "" }],
      },
    });
    expect(invalid.success).toBe(false);
    if (!invalid.success) expect(landingErrorMessage(invalid.error)).toContain("Enlace 1 (URL)");
  });
  it("valida y conserva el perfil público, fotos y enlace a Telegram", () => {
    const tenant = {
      name: "Empresa",
      primaryColor: "#123456",
      secondaryColor: "#abcdef",
      landingConfig: {
        title: "Hola", description: "Presentación", services: [],
        profile: {
          displayName: "Ana Pérez", handle: "@anaperez", telegram: "@anaperez",
          avatarUrl: "https://example.com/avatar.jpg", coverUrl: "https://example.com/cover.jpg",
          photos: [{ url: "https://example.com/photo.jpg", caption: "Una foto" }],
        },
      },
    };
    const parsed = landing.parse(tenant).landingConfig.profile;
    expect(parsed).toEqual({ ...tenant.landingConfig.profile, telegram: "https://t.me/anaperez" });
    expect(telegramLink.safeParse("https://t.me").success).toBe(false);
    expect(telegramLink.safeParse("https://t.me.example.com/ana").success).toBe(false);
    expect(telegramLink.safeParse("javascript:alert(1)").success).toBe(false);
    expect(landing.safeParse({ ...tenant, landingConfig: { ...tenant.landingConfig, profile: { photos: [{ url: "http://example.com/one.jpg" }] } } }).success).toBe(false);
  });
});
