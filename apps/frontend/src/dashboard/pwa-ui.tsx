import React, { useState, useSyncExternalStore } from "react";
import { Download, Share } from "lucide-react";
import { Button } from "@kb/ui";
import { installMode, requestInstall, subscribeInstall } from "./pwa";

export function AdminBrand() {
  return <div className="brand"><img className="admin-brand-icon" src="/pwa/kbchat-192.png" alt="" /><span>KB<span className="brand-accent">chat</span></span></div>;
}

export function InstallAdminApp() {
  const mode = useSyncExternalStore(subscribeInstall, installMode);
  const [help, setHelp] = useState(false);
  if (mode === "installed" || mode === "none") return null;
  return <div className="pwa-install">
    <Button type="button" variant="outline" onClick={() => mode === "apple" ? setHelp(!help) : void requestInstall().catch(() => setHelp(true))}>
      <Download size={17} /> Instalar KBchat
    </Button>
    {help && <p role="status" className="pwa-help">{mode === "apple" ? <><Share size={15} /> En Safari, tocá Compartir y «Agregar a pantalla de inicio». Abrí KBchat desde el icono para activar las notificaciones.</> : "Usá la opción Instalar aplicación del menú de tu navegador."}</p>}
  </div>;
}
