import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NativePortal } from "@/components/franchise/portal/native-portal";
import { ADMIN_VIEWS } from "@/lib/partner-cabinet/contract";
import { UUID } from "@/lib/partner-cabinet/validation";
export const metadata: Metadata = { title: "Franšīzes uzskaite", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
export default async function Page({ params }: { params: Promise<{ section: string[] }> }) {
  const { section } = await params;
  const row = ADMIN_VIEWS.find(item => item.href === `/admin/fransize/${section[0]}`);
  if (!row || section.length > 2 || section.length === 2 && (!["partners", "lockers", "reservations", "registry", "monthly", "payouts"].includes(row.view) || !UUID.test(section[1]))) notFound();
  return <NativePortal scope="admin" view={row.view} entityId={section[1]} />;
}
