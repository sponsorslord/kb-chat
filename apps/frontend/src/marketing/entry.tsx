import React from "react";
import { Brand, Button } from "@kb/ui";
import {
  ArrowUpRight,
  MessageCircle,
  Inbox,
  Users,
  ShieldCheck,
  Clock3,
} from "lucide-react";
import "./style.css";
const rootDomain = import.meta.env.VITE_ROOT_DOMAIN || "localhost";
const dashboard =
  import.meta.env.VITE_DASHBOARD_URL ||
  (rootDomain === "localhost" ? "/app" : "https://app." + rootDomain);
export default function MarketingRoot() {
  return (
    <main className="marketing">
      <header className="marketing-header">
        <Brand />
        <nav>
          <a href="#producto">Producto</a>
          <a href="#seguridad">Seguridad</a>
        </nav>
        <Button asChild variant="outline">
          <a href={dashboard}>
            Ingresar <ArrowUpRight size={16} />
          </a>
        </Button>
      </header>
      <section className="marketing-hero">
        <div className="hero-copy">
          <h1>
            Atendé a las personas.
            <br />
            <span>No a las pestañas.</span>
          </h1>
          <p>
            Tu página, tu chat y toda la atención de tu equipo en un mismo
            espacio.
          </p>
          <Button asChild>
            <a href={dashboard}>
              Abrir mi espacio <ArrowUpRight size={18} />
            </a>
          </Button>
        </div>
        <div className="hero-visual" aria-hidden="true">
          <div className="orbit">
            <div className="orbit-center">
              <MessageCircle size={53} strokeWidth={1.5} />
            </div>
            <div className="orbit-node node-one">
              <Inbox size={24} />
              <span>Bandeja</span>
            </div>
            <div className="orbit-node node-two">
              <Users size={24} />
              <span>Equipo</span>
            </div>
            <div className="orbit-node node-three">
              <ShieldCheck size={24} />
              <span>Datos</span>
            </div>
            <div className="orbit-node node-four">
              <Clock3 size={24} />
              <span>En tiempo real</span>
            </div>
          </div>
        </div>
      </section>
      <section className="marketing-features" id="producto">
        <h2>Todo lo necesario para responder mejor.</h2>
        <div>
          {[
            {
              icon: MessageCircle,
              title: "Chat web",
              text: "Ofrecé un canal de conversación que no requiere registro.",
            },
            {
              icon: Inbox,
              title: "Bandeja compartida",
              text: "Organizá, asigná y resolvé conversaciones junto a tu equipo.",
            },
            {
              icon: Users,
              title: "Tu propia página",
              text: "Personalizá tu presencia pública con el nombre y los colores de tu empresa.",
            },
          ].map((f) => (
            <article key={f.title}>
              <f.icon size={25} />
              <h3>{f.title}</h3>
              <p>{f.text}</p>
            </article>
          ))}
        </div>
      </section>
      <section className="marketing-security" id="seguridad">
        <ShieldCheck size={38} />
        <div>
          <h2>Cada empresa, su propio espacio.</h2>
          <p>
            El acceso a las conversaciones se controla por empresa y por rol.
          </p>
        </div>
      </section>
      <footer className="marketing-footer">
        <Brand />
        <a href={dashboard}>
          Acceder al panel <ArrowUpRight size={14} />
        </a>
      </footer>
    </main>
  );
}
