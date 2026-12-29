import React, { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight, Camera, Link2, MessageCircle, Send, X } from "lucide-react";
import { Brand } from "@kb/ui";
import { telegramLink } from "@kb/validations";
import type { Tenant } from "@kb/shared-types";
import "./profile.css";

type Photo = { url?: string; caption?: string; position?: string };
const demoPhotos: Photo[] = [
  { position: "100% 0%", caption: "Una pausa para un café" },
  { position: "0% 100%", caption: "Pequeños rituales" },
  { position: "100% 100%", caption: "Buenos Aires" },
];
export function profileName(tenant: Tenant) {
  return tenant.landingConfig.profile?.displayName || (tenant.slug === "demo" ? "Sofía Martín" : tenant.name);
}
function PhotoImage({ photo, alt = "" }: { photo: Photo; alt?: string }) {
  const [failed, setFailed] = useState(false);
  if (photo.position) return <span className="profile-photo-image demo-photo" role="img" aria-label={alt || "Foto de ejemplo"} style={{ backgroundPosition: photo.position }} />;
  if (failed || !photo.url) return <span className="profile-photo-image photo-unavailable" aria-label="Foto no disponible" role="img"><Camera size={26} strokeWidth={1.4} /></span>;
  return <img className="profile-photo-image" src={photo.url} alt={alt} loading="lazy" decoding="async" onError={() => setFailed(true)} />;
}
function ProfileAvatar({ name, source, demo }: { name: string; source?: string; demo: boolean }) {
  const [failed, setFailed] = useState(false);
  return <div className="profile-avatar">
    {source && !failed ? <img src={source} alt={`Foto de ${name}`} onError={() => setFailed(true)} /> : demo ? <PhotoImage photo={{ position: "0% 0%" }} alt={`Foto de ${name}, perfil de ejemplo`} /> : <span>{name.trim().split(/\s+/).slice(0, 2).map((word) => word[0]?.toUpperCase()).join("")}</span>}
  </div>;
}

export default function ProfilePage({ tenant, chatPath }: { tenant: Tenant; chatPath: string }) {
  const config = tenant.landingConfig;
  const profile = config.profile || {};
  const demo = tenant.slug === "demo" && !profile.displayName;
  const name = profileName(tenant);
  const handle = profile.handle?.trim().replace(/^@+/, "") || (demo ? "sofia.martin" : "");
  const photos = profile.photos ?? (demo ? demoPhotos : []);
  const telegram = [profile.telegram, ...(config.socials || []).map((social) => social.url)]
    .map((value) => telegramLink.safeParse(value || ""))
    .find((value) => value.success && value.data);
  const telegramUrl = telegram?.success ? telegram.data : "";
  const socials = (config.socials || []).filter((social) => {
    const isTelegram = telegramLink.safeParse(social.url);
    return social.label.trim().toLowerCase() !== "telegram" && !isTelegram.success;
  });
  const [coverFailed, setCoverFailed] = useState(false);
  const [activePhoto, setActivePhoto] = useState<Photo | null>(null);
  const lightbox = useRef<HTMLDialogElement>(null);
  const openPhoto = (photo: Photo) => {
    setActivePhoto(photo);
    lightbox.current?.showModal();
  };
  return (
    <main className="profile-page">
      <header className="profile-topbar">
        <div className="profile-topbar-inner">
          <div className="profile-brand"><Brand /></div>
          <span className="profile-site-name">{tenant.name}</span>
        </div>
      </header>
      <div className="profile-shell">
        <section className="profile-card profile-intro" aria-label="Perfil">
          <div className={`profile-cover ${demo && profile.coverUrl === undefined ? "demo-cover" : ""}`}>
            {profile.coverUrl && !coverFailed && <img src={profile.coverUrl} alt="" onError={() => setCoverFailed(true)} />}
          </div>
          <div className="profile-heading">
            <ProfileAvatar key={profile.avatarUrl ?? tenant.logo ?? name} name={name} source={profile.avatarUrl ?? tenant.logo} demo={demo && profile.avatarUrl === undefined} />
            <div className="profile-identity">
              <h1>{name}</h1>
              {handle && <p className="profile-handle">@{handle}</p>}
              {config.title && <p className="profile-headline">{config.title}</p>}
            </div>
            <div className="profile-actions">
              <Link to={chatPath} className="profile-action profile-action-primary"><MessageCircle size={21} strokeWidth={2} /><span>Chat web</span><ArrowUpRight className="profile-action-arrow" size={16} /></Link>
              {telegramUrl ? (
                <a className="profile-action profile-action-telegram" href={telegramUrl} target="_blank" rel="noopener noreferrer"><Send size={20} strokeWidth={2} /><span>Telegram</span><ArrowUpRight className="profile-action-arrow" size={16} /></a>
              ) : (
                <button type="button" className="profile-action profile-action-telegram" disabled title="El perfil aún no tiene un usuario de Telegram configurado"><Send size={20} strokeWidth={2} /><span>Telegram<small>Sin configurar</small></span></button>
              )}
            </div>
          </div>
          {demo && <p className="profile-demo-note">Perfil de demostración · fotos de ejemplo</p>}
        </section>
        <div className={`profile-content ${photos.length ? "" : "profile-content-no-photos"}`}>
          <section className="profile-card profile-about">
            <h2>Sobre mí</h2>
            {config.description && <p className="profile-description">{config.description}</p>}
            {config.contact && <div className="profile-contact"><MessageCircle size={17} strokeWidth={1.8} /><span>{config.contact}</span></div>}
            {socials.length > 0 && <div className="profile-links">{socials.map((social, i) => (
              <a key={`${social.url}-${i}`} href={social.url} target="_blank" rel="noopener noreferrer"><Link2 size={17} /><span>{social.label || social.url}</span><ArrowUpRight size={14} /></a>
            ))}</div>}
            {(config.services || []).filter((s) => s.title || s.description).length > 0 && <div className="profile-services">
              <h3>¿En qué puedo ayudarte?</h3>
              {config.services.filter((s) => s.title || s.description).map((service, i) => <div key={i}><h4>{service.title}</h4><p>{service.description}</p></div>)}
            </div>}
          </section>
          {photos.length > 0 && <section className="profile-card profile-gallery">
            <div className="profile-gallery-heading"><h2>Fotos</h2><span>{photos.length} {photos.length === 1 ? "foto" : "fotos"}</span></div>
            <div className="profile-grid">
              {photos.map((photo, i) => <button className="profile-post" type="button" key={`${photo.url || (photo as Photo).position}-${i}`} onClick={() => openPhoto(photo)} aria-label={`Ver foto ${i + 1}${photo.caption ? `: ${photo.caption}` : ""}`}>
                <span className="profile-post-image"><PhotoImage photo={photo} alt={photo.caption || ""} /></span>
                {photo.caption && <span className="profile-post-caption">{photo.caption}</span>}
              </button>)}
            </div>
          </section>}
        </div>
        <footer className="profile-footer">Contacto a través de <Brand /></footer>
      </div>
      <dialog className="profile-lightbox" ref={lightbox} onClick={(event) => { if (event.target === event.currentTarget) lightbox.current?.close(); }} onClose={() => setActivePhoto(null)} aria-label="Vista de foto">
        <button className="profile-lightbox-close" type="button" aria-label="Cerrar foto" onClick={() => lightbox.current?.close()}><X size={23} /></button>
        {activePhoto && <div className="profile-lightbox-content"><div className="profile-lightbox-image"><PhotoImage key={activePhoto.url || activePhoto.position} photo={activePhoto} alt={activePhoto.caption || "Foto del perfil"} /></div>{activePhoto.caption && <p>{activePhoto.caption}</p>}</div>}
      </dialog>
    </main>
  );
}
