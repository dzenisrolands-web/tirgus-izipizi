import { supabase } from "./supabase";

/** Browser session only; server verifies role before service-role reads. */
export async function fetchAdminInvoiceData<T>(path: string, signal?: AbortSignal): Promise<T> {
  if (!/^\/api\/admin\/invoices(?:\/[a-f0-9-]{36})?$/i.test(path)) throw new Error("Nederīgs rēķinu pieprasījums.");
  const { data, error } = await supabase.auth.getSession();
  if (error || !data.session?.access_token) throw new Error("Nav aktīvas sesijas.");
  const response = await fetch(path, {
    headers: { Authorization: `Bearer ${data.session.access_token}` },
    cache: "no-store", signal,
  });
  const payload = await response.json();
  if (!response.ok || payload.ok !== true) throw new Error("Rēķinu lasīšana nav pieejama vai nav atļauta.");
  return payload as T;
}
