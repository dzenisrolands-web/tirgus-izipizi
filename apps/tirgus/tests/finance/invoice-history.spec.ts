import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { GET as list } from "../../app/api/admin/invoices/route";
import { GET as detail } from "../../app/api/admin/invoices/[id]/route";

const base = "https://example.invalid";
const id = "50000000-0000-4000-8000-000000000001";
const anotherId = "50000000-0000-4000-8000-000000000002";
const canary = "PRIVATE_INVOICE_FIXTURE";
const header = (number = 1) => ({
  id: `50000000-0000-4000-8000-${String(number).padStart(12, "0")}`,
  invoice_number: `FIXTURE-${number}`, seller_id: null, seller_legal_name: "Archived fixture producer",
  period_start: "2026-06-16", period_end: "2026-06-30", total_gross_cents: 10000,
  total_commission_cents: 1000, commission_vat_cents: 210, commission_vat_rate: 21,
  courier_fee_cents: 350, courier_order_count: 1, total_net_cents: 8440,
  status: "draft", generated_at: "2026-07-01T00:00:00Z", paid_at: null,
  seller_reg_number: "fixture", seller_vat_number: null, seller_legal_address: "Fixture address",
  seller_bank_name: "Fixture bank", seller_bank_iban: canary,
  unrelated_private_field: canary,
});
const line = () => ({
  id: "60000000-0000-4000-8000-000000000001", invoice_id: id,
  order_number: "TRG-FIXTURE", order_date: "2026-06-17", product_title: "Fixture product",
  quantity: 1, unit: "gab.", unit_price_cents: 10000, line_gross_cents: 10000,
  commission_rate: 10, commission_cents: 1210, net_cents: 8790, line_order: 0,
});
type Options = {
  rows?: ReturnType<typeof header>[]; app?: Record<string, unknown>; authError?: boolean;
  failure?: "invoices" | "invoice_lines"; noCount?: boolean; wrongLine?: boolean; driftCount?: boolean;
};
async function backend(options: Options, run: (calls: { auth: number; tables: string[] }) => Promise<void>) {
  const original = globalThis.fetch;
  const calls = { auth: 0, tables: [] as string[] };
  let verified = false;
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    expect(url.origin).toBe(base);
    expect(init?.method ?? "GET").toBe("GET");
    if (url.pathname === "/auth/v1/user") {
      calls.auth++;
      if (options.authError) return Response.json({ message: canary }, { status: 401 });
      const app = options.app ?? { is_super_admin: true };
      verified = app.is_super_admin === true;
      return Response.json({ id: "fixture-user", app_metadata: app, user_metadata: { is_super_admin: true, role: "admin" } });
    }
    expect(verified, "No table reads before verified admin role").toBe(true);
    const headers = new Headers(init?.headers);
    expect(headers.get("apikey")).toBe(process.env.SUPABASE_SECRET_KEY);
    expect(headers.get("authorization")).toBe(`Bearer ${process.env.SUPABASE_SECRET_KEY}`);
    const table = url.pathname.split("/").pop()!;
    calls.tables.push(table);
    if (table === options.failure) return Response.json({ message: canary }, { status: 500 });
    const offset = Number(url.searchParams.get("offset") ?? 0);
    if (table === "invoices") {
      expect(url.searchParams.has("status")).toBe(false);
      const rows = options.rows ?? [header()];
      if (url.searchParams.has("id")) {
        const target = url.searchParams.get("id")!.slice(3);
        return Response.json(rows.filter(row => row.id === target));
      }
      expect(url.searchParams.get("select")).not.toContain("seller_bank_iban");
      expect(url.searchParams.get("order")).toContain("generated_at.desc");
      const data = rows.slice(offset, offset + 200);
      const count = rows.length + (options.driftCount && offset > 0 ? 1 : 0);
      return Response.json(data, { headers: options.noCount ? {} : { "Content-Range": `${offset}-${offset + data.length - 1}/${count}` } });
    }
    if (table === "invoice_lines") {
      expect(url.searchParams.get("invoice_id")).toBe(`eq.${id}`);
      return Response.json([{ ...line(), ...(options.wrongLine ? { invoice_id: anotherId } : {}) }],
        { headers: { "Content-Range": "0-0/1" } });
    }
    throw new Error("Unexpected history fixture table");
  };
  try { await run(calls); } finally { globalThis.fetch = original; }
}
const request = (auth?: string) => new Request(`${base}/api/admin/invoices`, {
  headers: auth === undefined ? {} : { authorization: auth },
});
const readDetail = (auth?: string, invoiceId = id) =>
  detail(request(auth), { params: Promise.resolve({ id: invoiceId }) });
function privacy(response: Response) {
  expect(response.headers.get("cache-control")).toBe("private, no-store");
  expect(response.headers.get("vary")).toBe("Authorization");
}
for (const endpoint of ["list", "detail"]) {
  for (const auth of [undefined, "Basic fixture", "Bearer fixture extra"]) {
    test(`${endpoint} refuses unverified credentials ${String(auth)}`, async () => {
      await backend({}, async calls => {
        const response = endpoint === "list" ? await list(request(auth)) : await readDetail(auth);
        expect(response.status).toBe(401);
        privacy(response);
        expect(await response.text()).not.toContain(canary);
        expect(calls).toEqual({ auth: 0, tables: [] });
      });
    });
  }
  for (const app of [{}, { is_super_admin: false }, { is_super_admin: "true" }]) {
    test(`${endpoint} ignores spoofed user roles: ${JSON.stringify(app)}`, async () => {
      await backend({ app }, async calls => {
        const response = endpoint === "list" ? await list(request("Bearer fixture")) : await readDetail("Bearer fixture");
        expect(response.status).toBe(403);
        privacy(response);
        expect(calls.tables).toEqual([]);
      });
    });
  }
}
test("invalid tokens cannot read invoice history", async () => {
  await backend({ authError: true }, async calls => {
    expect((await list(request("Bearer invalid"))).status).toBe(401);
    expect(calls.tables).toEqual([]);
  });
});
test("superadmin sees preserved records for deleted sellers without bank fields in the list", async () => {
  await backend({}, async () => {
    const response = await list(request("Bearer fixture"));
    privacy(response);
    const data = await response.json();
    expect(data.totalCount).toBe(1);
    expect(data.invoices[0]).toMatchObject({ id, seller_id: null, seller_legal_name: "Archived fixture producer", status: "draft" });
    expect(data.invoices[0]).not.toHaveProperty("seller_bank_iban");
    expect(JSON.stringify(data)).not.toContain(canary);
  });
});
test("history pagination returns all records after the first page", async () => {
  await backend({ rows: Array.from({ length: 205 }, (_, index) => header(index + 1)) }, async calls => {
    const data = await (await list(request("Bearer fixture"))).json();
    expect(data.totalCount).toBe(205);
    expect(data.invoices).toHaveLength(205);
    expect(calls.tables).toEqual(["invoices", "invoices"]);
  });
});
test("history includes every stored status rather than only newly generated drafts", async () => {
  const statuses = ["draft", "sent", "paid", "cancelled", "disputed"];
  await backend({ rows: statuses.map((status, index) => ({ ...header(index + 1), status })) }, async () => {
    const data = await (await list(request("Bearer fixture"))).json();
    expect(data.invoices.map((invoice: { status: string }) => invoice.status)).toEqual(statuses);
    expect(data.totalCount).toBe(5);
  });
});
test("a genuine empty history is distinguishable from a failed read", async () => {
  await backend({ rows: [] }, async () => {
    const response = await list(request("Bearer fixture"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, invoices: [], totalCount: 0 });
  });
});
for (const options of [{ failure: "invoices" as const }, { noCount: true }, {
  rows: Array.from({ length: 205 }, (_, index) => header(index + 1)), driftCount: true,
}]) {
  test(`incomplete/failed history never becomes zero records: ${Object.keys(options).join(",")}`, async () => {
    await backend(options, async () => {
      const response = await list(request("Bearer fixture"));
      expect(response.status).toBe(503);
      privacy(response);
      const text = await response.text();
      expect(text).not.toContain(canary);
      expect(text).not.toContain('"invoices"');
    });
  });
}
test("authorized detail retains historical bank snapshot and canonical VAT with its own lines", async () => {
  await backend({}, async () => {
    const response = await readDetail("Bearer fixture");
    expect(response.status).toBe(200);
    privacy(response);
    const data = await response.json();
    expect(data.invoice).toMatchObject({ id, seller_id: null, seller_bank_iban: canary, commission_vat_cents: 210, total_net_cents: 8440 });
    expect(data.invoice).not.toHaveProperty("unrelated_private_field");
    expect(data.lines).toMatchObject([{ invoice_id: id, net_cents: 8790 }]);
  });
});
test("malformed detail IDs are rejected before UUID queries", async () => {
  await backend({}, async calls => {
    expect((await readDetail("Bearer fixture", "legacy-slug")).status).toBe(400);
    expect(calls.tables).toEqual([]);
  });
});
test("missing invoice returns 404 without reading unrelated lines", async () => {
  await backend({ rows: [] }, async calls => {
    expect((await readDetail("Bearer fixture")).status).toBe(404);
    expect(calls.tables).toEqual(["invoices"]);
  });
});
for (const options of [{ failure: "invoice_lines" as const }, { wrongLine: true }]) {
  test(`failed or unrelated detail lines are never disclosed: ${Object.keys(options)}`, async () => {
    await backend(options, async () => {
      const response = await readDetail("Bearer fixture");
      expect(response.status).toBe(503);
      expect(await response.text()).not.toContain(canary);
    });
  });
}
test("admin history pages use server reads and expose a distinct load failure state", () => {
  const app = resolve(__dirname, "../..");
  const page = readFileSync(resolve(app, "app/admin/rekini/page.tsx"), "utf8");
  const detailPage = readFileSync(resolve(app, "app/admin/rekini/[id]/page.tsx"), "utf8");
  expect(page).toContain('fetchAdminInvoiceData<{ invoices: Invoice[]; totalCount: number }>("/api/admin/invoices")');
  expect(page).toContain("if (loadError)");
  expect(detailPage).toContain("`/api/admin/invoices/${encodeURIComponent(params.id)}`");
  expect(detailPage).toContain("if (loadError)");
  expect(page).not.toMatch(/\.from\("invoices"\)\s*\.select/);
  expect(detailPage).not.toMatch(/\.from\("invoice_lines"\)/);
});
