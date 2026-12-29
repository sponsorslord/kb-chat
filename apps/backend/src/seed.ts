import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { env, requireMongoUri } from "./infrastructure/config";
import {
  Tenant,
  User,
  Customer,
  Conversation,
  Message,
  models,
} from "./infrastructure/models";
async function run() {
  if (env.prod && !process.env.SEED_TENANT)
    throw Error("No se permite el seed de demo en producción");
  await mongoose.connect(requireMongoUri());
  for (const model of models) await model.createIndexes();
  const slug = process.env.SEED_TENANT || "demo";
  if (
    !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug) ||
    ["api", "app", "www"].includes(slug)
  )
    throw Error("Slug inválido o reservado");
  const email = (process.env.SEED_OWNER_EMAIL || "owner@demo.kb").trim().toLowerCase();
  const password =
    process.env.SEED_OWNER_PASSWORD || (env.prod ? "" : "DemoPass2026!");
  if (password.length < 12)
    throw Error("SEED_OWNER_PASSWORD debe tener al menos 12 caracteres");
  const tenant = await Tenant.findOneAndUpdate(
    { slug },
    {
      $setOnInsert: {
        name: process.env.SEED_TENANT_NAME || "Estudio Norte",
        slug,
        primaryColor: "#3b5ac8",
        secondaryColor: "#e9efff",
        landingConfig: {
          title: "Estamos para ayudarte.",
          description:
            "Hablemos de lo que necesitás. Nuestro equipo está disponible para acompañarte.",
          services: [
            {
              title: "Consultas",
              description: "Respondemos tus preguntas y te orientamos.",
            },
            {
              title: "Soporte",
              description:
                "Encontrá una solución con una persona de nuestro equipo.",
            },
          ],
          contact: "Atención personalizada",
        },
        chatConfig: { welcome: "¡Hola! ¿En qué podemos ayudarte?" },
      },
    },
    { upsert: true, new: true },
  );
  const tenantId = tenant!._id;
  if (await User.exists({ email, tenantId: { $ne: tenantId } })) throw Error("El email del owner ya está asociado a otra empresa");
  const passwordHash = await bcrypt.hash(password, 12);
  const owner = await User.findOneAndUpdate(
    { tenantId, email },
    {
      $set: { loginEmail: email },
      $setOnInsert: {
        name: "Owner",
        tenantId,
        email,
        role: "owner",
        passwordHash,
      },
    },
    { upsert: true, new: true },
  );
  if (!process.env.SEED_TENANT) {
    const agents = [];
    for (const [name, mail] of [
      ["Lucía Torres", "lucia@demo.kb"],
      ["Mateo Costa", "mateo@demo.kb"],
    ]) {
      if (await User.exists({ email: mail, tenantId: { $ne: tenantId } })) throw Error("El email del agente ya está asociado a otra empresa");
      agents.push(
        await User.findOneAndUpdate(
          { tenantId, email: mail },
          {
            $set: { loginEmail: mail },
            $setOnInsert: {
              name,
              role: "agent",
              passwordHash: await bcrypt.hash(password, 12),
            },
          },
          { new: true, upsert: true },
        ),
      );
    }
    if (!(await Customer.exists({ tenantId }))) {
      for (const [i, name] of [
        "Sofía Molina",
        "Nicolás Vera",
        "Valentina Ruiz",
        "Camila Prado",
      ].entries()) {
        const customer = await Customer.create({ tenantId, name });
        const content = [
          "Hola, quería consultar por el servicio.",
          "Perfecto, muchas gracias por la ayuda.",
          "¿Pueden ayudarme con una consulta?",
          "Hola, necesito hablar con alguien.",
        ][i];
        const c = await Conversation.create({
          tenantId,
          customerId: customer._id,
          assignedTo: i === 0 ? agents[0]?._id : null,
          status: i === 1 ? "closed" : i === 2 ? "pending" : "open",
          priority: i === 3 ? "high" : "normal",
          lastMessage: content,
          lastMessageAt: new Date(),
          unreadCount: i === 1 ? 0 : 1,
        });
        await Message.create({
          tenantId,
          conversationId: c._id,
          senderId: customer._id,
          senderType: "customer",
          content,
          clientMessageId: randomUUID(),
        });
      }
    }
  }
  console.log("Tenant listo:", slug, "Owner:", owner?.email);
  await mongoose.disconnect();
}
run().catch((e) => {
  console.error(e);
  process.exit(1);
});
