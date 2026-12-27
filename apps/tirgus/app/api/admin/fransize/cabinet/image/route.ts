import { handleImage } from "@/lib/partner-cabinet/image";
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export function POST(req: Request) { return handleImage(req); }
