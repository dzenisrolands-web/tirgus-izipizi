import "../public-phase3/react-runtime";
import { test, expect } from "@playwright/test";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fetchPublicDeliveryAverages } from "../../lib/tracking-public";
import {
  fetchActiveListings, fetchBestSellers, fetchNewestListings, fetchWeeklyFeatured,
  fetchListingById, fetchListingBySlug, fetchDbSellerProfile, fetchApprovedSellers,
} from "../../lib/db-listings";
import { DeliveryAverage } from "../../components/delivery-average";
import { ListingCard } from "../../components/listing-card";
import SellerPage from "../../app/seller/[id]/page";
import ListingPage from "../../app/listing/[id]/page";
import { CartProvider } from "../../lib/cart-context";
import { StorageTypesProvider } from "../../lib/storage-types-context";

const sellerId = "10000000-0000-4000-8000-000000000001";
const secondId = "10000000-0000-4000-8000-000000000002";
const seller = {
  id: sellerId, name: "Fixture producer", farm_name: "Fixture farm",
  status: "approved", location: "Rīga", avatar_url: "/images/fixture-logo.jpg",
};
const product = {
  id: "20000000-0000-4000-8000-000000000001", slug: "fixture-product",
  seller_id: sellerId, title: "Fixture product", description: "Fixture description",
  category: "Saldēta pārtika", price: 4, unit: "gab.", quantity: 2,
  image_url: "/images/fixture.jpg", locker_id: "brivibas",
  created_at: "2026-01-01T00:00:00Z", storage_type: "frozen",
};
const row = {
  seller_id: sellerId, average_confirmation_hours: 2.5, average_ready_hours: 26.5,
};
const average = { averageConfirmationHours: 2.5, averageReadyHours: 26.5 };
let originalFetch: typeof fetch;
let originalFlag: string | undefined;
let rpcResponse: () => Response;
let rpcCalls: string[][];
let listingRows: typeof product[];

test.beforeEach(() => {
  originalFetch = globalThis.fetch;
  originalFlag = process.env.ORDER_TRACKING_ENABLED;
  process.env.ORDER_TRACKING_ENABLED = "true";
  rpcResponse = () => Response.json([row]);
  rpcCalls = [];
  listingRows = [product];
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    expect(url.origin).toBe("https://example.invalid");
    expect(new Headers(init?.headers).get("apikey")).toBe("dummy-publishable");
    if (url.pathname === "/rest/v1/rpc/order_tracking_public_averages") {
      expect(init?.method).toBe("POST");
      const body = JSON.parse(String(init?.body));
      expect(Object.keys(body)).toEqual(["p_seller_ids"]);
      rpcCalls.push(body.p_seller_ids);
      return rpcResponse();
    }
    expect(init?.method ?? "GET").toBe("GET");
    const single = new Headers(init?.headers).get("accept")?.includes("vnd.pgrst.object");
    if (url.pathname === "/rest/v1/reviews") return Response.json([], { headers: { "content-range": "*/0" } });
    if (url.pathname === "/rest/v1/listings") return Response.json(single ? product : listingRows);
    if (url.pathname === "/rest/v1/sellers_public") return Response.json(single ? seller : [seller, { ...seller, id: secondId }]);
    if (url.pathname === "/rest/v1/weekly_featured") return Response.json([{ listing_id: product.id, position: 1 }]);
    throw new Error(`Forbidden public request: ${url.pathname}`);
  };
});

test.afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalFlag === undefined) delete process.env.ORDER_TRACKING_ENABLED;
  else process.env.ORDER_TRACKING_ENABLED = originalFlag;
});

function render(node: React.ReactNode) {
  return load(renderToStaticMarkup(
    <CartProvider><StorageTypesProvider>{node}</StorageTypesProvider></CartProvider>,
  ));
}

test("one publishable aggregate RPC batches unique valid sellers and allowlists only durations", async () => {
  rpcResponse = () => Response.json([{ ...row, order_count: 9001, sample_size: 9002, buyer_email: "private@example.invalid" }]);
  const result = await fetchPublicDeliveryAverages([sellerId, secondId, sellerId, "", "s7"]);
  expect(rpcCalls).toEqual([[sellerId, secondId]]);
  expect([...result]).toEqual([[sellerId, average]]);
  expect(JSON.stringify([...result])).not.toMatch(/9001|9002|count|sample|email|private/);
});

test("only the exact server flag enables reads; invalid and empty IDs do not query", async () => {
  for (const flag of [undefined, "", "false", "TRUE", "1"]) {
    if (flag === undefined) delete process.env.ORDER_TRACKING_ENABLED;
    else process.env.ORDER_TRACKING_ENABLED = flag;
    expect((await fetchPublicDeliveryAverages([sellerId])).size).toBe(0);
  }
  process.env.ORDER_TRACKING_ENABLED = "true";
  for (const ids of [[], ["s7", "bad", ""]]) expect((await fetchPublicDeliveryAverages(ids)).size).toBe(0);
  expect(rpcCalls).toEqual([]);
});

test("browser execution cannot query even when a private flag is present", async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: {} });
  try {
    expect((await fetchPublicDeliveryAverages([sellerId])).size).toBe(0);
    expect(rpcCalls).toEqual([]);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "window", descriptor);
    else Reflect.deleteProperty(globalThis, "window");
  }
});

for (const [name, response] of [
  ["empty", () => Response.json([])],
  ["read error", () => Response.json({ message: "Fixture denied" }, { status: 403 })],
  ["network error", () => { throw new DOMException("Offline fixture", "AbortError"); }],
  ["null data", () => Response.json(null)],
  ["not rows", () => Response.json(row)],
  ["missing duration", () => Response.json([{ seller_id: sellerId, average_confirmation_hours: 2 }])],
  ["invalid type", () => Response.json([{ ...row, average_ready_hours: "26.5" }])],
  ["negative", () => Response.json([{ ...row, average_confirmation_hours: -1 }])],
  ["out of sequence", () => Response.json([{ ...row, average_ready_hours: 1 }])],
  ["null duration", () => Response.json([{ ...row, average_ready_hours: null }])],
  ["unexpected seller", () => Response.json([{ ...row, seller_id: secondId }])],
  ["duplicate seller", () => Response.json([row, row])],
  ["partial malformed result", () => Response.json([row, null])],
] as const) {
  test(`${name} hides averages instead of publishing defaults or partial data`, async () => {
    rpcResponse = response;
    expect((await fetchPublicDeliveryAverages([sellerId])).size).toBe(0);
    const listing = await fetchListingById(product.id);
    expect(listing).not.toBeNull();
    expect(listing).not.toHaveProperty("deliveryAverage");
    expect(render(<ListingCard listing={listing!} />)("body").text()).not.toContain("Vēsturiskais vidējais");
  });
}

test("list queries batch once rather than once per product, including repeated seller cards", async () => {
  listingRows = [product, { ...product, id: "other-product" }, { ...product, id: "third-product", seller_id: secondId }];
  const records = await fetchActiveListings();
  expect(records).toHaveLength(3);
  expect(rpcCalls).toEqual([[sellerId, secondId]]);
  expect(records[0].deliveryAverage).toEqual(average);
  expect(records[1].deliveryAverage).toEqual(average);
  expect(records[2]).not.toHaveProperty("deliveryAverage");
});

test("every public listing and seller query preserves measured averages", async () => {
  for (const query of [
    () => fetchActiveListings(), () => fetchBestSellers(6, {}), () => fetchNewestListings(),
    () => fetchWeeklyFeatured(), async () => [await fetchListingById(product.id)],
    async () => [await fetchListingBySlug(product.slug)],
  ]) {
    rpcCalls = [];
    const listings = await query();
    expect(listings[0]).toHaveProperty("deliveryAverage", average);
    expect(rpcCalls).toEqual([[sellerId]]);
  }
  rpcCalls = [];
  const profile = await fetchDbSellerProfile(sellerId);
  expect(profile?.seller.deliveryAverage).toEqual(average);
  expect(profile?.listings[0]).toHaveProperty("deliveryAverage", average);
  expect(rpcCalls).toEqual([[sellerId]]);
  rpcCalls = [];
  const profiles = await fetchApprovedSellers();
  expect(profiles[0].seller.deliveryAverage).toEqual(average);
  expect(profiles[0].listings[0]).toHaveProperty("deliveryAverage", average);
  expect(profiles[1].seller).not.toHaveProperty("deliveryAverage");
  expect(rpcCalls).toEqual([[sellerId, secondId]]);
});

test("cards, detail and profile label historical times since payment without volume or promises", async () => {
  const listing = await fetchListingById(product.id);
  const nodes = [
    <ListingCard key="card" listing={listing!} />,
    await ListingPage({ params: Promise.resolve({ id: product.slug }) }),
    await SellerPage({ params: Promise.resolve({ id: sellerId }) }),
  ];
  for (const node of nodes) {
    const $ = render(node);
    const blocks = $("p").filter((_, p) => $(p).text() === "Vēsturiskais vidējais laiks kopš apmaksas").parent();
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks.toArray()) {
      const text = $(block).text();
      expect(text).toContain("Apstiprināts: 2,5 h");
      expect(text).toContain("Gatavs saņemšanai: 26,5 h");
      expect(text).toContain("Nav piegādes laika garantija.");
      expect($(block).html()).not.toMatch(/count|sample|volume|pasūtījum|novērojum|9001|9002/i);
    }
  }
});

test("component hides absent and invalid times and preserves a truly recorded zero", () => {
  for (const value of [
    undefined, { averageConfirmationHours: NaN, averageReadyHours: 4 },
    { averageConfirmationHours: 1, averageReadyHours: Infinity },
    { averageConfirmationHours: -1, averageReadyHours: 4 },
    { averageConfirmationHours: 4, averageReadyHours: 1 },
  ]) expect(renderToStaticMarkup(<DeliveryAverage average={value} />)).toBe("");
  expect(render(<DeliveryAverage average={{ averageConfirmationHours: 0, averageReadyHours: 0 }} />)("body").text()).toContain("Apstiprināts: 0 h");
});

test("missing recorded data and disabled tracking leave detail and profile timing UI absent", async () => {
  for (const enabled of [true, false]) {
    if (!enabled) delete process.env.ORDER_TRACKING_ENABLED;
    rpcResponse = () => Response.json([]);
    for (const node of [
      await ListingPage({ params: Promise.resolve({ id: product.slug }) }),
      await SellerPage({ params: Promise.resolve({ id: sellerId }) }),
    ]) {
      const text = render(node)("body").text();
      expect(text).not.toContain("Vēsturiskais vidējais");
      expect(text).not.toContain("Gatavs saņemšanai:");
    }
  }
});

test("disabled public props omit timing data entirely and reader has no secret or raw orders dependency", async () => {
  delete process.env.ORDER_TRACKING_ENABLED;
  const profile = await fetchDbSellerProfile(sellerId);
  expect(JSON.stringify(profile)).not.toMatch(/deliveryAverage|averageConfirmationHours|averageReadyHours/);
  expect(rpcCalls).toEqual([]);
  const source = readFileSync(resolve(__dirname, "../../lib/tracking-public.ts"), "utf8");
  expect(source).not.toMatch(/createServerClient|SUPABASE_SECRET|SERVICE_ROLE|\.from\(/);
});
