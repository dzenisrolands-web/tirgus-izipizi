import { notFound } from "next/navigation";
import Link from "next/link";
import { CabinetEntry } from "../app/entry";
import { FOUNDATION_ADMIN_ROUTES, FOUNDATION_PARTNER_ROUTES, type AdminScreen, type PartnerScreen } from "../lib/cabinet-contract";
import { cabinetFoundationPreviewEnabled, CABINET_FOUNDATION_BLOCKER } from "../lib/cabinet-preview";
import { getAdminFoundationFixture, getPartnerFoundationFixture } from "../lib/cabinet-fixtures";
import { CabinetShell } from "./cabinet-shell";
import { PartnerWorkspace } from "./partner/partner-workspace";
import { AdminWorkspace } from "./admin/admin-workspace";

export function PartnerFoundationPage({ screen }: { screen: PartnerScreen }) {
  if (!cabinetFoundationPreviewEnabled()) return <CabinetEntry />;
  const route = FOUNDATION_PARTNER_ROUTES.find(item => item.screen === screen);
  if (!route) notFound();
  return <CabinetShell role="partner" activeHref={route.href} title={route.title}>
    <PartnerWorkspace screen={screen} data={getPartnerFoundationFixture()} />
  </CabinetShell>;
}

export function AdminFoundationPage({ screen, entityId }: { screen: AdminScreen; entityId?: string }) {
  if (!cabinetFoundationPreviewEnabled()) notFound();
  const data = getAdminFoundationFixture();
  const detail = screen === "locker" || screen === "partner" || screen === "reservation";
  const entities = screen === "locker" ? data.lockers : screen === "partner" ? data.profiles : data.reservations;
  if (detail && !(screen === "locker" && entityId === "new") && !entities.some(row => row.id === entityId)) notFound();
  const detailRoute = screen === "locker" ? "/admin/pakomati" : screen === "partner" ? "/admin/partneri" : "/admin/rezervacijas";
  const route = FOUNDATION_ADMIN_ROUTES.find(item => detail ? item.href === detailRoute : item.screen === screen);
  if (!route) notFound();
  const title = screen === "locker" && entityId === "new" ? "Jauna pakomāta paraugs" : route.title;
  return <CabinetShell role="admin" activeHref={route.href} title={title}>
    <AdminWorkspace screen={screen} data={data} entityId={entityId} />
  </CabinetShell>;
}

export function AuthFoundationPage({ mode }: { mode: "login" | "register" | "password" }) {
  if (!cabinetFoundationPreviewEnabled()) return <CabinetEntry mode={mode === "register" ? "register" : "login"} />;
  const title = mode === "register" ? "Reģistrācijas pamats" : mode === "password" ? "Paroles atjaunošanas pamats" : "Pieslēgšanās pamats";
  return <CabinetShell role="partner" activeHref="" title={title}>
    <section aria-label="Autentifikācija nav pieslēgta">
      <h2>Šajā priekšskatījumā parole nav jāievada</h2>
      <p>{CABINET_FOUNDATION_BLOCKER}</p>
      <p>Supabase sesijas, e-pasta apstiprināšana un CAPTCHA tiks integrēti atsevišķā posmā. Šis paraugs neveido kontu un nesūta vēstules.</p>
      <Link href="/">Atvērt izdomāto datu priekšskatījumu</Link>
    </section>
  </CabinetShell>;
}
