import { test, expect } from "@playwright/test";
test("visitante y operador intercambian mensajes, recuperan historial y gestionan conversación", async ({
  browser,
}) => {
  const customer = await browser.newContext();
  const staff = await browser.newContext();
  const visitor = await customer.newPage();
  const dashboard = await staff.newPage();
  const name = "E2E " + Date.now();
  await dashboard.goto("http://localhost:5173/app/admin");
  await dashboard.getByLabel("Empresa (slug)").fill("demo");
  await dashboard.getByLabel("Email").fill("owner@demo.kb");
  await dashboard.getByLabel("Contraseña").fill("DemoPass2026!");
  await dashboard
    .getByRole("button", { name: "Ingresar", exact: true })
    .click();
  await expect(
    dashboard.getByPlaceholder("Buscar conversación…"),
  ).toBeVisible();
  await visitor.goto("http://localhost:5173/");
  await visitor
    .getByRole("link", { name: "Chat web" })
    .click();
  await expect(visitor).toHaveURL("http://localhost:5173/app");
  await visitor.getByLabel("Tu nombre").fill(name);
  await visitor.getByRole("button", { name: "Empezar chat" }).click();
  await visitor
    .getByLabel("Mensaje", { exact: true })
    .fill("Hola desde visitante " + name);
  await visitor.getByRole("button", { name: "Enviar mensaje" }).click();
  await dashboard.getByPlaceholder("Buscar conversación…").fill(name);
  await dashboard
    .getByRole("button", { name: new RegExp(name) })
    .first()
    .click();
  await expect(
    dashboard.getByText("Hola desde visitante " + name, { exact: true }),
  ).toBeVisible();
  await dashboard
    .getByLabel("Mensaje", { exact: true })
    .fill("Respuesta del equipo " + name);
  await dashboard.getByRole("button", { name: "Enviar mensaje" }).click();
  await expect(
    visitor.getByText("Respuesta del equipo " + name, { exact: true }),
  ).toBeVisible();
  await visitor.reload();
  await expect(
    visitor.getByText("Respuesta del equipo " + name, { exact: true }),
  ).toBeVisible();
  await dashboard
    .getByPlaceholder("Agregar nota privada…")
    .fill("Nota interna " + name);
  await dashboard.getByRole("button", { name: "Guardar nota" }).click();
  await expect(
    dashboard.getByText("Nota interna " + name, { exact: true }),
  ).toBeVisible();
  await expect(
    visitor.getByText("Nota interna " + name, { exact: true }),
  ).toHaveCount(0);
  {
    await dashboard.locator("input[type=file]").setInputFiles({
      name: "prueba.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("archivo e2e"),
    });
    await dashboard.getByRole("button", { name: "Enviar mensaje" }).click();
    await expect(
      visitor.getByRole("button", { name: "prueba.txt" }),
    ).toBeVisible();
  }
  await dashboard.getByRole("button", { name: "Cerrar", exact: true }).click();
  await expect(
    visitor.getByText("Conversación cerrada.", { exact: true }),
  ).toBeVisible();
  await dashboard.getByRole("button", { name: "Reabrir", exact: true }).click();
  await expect(visitor.getByLabel("Mensaje", { exact: true })).toBeEnabled();
  await customer.close();
  await staff.close();
});
