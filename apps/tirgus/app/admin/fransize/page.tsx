import type { Metadata } from "next";
import { FranchiseAdmin } from "@/components/franchise/admin";

export const metadata: Metadata = { title: "Partneru pieteikumi", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
export default function Page() { return <FranchiseAdmin />; }
