import { handleExport } from "@/lib/partner-cabinet/server";
export const dynamic = "force-dynamic";
export function GET(req: Request) { return handleExport(req, "partner"); }
