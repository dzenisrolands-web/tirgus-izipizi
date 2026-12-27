"use client";

import { Fragment, useId, useRef, useState, type ReactNode } from "react";
import { COMMAND_FIELDS, type FieldDefinition } from "@/lib/partner-cabinet/commands";
import type { CabinetAction, ExecuteCommand, Snapshot, UploadImage } from "@/lib/partner-cabinet/contract";

export const inputClass = "mt-1 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-950 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-100";
export const buttonClass = "rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 disabled:cursor-wait disabled:opacity-50";
export const secondaryClass = "rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-700 disabled:opacity-50";
type Values = Record<string, unknown>;
type ExtraDraft = { rowKey: string; id?: string; extraId?: string; kind?: string; places?: string; priceCents: string; active?: boolean; rented?: string };
let rowSequence = 0;
const rowKey = () => `extra-row-${++rowSequence}`;
export const messageOf = (error: unknown) => error instanceof Error ? error.message : "Darbība neizdevās. Saglabāšana nav apstiprināta.";

export function money(cents: string | null | undefined): string {
  if (cents == null || !/^-?\d+$/.test(cents)) return "Nav datu";
  const value = BigInt(cents);
  const absolute = value < BigInt(0) ? -value : value;
  return `${value < BigInt(0) ? "−" : ""}${(absolute / BigInt(100)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, " " )},${(absolute % BigInt(100)).toString().padStart(2, "0")} €`;
}

export function decimalToCents(value: string): string {
  const normalized = value.trim().replace(",", ".");
  if (!/^-?\d+(?:\.\d{1,2})?$/.test(normalized)) throw new Error("Ievadi precīzu EUR summu ar ne vairāk kā 2 zīmēm aiz komata.");
  const negative = normalized.startsWith("-");
  const [whole, fraction = ""] = normalized.replace(/^-/, "").split(".");
  const cents = BigInt(whole) * BigInt(100) + BigInt(fraction.padEnd(2, "0"));
  return ((negative ? -cents : cents)).toString();
}

export function centsToDecimal(value: unknown): string {
  if (value == null || !/^-?\d+$/.test(String(value))) return "";
  const cents = BigInt(String(value));
  const absolute = cents < BigInt(0) ? -cents : cents;
  return `${cents < BigInt(0) ? "-" : ""}${absolute / BigInt(100)}.${(absolute % BigInt(100)).toString().padStart(2, "0")}`;
}

function percent(value: unknown) {
  return value == null ? "" : centsToDecimal(String(value));
}
const isBps = (key: string) => key.endsWith("Bps");
const maxLengthFor = (field: FieldDefinition) => field.key === "fullName" ? 120 : field.max;
const allowsNegative = (action: CabinetAction, key: string) =>
  action === "reservation.payment" && key === "amountCents"
  || action === "monthly.save" && key === "otherRevenueCents";
const labelFor = (field: FieldDefinition) => isBps(field.key)
  ? ({ shareBps: "Daļa (%)", shareTotalBps: "Partneriem pieejamais apjoms (%)", minShareBps: "Minimālā daļa (%)", vatBps: "PVN (%)" }[field.key] || `${field.label} (%)`)
  : field.type === "money" ? field.label.replace(/centos/g, "EUR") : field.label;

export function Panel({ title, children, description }: { title: string; children: ReactNode; description?: string }) {
  return <section className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6"><h2 className="text-lg font-semibold text-slate-950">{title}</h2>{description && <p className="mt-1 text-sm leading-6 text-slate-600">{description}</p>}<div className="mt-4">{children}</div></section>;
}

function enumOptions(action: CabinetAction, key: string): [string, string][] | null {
  if (key === "partnerType") return [["person", "Privātpersona"], ["company", "Uzņēmums"]];
  if (key === "status" && action === "partner.review") return [["pending", "Gaida pārbaudi"], ["approved", "Apstiprināts"], ["rejected", "Noraidīts"], ["suspended", "Apturēts"]];
  if (key === "status" && action === "locker.save") return [["planned", "Plānots"], ["operating", "Darbojas"], ["closed", "Slēgts"]];
  if (key === "half") return [["1", "1. pusgads (janvāris–jūnijs)"], ["2", "2. pusgads (jūlijs–decembris)"]];
  return null;
}

function groupTitle(action: CabinetAction, key: string) {
  const groups: Partial<Record<CabinetAction, Record<string, string>>> = {
    "locker.save": { name: "Pamatinformācija", status: "Darbība un publicēšana", shareTotalBps: "Pārdodamās daļas un cena", compartments: "Fiziskā kapacitāte", planDailyParcels: "Plāna parametri — nav faktiskie ieņēmumi" },
    "monthly.save": { complete: "Datu pilnīgums", parcels: "Sūtījumu ieņēmumi", palletsRented: "Palešu uzskaite", otherRevenueCents: "Citi ieņēmumi" },
  };
  return groups[action]?.[key];
}

function RepeatRows({ monthly, value, onChange, snapshot, lockerId }: { monthly: boolean; value: ExtraDraft[]; onChange: (rows: ExtraDraft[]) => void; snapshot: Snapshot; lockerId: string }) {
  const available = snapshot.extras.filter(extra => extra.lockerId === lockerId);
  const update = (key: string, patch: Partial<ExtraDraft>) => onChange(value.map(row => row.rowKey === key ? { ...row, ...patch } : row));
  return <div className="space-y-3">
    {value.length === 0 && <p className="text-sm text-slate-500">Nav pievienotu papildu vietu rindu.</p>}
    {value.map((row, index) => <fieldset key={row.rowKey} className="grid gap-3 rounded-xl border border-slate-200 p-3 sm:grid-cols-2">
      <legend className="px-1 text-sm font-medium">Papildu vieta {index + 1}</legend>
      {monthly ? <label className="text-sm">Vietas veids<select required className={inputClass} value={row.extraId || ""} onChange={event => {
        const extra = available.find(item => item.id === event.target.value);
        update(row.rowKey, { extraId: event.target.value, priceCents: centsToDecimal(extra?.priceCents) });
      }}><option value="">Izvēlies vietas veidu</option>{available.map(extra => <option key={extra.id} value={extra.id} disabled={value.some(other => other.rowKey !== row.rowKey && other.extraId === extra.id)}>{extra.kind}{extra.active ? "" : " (neaktīvs)"}</option>)}</select></label>
        : <label className="text-sm">Vietas nosaukums<input required maxLength={100} className={inputClass} value={row.kind || ""} onChange={event => update(row.rowKey, { kind: event.target.value })} /></label>}
      <label className="text-sm">{monthly ? "Izīrēto vietu skaits" : "Pieejamo vietu skaits"}<input required type="number" min="0" max="10000" step="1" className={inputClass} value={monthly ? row.rented || "" : row.places || ""} onChange={event => update(row.rowKey, monthly ? { rented: event.target.value } : { places: event.target.value })} /></label>
      <label className="text-sm">Cena par vietu (EUR)<input required inputMode="decimal" className={inputClass} value={row.priceCents} onChange={event => update(row.rowKey, { priceCents: event.target.value })} /></label>
      {!monthly && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={row.active === true} onChange={event => update(row.rowKey, { active: event.target.checked })} />Aktīva vieta</label>}
      {!monthly && row.id ? <p className="text-xs leading-5 text-slate-500 sm:col-span-2">Esoša vieta paliek vēsturiskajā uzskaitē. Lai pārtrauktu jaunu izīrēšanu, noņem atzīmi “Aktīva vieta”; nedzēs tās ID vai iepriekšējo mēnešu datus.</p>
        : <button type="button" className={`${secondaryClass} justify-self-start`} onClick={() => onChange(value.filter(item => item.rowKey !== row.rowKey))}>Noņemt rindu {index + 1}</button>}
    </fieldset>)}
    <button type="button" className={secondaryClass} onClick={() => onChange([...value, { rowKey: rowKey(), priceCents: "", ...(monthly ? { extraId: "", rented: "" } : { kind: "", places: "", active: true }) }])}>+ Pievienot papildu vietu</button>
    <p className="text-xs text-slate-500">{monthly ? "Katrai aktīvajai un šajā mēnesī jau uzskaitītajai vietai saglabā atsevišķu rindu; ja nav izīrēts, skaidri ievadi 0." : "Esošām vietām saglabājas to ID, un tās nevar noņemt. Neaktīvas vietas saglabā iepriekšējo mēnešu vēsturi; noņemt var tikai vēl nesaglabātas jaunas rindas."}</p>
  </div>;
}

function initialize(action: CabinetAction, initial: Values): Values {
  const values: Values = {};
  for (const field of COMMAND_FIELDS[action]) {
    const value = initial[field.key];
    if (field.type === "extras" || field.type === "monthExtras") {
      values[field.key] = (Array.isArray(value) ? value : []).map(item => ({
        ...item, rowKey: rowKey(), priceCents: centsToDecimal(item.priceCents),
        ...(field.type === "extras" ? { places: String(item.places) } : { rented: String(item.rented) }),
      }));
    } else values[field.key] = field.type === "money" ? centsToDecimal(value) : isBps(field.key) ? percent(value) : value ?? (field.type === "boolean" ? false : "");
  }
  return values;
}

export function CommandForm({ action, title, initial = {}, expectedRevision, snapshot, execute, fixed = [], disabledReason, onUpload, photoUrl }: {
  action: CabinetAction; title: string; initial?: Values; expectedRevision: number; snapshot: Snapshot; execute: ExecuteCommand;
  fixed?: string[]; disabledReason?: string; onUpload?: UploadImage; photoUrl?: (path: string | null) => string | null;
}) {
  const [values, setValues] = useState<Values>(() => initialize(action, initial));
  const [pending, setPending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [uploadError, setUploadError] = useState("");
  const busy = useRef(false);
  const formId = useId();
  const set = (key: string, value: unknown) => {
    setValues(previous => ({ ...previous, [key]: value }));
    setStatus("");
  };
  const lockerId = String(fixed.includes("lockerId") ? initial.lockerId || "" : values.lockerId || "");
  const fields = COMMAND_FIELDS[action];
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy.current || disabledReason || uploading) return;
    setError(""); setStatus("");
    try {
      const payload: Values = {};
      for (const field of fields) {
        const value = fixed.includes(field.key) ? initial[field.key] : values[field.key];
        if (field.key === "id") { if (value) payload.id = value; continue; }
        if (field.type === "boolean") { payload[field.key] = value === true; continue; }
        if (field.type === "extras" || field.type === "monthExtras") {
          payload[field.key] = ((value || []) as ExtraDraft[]).map(row => {
            const priceCents = decimalToCents(row.priceCents);
            if (BigInt(priceCents) < BigInt(0)) throw new Error("Vietas cena nevar būt negatīva.");
            const count = Number(field.type === "extras" ? row.places : row.rented);
            if (!Number.isInteger(count) || count < 0 || count > 10000) throw new Error("Vietu skaitam jābūt veselam skaitlim 0–10000.");
            if (field.type === "extras") {
              if (!row.kind?.trim() || row.kind.trim().length > 100) throw new Error("Papildu vietas nosaukumam jābūt 1–100 rakstzīmes garam.");
              return { ...(row.id ? { id: row.id } : {}), kind: row.kind.trim(), places: count, priceCents, active: row.active === true };
            }
            if (!snapshot.extras.some(extra => extra.id === row.extraId && extra.lockerId === lockerId)) throw new Error("Izvēlies šī pakomāta papildu vietu.");
            return { extraId: row.extraId, rented: count, priceCents };
          });
          const rows = payload[field.key] as { extraId?: string }[];
          if (field.type === "monthExtras" && new Set(rows.map(row => row.extraId)).size !== rows.length) throw new Error("Papildu vieta mēnesī drīkst būt tikai vienā rindā.");
          continue;
        }
        const text = String(value ?? "").trim();
        if (!text) {
          if (field.required) throw new Error(`Aizpildi lauku: ${labelFor(field)}.`);
          if (field.type === "text" || field.type === "date") payload[field.key] = field.type === "date" ? null : "";
          continue;
        }
        if (field.type === "money") {
          const cents = decimalToCents(text);
          if (BigInt(cents) < BigInt(0) && !allowsNegative(action, field.key)) throw new Error("Šī summa nevar būt negatīva.");
          if (action === "reservation.payment" && BigInt(cents) === BigInt(0)) throw new Error("Maksājuma summa nevar būt nulle.");
          payload[field.key] = cents;
        } else if (field.type === "int") {
          const number = isBps(field.key) ? Number(decimalToCents(text)) : Number(text);
          if (!Number.isSafeInteger(number) || (field.min != null && number < field.min) || (field.max != null && number > field.max)) throw new Error(`Nederīga vērtība: ${labelFor(field)}.`);
          payload[field.key] = number;
        } else {
          if (field.min != null && text.length < field.min) throw new Error(`${labelFor(field)}: vismaz ${field.min} rakstzīmes.`);
          const maxLength = maxLengthFor(field);
          if (maxLength != null && text.length > maxLength) throw new Error(`${labelFor(field)}: ne vairāk kā ${maxLength} rakstzīmes.`);
          payload[field.key] = text;
        }
      }
      if (action === "reservation.payment") {
        const row = snapshot.reservations.find(item => item.id === initial.id);
        if (!row || row.status !== "invoiced" || row.shareId || BigInt(row.receivedCents) >= BigInt(row.grossCents)) throw new Error("Maksājumu vai negatīvu korekciju var reģistrēt tikai pirms pilnas apmaksas un daļas piešķiršanas.");
      }
      if (action === "monthly.save") {
        const month = String(payload.month);
        if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || !String(payload.dataUntil).startsWith(`${month}-`)) throw new Error("Datu datumam jābūt izvēlētajā mēnesī.");
        const actual = snapshot.months.find(row => row.lockerId === payload.lockerId && row.month === month);
        if ((actual?.revision ?? 0) !== expectedRevision) throw new Error("Izvēlētā mēneša dati mainījušies. Izvēlies ierakstu no jauna.");
      }
      busy.current = true; setPending(true);
      const response = await execute({ action, expectedRevision, payload });
      if (!response.ok) throw new Error("Serveris nav apstiprinājis saglabāšanu.");
      setStatus(response.receipt?.replayed ? "Iepriekš saglabātais pieprasījums apstiprināts; atkārtots ieraksts nav veidots." : "Serveris apstiprināja saglabāšanu.");
    } catch (failure) { setError(messageOf(failure)); }
    finally { busy.current = false; setPending(false); }
  };
  const image = photoUrl?.(String(values.photoPath || "") || null);
  return <form aria-label={title} aria-busy={pending || uploading} data-command={action} onSubmit={submit} className="space-y-4">
    <fieldset disabled={pending || uploading || Boolean(disabledReason)} className="grid min-w-0 gap-4 sm:grid-cols-2">
      <legend className="sr-only">{title}</legend>
      {fields.filter(field => !fixed.includes(field.key) && field.key !== "id").map(field => {
        const id = `${formId}-${field.key}`;
        const value = values[field.key];
        if (field.type === "extras" || field.type === "monthExtras") return <div key={field.key} className="min-w-0 sm:col-span-2"><p className="mb-2 text-sm font-semibold">{field.label}</p><RepeatRows monthly={field.type === "monthExtras"} value={value as ExtraDraft[]} onChange={rows => set(field.key, rows)} snapshot={snapshot} lockerId={lockerId} /></div>;
        if (field.key === "photoPath") return <div key={field.key} className="sm:col-span-2">
          <label htmlFor={id} className="block text-sm font-medium">Pakomāta attēls (JPEG, PNG vai WebP)</label>
          <input id={id} type="file" accept="image/jpeg,image/png,image/webp" className={inputClass} onChange={async event => {
            const file = event.target.files?.[0]; if (!file || !onUpload) return;
            setUploadError(""); setUploading(true);
            try {
              if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 4 * 1024 * 1024) throw new Error("Izvēlies JPEG, PNG vai WebP attēlu līdz 4 MB.");
              const path = await onUpload(file);
              if (!path) throw new Error("Augšupielāde neatgrieza saglabātu attēlu.");
              set("photoPath", path);
            } catch (failure) { setUploadError(messageOf(failure)); }
            finally { setUploading(false); }
          }} />
          {uploading && <p role="status" className="text-sm">Attēls tiek augšupielādēts…</p>}
          {uploadError && <p role="alert" className="text-sm text-red-700">{uploadError}</p>}
          {image && <div className="mt-2"><a href={image} target="_blank" rel="noreferrer" className="text-sm underline">Apskatīt pašreizējo augšupielādēto attēlu</a><button type="button" className={`${secondaryClass} ml-3`} onClick={() => set("photoPath", "")}>Noņemt no pakomāta</button></div>}
          <p className="mt-1 text-xs text-slate-500">Attēls būs publisks. Neaugšupielādē personu dokumentus, bankas izrakstus vai citus privātus attēlus. Līdz 4 MB; piesaiste stājas spēkā pēc pakomāta saglabāšanas.</p>
        </div>;
        if (field.type === "boolean") return <label key={field.key} htmlFor={id} className="flex items-center gap-2 self-center text-sm"><input id={id} name={field.key} type="checkbox" checked={value === true} onChange={event => set(field.key, event.target.checked)} />{labelFor(field)}</label>;
        let options = enumOptions(action, field.key);
        if (field.key === "partnerId") options = snapshot.profiles.map(row => [row.id, `${row.companyName || row.fullName} · ${row.email} · ${row.id.slice(0, 8)}`]);
        if (field.key === "lockerId") options = snapshot.lockers.map(row => [row.id, `${row.name} · ${row.city} · ${row.id.slice(0, 8)}`]);
        const common = { id, name: field.key, required: field.required, className: inputClass, value: String(value ?? ""), onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => set(field.key, event.target.value) };
        return <Fragment key={field.key}>
          {groupTitle(action, field.key) && <h3 className="border-b border-slate-100 pb-2 pt-2 text-sm font-semibold sm:col-span-2">{groupTitle(action, field.key)}</h3>}
          <div className={`min-w-0 text-sm font-medium ${["reason", "description", "note"].includes(field.key) ? "sm:col-span-2" : ""}`}><label htmlFor={id}>{labelFor(field)}{field.required ? " *" : ""}</label>
          {options ? <select {...common}><option value="">Izvēlies…</option>{options.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>
            : ["reason", "description", "note"].includes(field.key) ? <textarea {...common} rows={3} maxLength={field.max} minLength={field.min} />
              : <input {...common} type={field.type === "date" ? "date" : field.key === "month" ? "month" : field.key === "email" ? "email" : field.type === "int" && !isBps(field.key) ? "number" : "text"} inputMode={field.type === "money" || isBps(field.key) ? "decimal" : undefined} step={field.type === "int" && !isBps(field.key) ? 1 : undefined} min={field.type === "int" && !isBps(field.key) ? field.min : undefined} max={field.type === "int" && !isBps(field.key) ? field.max : undefined} maxLength={field.type === "text" ? maxLengthFor(field) : undefined} />}
          </div>
        </Fragment>;
      })}
    </fieldset>
    {disabledReason && <p role="note" className="text-sm text-amber-800">{disabledReason}</p>}
    {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {status && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{status}</p>}
    <button disabled={pending || uploading || Boolean(disabledReason)} className={buttonClass} type="submit">{pending ? "Saglabā…" : title}</button>
  </form>;
}
