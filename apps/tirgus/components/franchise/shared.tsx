"use client";

import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { franchiseSource, withFranchiseSource } from "@/lib/franchise-attribution";
import { supabase } from "@/lib/supabase";
import { FRANCHISE_LOGIN, FRANCHISE_SCHEMA_VERSION, type FranchiseReadinessResponse } from "@/lib/franchise-contract";
import { PARTNER_CABINET_VERSION } from "@/lib/partner-cabinet/contract";

export const fieldClass = "input mt-1.5 w-full";
export const secondaryClass = "inline-flex items-center justify-center rounded-xl border border-gray-200 bg-white px-4 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50";

export function useFranchiseSource() {
  return franchiseSource(useSearchParams()?.get("no"));
}

export function Contact() {
  return <div className="text-sm leading-7 text-gray-600"><p className="font-semibold text-gray-900">Rolands Dzenis</p><a className="block break-all hover:underline" href="mailto:rolands.dzenis@izipizi.lv">rolands.dzenis@izipizi.lv</a><a href="tel:+37120031552" className="hover:underline">+371 20031552</a></div>;
}

export function Notice({ children, error = false }: { children: React.ReactNode; error?: boolean }) {
  return <div role={error ? "alert" : "status"} className={`rounded-2xl border p-4 text-sm leading-relaxed ${error ? "border-red-100 bg-red-50 text-red-800" : "border-brand-100 bg-brand-50 text-gray-700"}`}>{children}</div>;
}

export function useFranchiseSession() {
  const [session, setSession] = useState<Session | null>();
  const [authError, setAuthError] = useState(false);
  useEffect(() => {
    let active = true;
    let changed = false;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, next) => {
      changed = true;
      if (active) { setSession(next); setAuthError(false); }
    });
    supabase.auth.getSession().then(({ data, error }) => {
      if (active && !changed) { setSession(error ? null : data.session); setAuthError(Boolean(error)); }
    }).catch(() => { if (active && !changed) { setSession(null); setAuthError(true); } });
    return () => { active = false; subscription.unsubscribe(); };
  }, []);
  return { session, authError };
}

export function useFranchiseReadiness() {
  const [ready, setReady] = useState<boolean | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/fransize/readiness", { cache: "no-store", signal: controller.signal })
      .then(async response => {
        const data = await response.json() as FranchiseReadinessResponse;
        if (!controller.signal.aborted) setReady(response.ok && data.ready === true && data.version === FRANCHISE_SCHEMA_VERSION);
      }).catch(() => { if (!controller.signal.aborted) setReady(false); });
    return () => controller.abort();
  }, []);
  return ready;
}

export function useNativeCabinetReadiness() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/fransize/cabinet/readiness", { cache: "no-store", signal: controller.signal })
      .then(async response => {
        const data = await response.json();
        if (!controller.signal.aborted) setReady(response.ok && data.ready === true && data.version === PARTNER_CABINET_VERSION);
      }).catch(() => { if (!controller.signal.aborted) setReady(false); });
    return () => controller.abort();
  }, []);
  return ready;
}

export class FranchiseApiError extends Error {
  constructor(public status: number) { super("Franchise request failed"); }
}

export async function franchiseRequest<T>(url: string, token: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    method: body ? "POST" : "GET",
    cache: "no-store",
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal,
  });
  if (!response.ok) throw new FranchiseApiError(response.status);
  const data = await response.json();
  if (data?.ok !== true) throw new FranchiseApiError(503);
  return data as T;
}

export function apiErrorText(error: unknown): string {
  if (!(error instanceof FranchiseApiError)) return "Neizdevās sazināties ar serveri. Mēģini vēlreiz; pieteikums nav apstiprināts kā saglabāts.";
  switch (error.status) {
    case 401: return "Sesija ir beigusies. Pieslēdzies vēlreiz, lai turpinātu.";
    case 403: return "Apstiprini savu e-pasta adresi. Administrēšanai nepieciešama arī atbilstoša piekļuve.";
    case 409: return "Dati ir mainījušies. Atjaunojam aktuālo stāvokli; pārskati to pirms atkārtotas darbības.";
    case 429: return "Pārāk daudz pieprasījumu. Uzgaidi un mēģini vēlreiz.";
    case 503: return "Partneru pieteikumu pakalpojums pašlaik nav pieejams. Mēģini vēlāk vai sazinies ar mums.";
    default: return "Darbība neizdevās. Pārbaudi ievadīto informāciju un mēģini vēlreiz.";
  }
}

export function LoginNotice() {
  const source = useFranchiseSource();
  return <Notice>Lai droši apskatītu savu pieteikumu, <Link className="font-semibold underline" href={withFranchiseSource(FRANCHISE_LOGIN, source)}>pieslēdzies esošajam kontam</Link>. Pircēja vai ražotāja konts nav jāmaina.</Notice>;
}

export function PrivateLoading() {
  return <div className="mx-auto max-w-5xl px-4 py-12" role="status" aria-live="polite"><div className="h-2 w-16 animate-pulse rounded bg-brand-200" /><p className="mt-4 text-sm text-gray-500">Pārbaudām piekļuvi…</p></div>;
}
