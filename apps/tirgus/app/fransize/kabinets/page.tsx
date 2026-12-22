import type { Metadata } from "next";
import { FranchiseCabinet } from "@/components/franchise/cabinet";

export const metadata: Metadata = { title: "Partnera pieteikums", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";
export default function Page() { return <FranchiseCabinet />; }
