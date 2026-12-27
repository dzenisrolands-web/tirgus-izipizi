import { handleReadiness } from "@/lib/partner-cabinet/server";
export const dynamic = "force-dynamic";
export function GET() { return handleReadiness(); }
