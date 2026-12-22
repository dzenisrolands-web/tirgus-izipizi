import type { Metadata } from "next";
import { FranchiseSignup } from "@/components/franchise/signup";

export const metadata: Metadata = { title: "Partneru reģistrācija", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
export default function Page() { return <FranchiseSignup />; }
