"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { isStatisticsSnapshot, type AdminStatisticsSnapshot } from "@/lib/admin-statistics-contract";
import { StatisticsView } from "./statistics-view";

/** Initial HTML/RSC contains a shell only; private data comes from the guarded API. */
export default function StatistikaPage() {
  const router = useRouter();
  const [snapshot, setSnapshot] = useState<AdminStatisticsSnapshot | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    let busy = false;
    const controller = new AbortController();
    async function load() {
      if (busy || controller.signal.aborted) return;
      busy = true;
      try {
        const { data, error: sessionError } = await supabase.auth.getSession();
        if (!active || controller.signal.aborted) return;
        const token = data.session?.access_token;
        if (sessionError || !token) {
          setSnapshot(null);
          router.replace("/login");
          return;
        }
        const response = await fetch("/api/admin/statistics", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store", signal: controller.signal,
        });
        if (!active || controller.signal.aborted) return;
        if (response.status === 401 || response.status === 403) {
          setSnapshot(null);
          router.replace(response.status === 401 ? "/login" : "/");
          return;
        }
        const payload = await response.json();
        if (!response.ok || payload.ok !== true || !isStatisticsSnapshot(payload.snapshot)) {
          throw new Error("Statistics unavailable");
        }
        if (active && !controller.signal.aborted) {
          setSnapshot(payload.snapshot);
          setError("");
        }
      } catch {
        if (active && !controller.signal.aborted) {
          setSnapshot(null);
          setError("Neizdevās ielādēt statistiku. Mēģini vēlreiz.");
        }
      } finally { busy = false; }
    }
    void load();
    const interval = setInterval(() => { void load(); }, 60_000);
    const { data: { subscription } } = supabase.auth.onAuthStateChange(event => {
      if (event === "SIGNED_OUT" && active) {
        controller.abort();
        setSnapshot(null);
        router.replace("/login");
      } else if (active && ["SIGNED_IN", "TOKEN_REFRESHED", "USER_UPDATED"].includes(event)) {
        // Do not retain one identity's private snapshot across auth changes.
        controller.abort();
        setSnapshot(null);
        setAttempt(value => value + 1);
      }
    });
    return () => {
      active = false;
      controller.abort();
      clearInterval(interval);
      subscription.unsubscribe();
    };
  }, [attempt, router]);

  if (snapshot) return <StatisticsView snapshot={snapshot} />;
  if (error) return (
    <div className="mx-auto max-w-xl px-4 py-10">
      <h1 className="text-2xl font-extrabold text-gray-900">Statistika</h1>
      <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>
      <button onClick={() => setAttempt(value => value + 1)} className="btn-outline mt-4">
        Mēģināt vēlreiz
      </button>
    </div>
  );
  return (
    <div role="status" className="flex min-h-[60vh] items-center justify-center gap-2 text-sm text-gray-500">
      <Loader2 aria-hidden="true" size={24} className="animate-spin" />
      Ielādē statistiku…
    </div>
  );
}
