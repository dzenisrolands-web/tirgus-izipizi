"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  FileText, ChevronRight, Loader2, RefreshCw, Search, CalendarDays,
  CheckCircle, AlertTriangle, Clock, Wallet,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { formatPrice } from "@/lib/utils";
import { fetchAdminInvoiceData } from "@/lib/admin-invoices-client";
import type { InvoiceSummary as Invoice } from "@/lib/invoice/history";
import type { MissingInvoice as Missing } from "@/lib/invoice/readiness";

async function getToken(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

async function fetchMissingInvoices(): Promise<Missing[]> {
  const token = await getToken();
  if (!token) throw new Error("Nav aktīvas sesijas.");
  const res = await fetch("/api/admin/invoice-readiness", {
    headers: { Authorization: `Bearer ${token}` }, cache: "no-store",
  });
  const data = await res.json();
  if (!res.ok || !data.ok) throw new Error("Neizdevās pārbaudīt neizrakstītos rēķinus.");
  return data.missing ?? [];
}

async function fetchInvoices(): Promise<Invoice[]> {
  const data = await fetchAdminInvoiceData<{ invoices: Invoice[]; totalCount: number }>("/api/admin/invoices");
  if (!Array.isArray(data.invoices) || data.totalCount !== data.invoices.length) throw new Error("Nepilnīga rēķinu vēsture.");
  return data.invoices;
}

const statusMap: Record<string, { label: string; cls: string }> = {
  draft:     { label: "Sagatavots", cls: "bg-gray-100 text-gray-600" },
  sent:      { label: "Nosūtīts",   cls: "bg-blue-100 text-blue-700" },
  paid:      { label: "Apmaksāts",  cls: "bg-green-100 text-green-700" },
  disputed:  { label: "Strīdīgs",   cls: "bg-amber-100 text-amber-700" },
  cancelled: { label: "Atcelts",    cls: "bg-red-100 text-red-600" },
};

/** Invoice is owed to the seller but not yet paid out. */
const UNPAID = new Set(["draft", "sent", "disputed"]);
/** Days after generation when an unpaid invoice is flagged as overdue. */
const OVERDUE_DAYS = 14;

type Filter = "all" | "unpaid" | "paid" | "disputed" | "cancelled";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "all",       label: "Visi" },
  { key: "unpaid",    label: "Neapmaksāti" },
  { key: "paid",      label: "Apmaksāti" },
  { key: "disputed",  label: "Strīdīgi" },
  { key: "cancelled", label: "Atcelti" },
];

const commissionTotal = (i: Invoice) => i.total_commission_cents + (i.commission_vat_cents ?? 0);
const daysSince = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
const isOverdue = (i: Invoice) => UNPAID.has(i.status) && daysSince(i.generated_at) > OVERDUE_DAYS;

export default function AdminRekiniPage() {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [missing, setMissing] = useState<Missing[]>([]);
  const [missingError, setMissingError] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const requestVersion = useRef({ value: 0 });
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("unpaid");
  const [generating, setGenerating] = useState(false);
  const [generateMsg, setGenerateMsg] = useState("");
  const [generateOk, setGenerateOk] = useState<boolean | null>(null);
  const [periodOverride, setPeriodOverride] = useState(""); // YYYY-MM-DD
  const [payingId, setPayingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const version = ++requestVersion.current.value;
    try {
      const data = await fetchInvoices();
      if (version !== requestVersion.current.value) return;
      setInvoices(data);
      setLoadError("");
      setLoading(false);
      try {
        const result = await fetchMissingInvoices();
        if (version !== requestVersion.current.value) return;
        setMissing(result);
        setMissingError("");
      } catch {
        if (version !== requestVersion.current.value) return;
        setMissing([]);
        setMissingError("Neizdevās pārbaudīt neizrakstītos rēķinus. Atjauno lapu, lai mēģinātu vēlreiz.");
      }
    } catch {
      if (version !== requestVersion.current.value) return;
      setInvoices([]);
      setMissing([]);
      setLoadError("Neizdevās ielādēt rēķinu vēsturi. Tukšs saraksts šeit nenozīmē, ka rēķinu nav.");
    } finally {
      if (version === requestVersion.current.value) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const requests = requestVersion.current;
    queueMicrotask(() => { if (active) void load(); });
    const { data: { subscription } } = supabase.auth.onAuthStateChange(event => {
      if (!active || !["SIGNED_OUT", "SIGNED_IN", "TOKEN_REFRESHED", "USER_UPDATED"].includes(event)) return;
      requests.value++;
      setInvoices([]);
      setMissing([]);
      if (event === "SIGNED_OUT") {
        setLoadError("Sesija ir beigusies. Piesakies vēlreiz.");
        setLoading(false);
      } else {
        setLoading(true);
        queueMicrotask(() => { if (active) void load(); });
      }
    });
    return () => {
      active = false;
      requests.value++;
      subscription.unsubscribe();
    };
  }, [load]);

  async function runGenerate(period?: string) {
    setGenerating(true);
    setGenerateMsg("");
    setGenerateOk(null);
    try {
      const token = await getToken();
      if (!token) {
        setGenerateMsg("Nav aktīvas sesijas. Lūdzu, piesakies vēlreiz.");
        setGenerateOk(false);
        return;
      }
      const p = period ?? periodOverride;
      const url = p
        ? `/api/admin/generate-invoices?period=${encodeURIComponent(p)}`
        : "/api/admin/generate-invoices";
      const res = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      if (data.ok) {
        const gen = data.generated?.length ?? 0;
        const skipped = data.skipped?.length ?? 0;
        setGenerateOk(true);
        setGenerateMsg(`Periods: ${data.period} · Ģenerēti ${gen} rēķin${gen === 1 ? "s" : "i"} · Izlaisti ${skipped}`);
        await load();
      } else {
        setGenerateOk(false);
        setGenerateMsg(`Kļūda: ${data.error}`);
      }
    } catch (e) {
      setGenerateOk(false);
      setGenerateMsg(`Kļūda: ${e instanceof Error ? e.message : "unknown"}`);
    } finally {
      setGenerating(false);
    }
  }

  async function markPaid(inv: Invoice) {
    setPayingId(inv.id);
    const paidAt = new Date().toISOString();
    try {
      const { data, error } = await supabase.from("invoices")
        .update({ status: "paid", paid_at: paidAt }).eq("id", inv.id).eq("status", inv.status)
        .select("id").single();
      if (error || !data) throw new Error("Rēķina statuss ir mainījies vai atjaunināšana nav atļauta.");
      setInvoices((list) => list.map((i) => (i.id === inv.id ? { ...i, status: "paid", paid_at: paidAt } : i)));
    } catch {
      setGenerateOk(false);
      setGenerateMsg("Neizdevās atzīmēt rēķinu kā apmaksātu. Atjauno lapu un pārbaudi tā statusu.");
    } finally {
      setPayingId(null);
    }
  }

  const totals = useMemo(() => {
    const unpaid = invoices.filter((i) => UNPAID.has(i.status));
    const paid = invoices.filter((i) => i.status === "paid");
    const overdue = unpaid.filter(isOverdue);
    const sum = (l: Invoice[], f: (i: Invoice) => number) => l.reduce((s, i) => s + f(i), 0);
    return {
      unpaidCount: unpaid.length,
      unpaidNet: sum(unpaid, (i) => i.total_net_cents),
      overdueCount: overdue.length,
      overdueNet: sum(overdue, (i) => i.total_net_cents),
      paidCount: paid.length,
      paidNet: sum(paid, (i) => i.total_net_cents),
      commission: sum(invoices.filter((i) => i.status !== "cancelled"), commissionTotal),
    };
  }, [invoices]);

  const visible = invoices.filter((i) => {
    if (filter === "unpaid" && !UNPAID.has(i.status)) return false;
    if (filter !== "all" && filter !== "unpaid" && i.status !== filter) return false;
    const q = search.toLowerCase();
    return !q || i.invoice_number.toLowerCase().includes(q) || i.seller_legal_name?.toLowerCase().includes(q);
  });

  if (loading) return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <Loader2 size={24} className="animate-spin text-gray-400" />
    </div>
  );
  if (loadError) return (
    <div className="mx-auto max-w-xl px-4 py-10">
      <h1 className="text-2xl font-extrabold text-gray-900">Rēķini</h1>
      <p role="alert" className="mt-4 text-sm text-red-700">{loadError}</p>
      <button onClick={() => { setLoading(true); void load(); }} className="btn-outline mt-4">Atjaunot vēsturi</button>
    </div>
  );

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-10">
      <div className="mb-6 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-gray-900">Rēķini</h1>
          <p className="mt-0.5 text-sm text-gray-500">{invoices.length} kopā · ģenerējas automātiski 1. un 16. datumā</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/admin/rekini/parskatisana" className="btn-outline text-sm">Pārskatīt neizrakstītos</Link>
          <div className="relative">
            <CalendarDays size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
            <input
              type="text"
              value={periodOverride}
              onChange={(e) => setPeriodOverride(e.target.value)}
              placeholder="YYYY-MM-DD (pēc noklusēj.)"
              className="rounded-xl border border-gray-200 bg-white pl-8 pr-3 py-2 text-xs text-gray-600 w-48 focus:outline-none focus:ring-2 focus:ring-brand-300"
            />
          </div>
          <button onClick={() => runGenerate()} disabled={generating}
            className="flex items-center gap-2 rounded-xl border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50">
            {generating ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
            Ģenerēt manuāli
          </button>
        </div>
      </div>

      {/* Summary */}
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <SummaryCard icon={<Wallet size={16} />} tone="amber" title="Jāizmaksā partneriem"
          value={formatPrice(totals.unpaidNet / 100)} sub={`${totals.unpaidCount} neapmaksāti rēķini`} />
        <SummaryCard icon={<Clock size={16} />} tone={totals.overdueCount ? "red" : "gray"} title={`Kavēti (>${OVERDUE_DAYS} d.)`}
          value={formatPrice(totals.overdueNet / 100)} sub={`${totals.overdueCount} rēķini`} />
        <SummaryCard icon={<CheckCircle size={16} />} tone="green" title="Izmaksāts"
          value={formatPrice(totals.paidNet / 100)} sub={`${totals.paidCount} rēķini`} />
        <SummaryCard icon={<FileText size={16} />} tone="brand" title="Komisija (ar PVN)"
          value={formatPrice(totals.commission / 100)} sub="visos rēķinos" />
      </div>

      {generateMsg && (
        <div className={`mb-4 rounded-xl border px-4 py-3 text-sm ${
          generateOk === false ? "bg-red-50 border-red-200 text-red-800" : "bg-blue-50 border-blue-200 text-blue-800"
        }`}>
          {generateMsg}
        </div>
      )}

      {missingError && (
        <p role="alert" className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {missingError}
        </p>
      )}

      {/* Missing invoices */}
      {missing.length > 0 && (
        <div className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <div className="mb-3 flex items-center gap-2">
            <AlertTriangle size={16} className="text-amber-600" />
            <p className="font-bold text-amber-900">Neizrakstītie rēķini ({missing.length})</p>
          </div>
          <p className="mb-3 text-xs text-amber-800">
            Apmaksāti pārdevumi noslēgtos periodos, kuriem vēl nav rēķina. Atver pārskatīšanu, saglabā pamatotus labojumus un apstiprini tikai izvēlēto grupu vai noraidi to ar iemeslu.
          </p>
          <div className="space-y-2">
            {missing.map((m) => (
              <div key={`${m.sellerId}|${m.periodStart}`} className="flex flex-wrap items-center gap-3 rounded-xl bg-white px-4 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-gray-900">{m.sellerName}</p>
                  <p className="text-xs text-gray-500">
                    {m.periodLabel} · {m.orderCount} pas. · bruto {m.grossCents === null ? "jāpārbauda" : formatPrice(m.grossCents / 100)} · komisija {m.commissionCents === null ? "jāpārbauda" : formatPrice(m.commissionCents / 100)} · neto {m.netCents === null ? "jāpārbauda" : formatPrice(m.netCents / 100)}
                  </p>
                  {m.blocker && <p className="mt-0.5 text-xs font-semibold text-red-600">⚠ {m.blocker}</p>}
                </div>
                <Link href={`/admin/razotaji`} className="text-xs font-semibold text-gray-500 hover:text-gray-800">Ražotāji →</Link>
                <Link href={`/admin/rekini/parskatisana?period=${encodeURIComponent(m.periodStart)}`}
                  className="rounded-lg bg-gray-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-gray-700">
                  Pārskatīt
                </Link>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filters */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {FILTERS.map((f) => (
          <button key={f.key} onClick={() => setFilter(f.key)}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
              filter === f.key ? "bg-gray-900 text-white" : "bg-white border border-gray-200 text-gray-600 hover:bg-gray-50"
            }`}>
            {f.label}
          </button>
        ))}
        <div className="relative ml-auto w-full sm:w-auto">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="Meklēt pa numuru vai tirgotāju..."
            className="input pl-9 w-full sm:w-72" />
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="rounded-2xl border-2 border-dashed border-gray-200 bg-white p-12 text-center">
          <FileText size={36} className="mx-auto text-gray-300" />
          <p className="mt-3 font-semibold text-gray-900">Nav rēķinu</p>
        </div>
      ) : (
        <div className="space-y-2">
          {visible.map((inv) => {
            const st = statusMap[inv.status] ?? statusMap.draft;
            const overdue = isOverdue(inv);
            return (
              <div key={inv.id}
                className={`flex items-center gap-3 rounded-2xl border bg-white px-4 py-4 shadow-sm transition sm:gap-4 sm:px-5 ${
                  overdue ? "border-red-200" : "border-gray-100 hover:border-gray-300"
                }`}>
                <Link href={`/admin/rekini/${inv.id}`} className="flex min-w-0 flex-1 items-center gap-3 sm:gap-4">
                  <div className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-50 sm:flex">
                    <FileText size={16} className="text-brand-600" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-mono font-bold text-gray-900">{inv.invoice_number}</p>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${st.cls}`}>{st.label}</span>
                      {overdue && (
                        <span className="rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                          Kavēts {daysSince(inv.generated_at)} d.
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-xs text-gray-500">
                      {inv.seller_legal_name ?? "—"} · {inv.period_start} → {inv.period_end}
                      {inv.paid_at && ` · izmaksāts ${new Date(inv.paid_at).toLocaleDateString("lv-LV")}`}
                    </p>
                  </div>
                  <div className="shrink-0 text-right text-xs">
                    <p className="text-gray-400">Bruto: {formatPrice(inv.total_gross_cents / 100)}</p>
                    <p className="text-amber-600">Komisija: −{formatPrice(commissionTotal(inv) / 100)}</p>
                    <p className="font-bold text-gray-900">Izmaksāt: {formatPrice(inv.total_net_cents / 100)}</p>
                  </div>
                </Link>
                {UNPAID.has(inv.status) ? (
                  <button onClick={() => markPaid(inv)} disabled={payingId === inv.id}
                    title="Atzīmēt kā apmaksātu"
                    className="flex shrink-0 items-center gap-1 rounded-lg bg-green-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-green-700 disabled:opacity-50">
                    {payingId === inv.id ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle size={12} />}
                    <span className="hidden sm:inline">Apmaksāts</span>
                  </button>
                ) : (
                  <ChevronRight size={16} className="shrink-0 text-gray-300" />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function SummaryCard({ icon, title, value, sub, tone }: {
  icon: React.ReactNode; title: string; value: string; sub: string;
  tone: "amber" | "red" | "green" | "brand" | "gray";
}) {
  const tones: Record<string, string> = {
    amber: "bg-amber-50 text-amber-700",
    red:   "bg-red-50 text-red-700",
    green: "bg-green-50 text-green-700",
    brand: "bg-brand-50 text-brand-700",
    gray:  "bg-gray-50 text-gray-500",
  };
  return (
    <div className="rounded-2xl border border-gray-100 bg-white p-4 shadow-sm">
      <div className={`mb-2 inline-flex h-7 w-7 items-center justify-center rounded-lg ${tones[tone]}`}>{icon}</div>
      <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-400">{title}</p>
      <p className="mt-0.5 text-lg font-extrabold text-gray-900">{value}</p>
      <p className="text-[11px] text-gray-500">{sub}</p>
    </div>
  );
}
