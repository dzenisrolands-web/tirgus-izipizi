import type { Metadata } from "next";
import { NativePortal } from "@/components/franchise/portal/native-portal";

export const metadata: Metadata = { title: "Partneru pieteikumi", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
export default function Page() { return <NativePortal scope="admin" view="applications" />; }
