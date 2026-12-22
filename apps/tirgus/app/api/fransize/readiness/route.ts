import { FRANCHISE_SCHEMA_VERSION } from "@/lib/franchise-contract";
import { franchiseService, assertFranchiseReady, franchiseJson } from "@/lib/franchise-server";

export async function GET() {
  try {
    await assertFranchiseReady(franchiseService());
    return franchiseJson({ ready: true, version: FRANCHISE_SCHEMA_VERSION });
  } catch {
    return franchiseJson({ ready: false, version: FRANCHISE_SCHEMA_VERSION }, 503);
  }
}
