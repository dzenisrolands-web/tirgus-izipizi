"use client";

import type { ExecuteCommand, PartnerView, Snapshot } from "@/lib/partner-cabinet/contract";
import { CatalogView } from "./catalog";
import { OverviewView, PayoutsView } from "./ledger";
import { ProfileView } from "./profile";
import { ReservationsView } from "./reservations";
import { Empty } from "./ui";
import s from "./partner.module.css";

export { ScenarioPanel } from "./scenarios";

export type PartnerViewsProps = {
  view: PartnerView;
  snapshot: Snapshot;
  execute: ExecuteCommand;
  onExport: (report: string) => Promise<void>;
  photoUrl: (path: string | null) => string | null;
  entityId?: string;
};

export function PartnerViews({ view, snapshot, execute, onExport, photoUrl, entityId }: PartnerViewsProps) {
  if (snapshot.scope !== "partner" || snapshot.mode !== "database") return <div className={s.root}><Empty>Partnera dati nav pieejami šajā kontekstā.</Empty></div>;
  return <div className={s.root}>
    {snapshot.limits.truncated && <p className={s.notice} role="status">Sasniegts datu atlases limits ({snapshot.limits.maxRows}). Saraksti un kopsummas var būt nepilnīgi. Lai iegūtu pilnu pārskatu, sazinieties ar administratoru.</p>}
    {!snapshot.settings?.enabled && <p className={s.notice} role="status">Finanšu pakalpojums nav aktivizēts; rezervāciju izveide nav pieejama. Profila izmaiņu iespējas nosaka kontam piešķirtās tiesības.</p>}
    {view === "overview" && <OverviewView snapshot={snapshot} />}
    {view === "profile" && <ProfileView snapshot={snapshot} execute={execute} />}
    {view === "catalog" && <CatalogView snapshot={snapshot} execute={execute} photoUrl={photoUrl} />}
    {view === "reservations" && <ReservationsView snapshot={snapshot} execute={execute} entityId={entityId} />}
    {view === "payouts" && <PayoutsView snapshot={snapshot} onExport={onExport} />}
    {view === "application" && <Empty>Pieteikuma formu nodrošina esošais vietējais pieteikšanās skats.</Empty>}
  </div>;
}
