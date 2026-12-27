import { handleCabinet } from "@/lib/partner-cabinet/server";
export const dynamic = "force-dynamic";
export function GET(req: Request) { return handleCabinet(req, "partner"); }
export function POST(req: Request) { return handleCabinet(req, "partner"); }
