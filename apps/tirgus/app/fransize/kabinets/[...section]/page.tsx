import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NativePortal } from "@/components/franchise/portal/native-portal";
import { PARTNER_VIEWS } from "@/lib/partner-cabinet/contract";
import { UUID } from "@/lib/partner-cabinet/validation";
export const metadata: Metadata = { title: "Partnera kabinets", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
export default async function Page({ params }: { params: Promise<{ section: string[] }> }) {
  const { section } = await params;
  const row = PARTNER_VIEWS.find(item => item.href === `/fransize/kabinets/${section[0]}`);
  if (!row || section.length > 2 || section.length === 2 && (row.view !== "reservations" || !UUID.test(section[1]))) notFound();
  return <NativePortal scope="partner" view={row.view} entityId={section[1]} />;
}
