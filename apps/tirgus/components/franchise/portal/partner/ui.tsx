"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { errorMessage } from "./format";
import s from "./partner.module.css";

export function useClock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

export function useOperation() {
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  async function run(task: () => Promise<unknown>, successText = "") {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError("");
    setSuccess("");
    try {
      await task();
      setSuccess(successText);
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  return { pending, error, success, run };
}

export function Feedback({ operation }: { operation: ReturnType<typeof useOperation> }) {
  return <>
    {operation.error && <p className={s.error} role="alert">{operation.error}</p>}
    {operation.success && <p className={s.success} role="status">{operation.success}</p>}
  </>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className={s.empty}>{children}</p>;
}

export function FinancialGate() {
  return <div className={s.notice} role="status">Privātie finanšu dati vēl nav pieejami. Piekļuve ir atkarīga no profila apstiprinājuma, identitātes un konfidencialitātes prasību izpildes. Aktuālo stāvokli skatiet profilā.</div>;
}

export function Details({ rows }: { rows: [string, ReactNode][] }) {
  return <dl className={s.details}>{rows.map(([label, value]) => <div key={label} style={{ display: "contents" }}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

export const statusLabel: Record<string, string> = {
  pending: "Gaida pārskatīšanu", approved: "Apstiprināts", rejected: "Noraidīts", suspended: "Apturēts",
  reserved: "Rezervēts", contract: "Līgums sagatavots", invoiced: "Rēķins reģistrēts", paid: "Apmaksāts",
  cancelled: "Atcelts", expired: "Termiņš beidzies", active: "Aktīva", ended: "Beigusies",
  draft: "Sagatave", regular: "Regulāra izmaksa", adjustment: "Korekcija", planned: "Plānots", operating: "Darbojas", closed: "Slēgts",
};
