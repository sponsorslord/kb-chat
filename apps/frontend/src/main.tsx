import React, { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { Empty, Loading } from "@kb/ui";
import { resolveSurface } from "./routes";
import { installMobileViewport } from "./mobile-viewport";
import { initializeAdminPwa } from "./dashboard/pwa";
import "@kb/ui/style.css";
const Marketing = lazy(() => import("./marketing/entry"));
const Dashboard = lazy(() => import("./dashboard/entry"));
const Customer = lazy(() => import("./customer/entry"));
const route = resolveSurface(
  window.location.hostname,
  window.location.pathname,
  import.meta.env.VITE_ROOT_DOMAIN || "localhost",
  import.meta.env.VITE_DEFAULT_TENANT || "demo",
);
installMobileViewport();
if (route.kind === "dashboard") initializeAdminPwa();
function App() {
  if (route.kind === "dashboard")
    return <Dashboard basename={route.basename} />;
  if (route.kind === "customer") return <Customer />;
  if (route.kind === "marketing") return <Marketing />;
  return (
    <Empty
      title="Página no encontrada"
      description="Revisá el enlace de la empresa o del panel."
    />
  );
}
createRoot(document.getElementById("root")!).render(
  <Suspense fallback={<Loading />}>
    <App />
  </Suspense>,
);
