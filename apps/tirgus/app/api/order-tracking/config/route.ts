import { trackingEnabled, trackingSchemaReady } from "@/lib/order-tracking-access";
import { trackingJson } from "@/lib/order-tracking-server";
export async function GET() { return trackingJson({ enabled: trackingSchemaReady(), enrollmentEnabled: trackingEnabled() }); }
