# PROGRESS — tirgus.izipizi.lv

_Atjaunots: 2026-11-28 · 302 commiti · pēdējais commit 2026-09-11 (`f64d51a`)_

> CLAUDE.md sadaļa "Current Status" daļēji novecojusi (piem., raksta, ka Paysera nav integrēta — tā ir). Šis fails ir aktuālais statuss.

## Izdarīts

**Pamats**
- Next.js 16 + Supabase (Auth, DB, Storage, Realtime), Vercel, domēns tirgus.izipizi.lv
- Auth: e-pasts/parole, magic link, Google OAuth, paroles atjaunošana, konta dzēšana
- Pircējs var kļūt par ražotāju bez jaunas reģistrācijas
- **Operators: SIA Svaigi** (juridiski; Paysera projekts 7220050). Saziņā zīmols **tirgus.izipizi.lv**. Septembra pāreja uz SIA IziPizi atcelta 2026-11-28.

**Pircēja puse**
- Katalogs, filtri, meklēšana, kārtošana, taksonomija (9 kategorijas)
- Grozs + checkout (pakomāts / kurjers, zonas, promo kodi, PIRMAIS atlaide, upsell)
- **Paysera maksājumi** — `create-session`, webhook, success-lapas fallback, PWA/WebView labojumi
- Karstie pīrādziņi (hot drops), Ķēriens / sludinājumu dēlis, atsauksmes, sekošana ražotājiem
- Web push, SMS (Esteria), e-pasti (Resend)

**Ražotāja panelis (`/dashboard`)**
- Profils, produkti (CRUD, varianti, PVN likme), pasūtījumi, rēķini, onboarding checklist
- Juridiskie rekvizīti + IBAN (auto-fill banka/SWIFT), self-billing piekrišana ar versiju

**Admin panelis (`/admin`)**
- Ražotāji (apstiprināšana, dzēšana, "Ieiet kā"), produkti, pasūtījumi, pircēji, lietotāji, komanda
- Pakomāti (bildes, darba laiks, franšīzes), sūtījumi + leibli, e-pasti, nedēļas piedāvājums, feedback
- Rēķini (saraksts, detaļas, statusa maiņa, manuāla ģenerēšana), statistika

**Komisija un rēķini (jau ir!)**
- Fiksēta 15% komisija — `lib/commission.ts` (15% no cenas bez PVN + 21% PVN par pakalpojumu)
- Checkout saglabā `commission_rate: 15` katrā pasūtījuma pozīcijā
- Produkta formā ražotājs redz komisijas aprēķinu
- Self-billing rēķini 2x mēnesī (cron 1. un 16. datumā, `lib/invoice/generate.ts`)
- Admin rēķinu statusi: draft → sent → paid / disputed / cancelled

**Automātika / cron**
- Hot drop beigšana, rēķinu ģenerēšana, pasūtījumu atgādinājumi + auto-cancel 72h, uzaicinājumi

## Nav izdarīts / atvērts

- [ ] izipizi pakomātu API integrācija (manuāls process; atlikts uz pēc launch)
- [ ] Pircēju bonusu sistēma
- [ ] E2E testu robots pircējs/ražotājs/admin (nosacījums launch)
- [ ] Vecā tirgus lietotāju migrācija pirms DNS pārslēgšanas
- [ ] Receptes sadaļa paslēpta — saturs jāsakārto
- [ ] Mārketinga modulis, apmaksāti izcēlumi (pēc launch)
- [ ] Komisija/rēķini — nepilnības, skat. zemāk

## Komisija un rēķini — darbs procesā (2026-11-28)

Formula apstiprināta: **15% no cenas bez produkta PVN + 21% PVN par komisiju** (Dzenis, 2026-11-28).

- [x] Viena formula visur (`lib/commission.ts`: `commissionSnapshot`, `lineCommission`)
- [x] Checkout saglabā katrā rindā: PVN likmi, komisiju (neto + PVN), ražotāja neto
- [x] Rēķinu ģenerators lieto saglabātās summas (vecajām rindām — to pašu formulu)
- [x] Produkta forma: teksts salabots (SIA IziPizi, nevis SIA Svaigi); produktu sarakstā komisija ar pareizo PVN, arī mobilajā
- [x] Ražotāja pasūtījumos komisija no saglabātajām summām
- [x] Admin /rekini: filtri (neapmaksāti/apmaksāti/...), kopsummas "Jāizmaksā partneriem", kavētie >14 d., poga "Apmaksāts", komisijas kolonna
- [x] Admin /rekini: "Neizrakstītie rēķini" ar iemeslu (`/api/admin/invoice-readiness`)
- [x] Statistika: komisija no reāliem datiem + sadaļa "Rēķini un izmaksas" (pa mēnešiem un ražotājiem)
- [ ] Vecie pasūtījumi: `scripts/backfill-order-commission.mjs` (dry-run gatavs) — **gaida .env.local atslēgas + Dzeņa apstiprinājumu**
- [ ] `npm run build` pilnībā (lokāli trūkst Supabase env)
- [ ] Commit + deploy
- [x] Operators atpakaļ uz SIA Svaigi: `operator-info.ts` (+ `brandName`), līgums v3.0 (v1.0 derīgs, v2.0 jāapstiprina), "Par mums", kontakti, auth e-pastu veidnes, Paysera ID 7220050
- [ ] Palaist `scripts/migrations/0030_operator_back_to_svaigi.sql` Supabase (rēķinu prefikss SV-)
- [ ] Augšupielādēt `email-templates/auth/*.html` Supabase Auth panelī
- [ ] Vercel env: `PAYSERA_PROJECT_ID=7220050` + atbilstošs `PAYSERA_SIGN_PASSWORD`; pārbaudīt `verify-paysera` meta kodu (app/layout.tsx)

Piezīmes:
- Izrakstītie rēķini netiek mainīti; ja tajos komisija atšķiras, labo ar kredītrēķinu.
- `listings.commission_rate/commission_status` un `category_commission_benchmarks` — vecā modeļa paliekas, netiek lietotas.
- ESLint konfigurācija ir salūzusi (circular JSON) — jau pirms šīm izmaiņām.
