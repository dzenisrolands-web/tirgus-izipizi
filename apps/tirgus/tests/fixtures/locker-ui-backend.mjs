/** Explicitly opted-in, synthetic read-only data for a loopback verification build. */
export const lockerUiListing = {
  id: "40000000-0000-4000-8000-000000000003", slug: "marupes-parbaudes-produkts",
  title: "Mārupes pārbaudes produkts", description: "Tikai izolētai vietējai pārbaudei.",
  seller_id: "20000000-0000-4000-8000-000000000003", status: "active",
  price: 10, quantity: 20, unit: "gab.", category: "Olas & piena produkti",
  image_url: "/images/product-placeholder.svg", locker_id: "business_garden",
  variants: [], storage_type: "chilled", vat_rate: 21, courier_delivery: true,
  express_delivery: false, dispatch_days: ["mon"], created_at: "2020-01-01T00:00:00Z",
};
const seller = {
  id: lockerUiListing.seller_id, name: "Pārbaudes saimniecība", farm_name: "Pārbaudes saimniecība",
  status: "approved", location: "Mārupe", home_locker_ids: ["business_garden"],
};
export function lockerUiResponse(url, init = {}) {
  if (url.origin !== "https://example.invalid" || !["GET", "HEAD", "OPTIONS"].includes(init.method ?? "GET")) {
    throw new Error("Locker UI backend forbids external services and all writes.");
  }
  let rows = [];
  if (url.pathname === "/rest/v1/listings" && Number(url.searchParams.get("offset") ?? 0) === 0) rows = [lockerUiListing];
  if (url.pathname === "/rest/v1/sellers_public") rows = [seller];
  const singular = new Headers(init.headers).get("accept")?.includes("vnd.pgrst.object");
  return Response.json(singular ? rows[0] ?? null : rows, { headers: {
    "content-range": rows.length ? `0-${rows.length - 1}/${rows.length}` : "*/0",
    "access-control-allow-origin": "*", "access-control-allow-headers": "*",
  } });
}

if (process.env.IZIPIZI_LOCKER_UI_FIXTURE === "1") {
  if (process.env.NEXT_PUBLIC_SUPABASE_URL !== "https://example.invalid") {
    throw new Error("Locker UI preload requires dummy configuration.");
  }
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin === "https://example.invalid") return lockerUiResponse(url, init);
    if (["127.0.0.1", "[::1]", "localhost"].includes(url.hostname)) return original(input, init);
    throw new Error("Locker UI preload refuses non-loopback network.");
  };
}
