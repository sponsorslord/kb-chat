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
  profileImage,
  PROFILE_IMAGE_MAX_BYTES,
} from "@kb/validations";
import { customerOriginMatches, sessionCookieOptions } from "./infrastructure/config";
import { profileFixture, jpegDataUrl } from "./test-fixtures/profile";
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


describe("imágenes comprimidas del perfil", () => {
  it("acepta un JPEG real en Base64 y una URL HTTPS", () => {
    const image = jpegDataUrl(profileFixture(100000));
    expect(profileImage.parse(image)).toBe(image);
    expect(profileImage.parse("https://example.com/photo.jpg")).toBe("https://example.com/photo.jpg");
    const result = landing.parse({
      name: "Empresa", primaryColor: "#123456", secondaryColor: "#abcdef",
      landingConfig: { title: "Perfil", description: "Hola", services: [], profile: {
        avatarUrl: image, coverUrl: image, photos: [{url: image, caption: "Test"}]
      } },
    });
    expect(result.landingConfig.profile?.photos?.[0]?.url).toBe(image);
  });
  it("rechaza imágenes mayores al límite, dimensiones excesivas y datos que no son JPEG", () => {
    expect(profileImage.safeParse(jpegDataUrl(profileFixture(PROFILE_IMAGE_MAX_BYTES))).success).toBe(false);
    const large = profileFixture();
    // Modify the dimensions in the JPEG frame header (32px -> 2000px).
    const sof = large.indexOf(Buffer.from([0xff, 0xc0]));
    expect(sof).toBeGreaterThan(0);
    large.writeUInt16BE(2000, sof + 7);
    expect(profileImage.safeParse(jpegDataUrl(large)).success).toBe(false);
    expect(profileImage.safeParse("data:image/jpeg;base64,YWJj").success).toBe(false);
    expect(profileImage.safeParse("data:image/svg+xml;base64,PHN2Zz4=").success).toBe(false);
  });
});

describe("origen compartido y cookies del despliegue", () => {
  const config = { prod: true, rootDomain: "example.com", customerOrigin: "https://front.example.com", dashboardOrigin: "https://front.example.com" };
  it("permite el frontend configurado y mantiene aislados los subdominios", () => {
    expect(customerOriginMatches(config.customerOrigin, "demo", config)).toBe(true);
    expect(customerOriginMatches("https://demo.example.com", "demo", config)).toBe(true);
    expect(customerOriginMatches("https://otro.example.com", "demo", config)).toBe(false);
    expect(customerOriginMatches("https://evil.com", "demo", config)).toBe(false);
    const dedicated = { ...config, customerOrigin: "https://otro.example.com" };
    expect(customerOriginMatches(dedicated.customerOrigin, "demo", dedicated)).toBe(false);
    expect(customerOriginMatches("https://other.onrender.com", "other", { ...config, rootDomain: "onrender.com" })).toBe(false);
  });
  it("conserva cookies Lax por defecto y activa partición solo en producción con opt-in", () => {
    expect(sessionCookieOptions(true, false)).toMatchObject({ secure: true, httpOnly: true, sameSite: "lax" });
    expect(sessionCookieOptions(false, true)).not.toHaveProperty("partitioned");
    expect(sessionCookieOptions(true, true)).toMatchObject({ secure: true, httpOnly: true, sameSite: "none", partitioned: true });
  });
});
