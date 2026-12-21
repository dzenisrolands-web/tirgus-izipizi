import { test, expect } from "@playwright/test";
import { supabase } from "../../lib/supabase";
import { fetchAdminInvoiceData } from "../../lib/admin-invoices-client";

test("invoice client reads attach only the user's session to the fixed same-origin API", async () => {
  const originalSession = supabase.auth.getSession;
  const originalFetch = globalThis.fetch;
  supabase.auth.getSession = async () => ({ data: { session: { access_token: "nonfunctional-client-token" } }, error: null }) as Awaited<ReturnType<typeof originalSession>>;
  globalThis.fetch = async (input, init) => {
    expect(String(input)).toBe("/api/admin/invoices");
    expect(init?.cache).toBe("no-store");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer nonfunctional-client-token");
    expect(init?.method ?? "GET").toBe("GET");
    return Response.json({ ok: true, invoices: [], totalCount: 0 });
  };
  try {
    expect(await fetchAdminInvoiceData("/api/admin/invoices")).toEqual({ ok: true, invoices: [], totalCount: 0 });
  } finally {
    supabase.auth.getSession = originalSession;
    globalThis.fetch = originalFetch;
  }
});
test("invoice reader never sends a session token to an arbitrary origin", async () => {
  const originalSession = supabase.auth.getSession;
  const originalFetch = globalThis.fetch;
  let touched = false;
  supabase.auth.getSession = async () => { touched = true; throw new Error("Must not read session"); };
  globalThis.fetch = async () => { touched = true; throw new Error("Must not send request"); };
  try {
    await expect(fetchAdminInvoiceData("https://other.example.invalid/api/admin/invoices")).rejects.toThrow("Nederīgs");
    expect(touched).toBe(false);
  } finally {
    supabase.auth.getSession = originalSession;
    globalThis.fetch = originalFetch;
  }
});
test("a failed protected invoice read is not converted into an empty list", async () => {
  const originalSession = supabase.auth.getSession;
  const originalFetch = globalThis.fetch;
  supabase.auth.getSession = async () => ({ data: { session: { access_token: "nonfunctional-client-token" } }, error: null }) as Awaited<ReturnType<typeof originalSession>>;
  globalThis.fetch = async () => Response.json({ error: "private fixture detail" }, { status: 403 });
  try {
    await expect(fetchAdminInvoiceData("/api/admin/invoices")).rejects.toThrow("nav atļauta");
  } finally {
    supabase.auth.getSession = originalSession;
    globalThis.fetch = originalFetch;
  }
});
