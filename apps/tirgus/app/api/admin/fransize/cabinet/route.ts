import { handleCabinet } from "@/lib/partner-cabinet/server";
export const dynamic = "force-dynamic";
export function GET(req: Request) { return handleCabinet(req, "admin"); }
export function POST(req: Request) { return handleCabinet(req, "admin"); }
