import type { Metadata } from "next";
import { BuyerTracking } from "@/components/order-tracking";
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Pasūtījuma statuss", robots: { index: false, follow: false, noarchive: true },
  referrer: "no-referrer",
};
export default async function Page({ params }: { params: Promise<{ orderNumber: string }> }) {
  const { orderNumber } = await params;
  return <BuyerTracking orderNumber={orderNumber} />;
}
