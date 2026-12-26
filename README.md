# IziPizi monorepo

Turborepo ar npm workspaces. Tirgus izmanto esošo Supabase projektu;
partneru kabineta ieviešanas pamats vēl nelasa datubāzi.

## Struktūra

```
apps/
  tirgus/     Marketplace — tirgus.izipizi.lv (ražošanā)
  kabinets/   Partneru prelaunch pamats — izvietots Vercel, auth/dati nav aktivizēti
packages/
  db/         Supabase klienti un ģenerētie tipi
  auth/       Lomu palīgfunkcijas
  config/     Koplietotie tsconfig un Tailwind preset
supabase/
  migrations/ DB migrācijas — koplietotas starp visām lietotnēm
```

Plānotās lietotnes (`admin`, `fransize`, `kurjeri`, `bizness`) vēl nav izveidotas.
Skat. konsolidācijas plānu.

## Komandas

```bash
npm install              # instalē visu workspace
npm run dev              # palaiž visas lietotnes
npm run build            # būvē visas lietotnes
npm run typecheck        # tipu pārbaude visur
```

Vienai lietotnei:

```bash
npm run dev --workspace=@izipizi/tirgus
```

## Pakomātu vietu reģistrs un Mārupes pakomāts

Tirgus vietu avots ir `apps/tirgus/lib/locker-locations.json`; tipi un Maps
saites ir `lib/lockers.ts`, atvērto/slēgto vietu politika — `lib/locker-policy.ts`.
Vecie `mock-data` importi izmanto to pašu reģistru. Veco produktu ģeneratoru
nepalaist tikai vietas maiņas dēļ: tas pārraksta arī vēsturiskos demo produktus.

Mārupes pakomāts: **Vērdiņu iela 3, Mārupe, LV-2167**, starp DEPO un Business
Garden, 24/7. Saglabāts vēsturiskais ID `business_garden`; vecā Jūrmalas gatves
adrese un `coming_soon` šai vietai vairs netiek lietoti. Informācija pārbaudīta
2026-12-22 vietnē https://www.izipizi.lv/pakomati. Citu vietu statusi un tirgus
tarifi nav mainīti. Loģistikas DB `pakomati`/nodalījumu ieraksti ar šo maiņu
netiek izveidoti vai automātiski sasaistīti.

Pakomāta `photo` norāda lokālu `src` zem `public/images/lockers/`, aprakstošu
`alt`, avota nosaukumu `credit` un HTTPS `sourceUrl`. Attēli netiek karsti
sasaistīti ar Google CDN; sākotnējie avoti un iegūšanas datums glabājas
`public/images/lockers/sources.json`. Avota norāde nav fotogrāfa autorības
apgalvojums vai vispārēja atļauja izmantot citus Google attēlus.

Mārupei, Siguldai, Salaspilij un Āgenskalna tirgum pievienotas konkrēto pakomātu
bildes, Ikšķilei — saņemšanas punkta veikala “Labumu bode” interjera attēls.
Brīvības ielas, Ilūkstes ielas un Dundagas kartītēs lietots IziPizi mājaslapas
kopīgais attēls ar `illustrative:true` un redzamu atzīmi “Ilustratīvs attēls”,
nevis citas vietas foto. Bez derīga attēla vai ielādes kļūdas gadījumā saglabāts
godīgs vietturis. Maps saite izmanto adresi, nevis minētas koordinātas.

Piegādes lapā ir viens pakomātu kartīšu saraksts; tarifu blokā ir tikai saite
uz šo sadaļu, nevis otrs adrešu saraksts.

Izolētā checkout bez `.env` failiem iespējama savienota lokālā pārbaude:

```powershell
npm run verify:locker-ui --workspace apps/tirgus -- --build --screenshots
```

Tā izmanto tikai sintētisku lasāmu backend un loopback serveri; pārbauda
`/lockers` pāradresāciju uz `/piegade`, kartīti, katalogu un Mārupes izvēli līdz
groza apstiprinājumam. Netiek veidots īsts pasūtījums vai maksājums. Ekrānattēli
ir ignorētā `apps/tirgus/test-results/locker-ui/` mapē. Pārbaudes būvi ar
fiktīvajiem datiem neizvietot produkcijā.

## Franšīzes sadaļa pašā tirgū

Jaunā tirgus plūsma ir `apps/tirgus` sastāvā; tai nav vajadzīgs jauns Vercel
projekts vai `www`/kabineta apakšdomēna pārslēgšana:

- `/fransize` — publiska informācija un sadarbības modeļi bez peļņas garantijām.
- `/fransize/registreties` un `/fransize/login` — esošā Supabase identitāte;
  esošu pircēja/ražotāja kontu nav jāpārveido vai jāizveido no jauna.
- `/fransize/kabinets` — tikai savs pieteikums, statuss un kontaktinformācija.
- `/admin/fransize` — verificēta superadmina pārskatīšana ar pamatojumu un
  skaidru apstiprinājumu; pamatojums ir redzams arī pieteicējam.

Konta izveide, pieteikuma iesniegšana un partnera apstiprināšana ir atsevišķi
soļi. Piekļuvi nenosaka `profiles.role`, URL vai klienta `user_metadata`.
Šajā versijā nav līgumu, daļu pirkšanas, finanšu pārskatu vai izmaksu.
`apps/kabinets` prelaunch un atsevišķā statiskā partneru lapa netiek aktivizēti
ar šo plūsmu; to agrākais stāvoklis aprakstīts zemāk.

### ZIP piedāvājums pašā tirgū

`izipizi-fransize-warp.zip` piedāvājuma saturs ir vienuviet
`apps/tirgus/lib/franchise-offer.ts`; to izmanto pilnā `/fransize` lapa un
sākumlapas bloks aiz ražotāja aicinājuma. Atkārtots aicinājums no layout ir
noņemts. Vietējās saites `/fransize?no=tirgus` neaizved uz Wix vai jaunu lietotni.
Piedāvājums ir publisks, iesniegšanai vajadzīgs esošais verificētais tirgus konts.

ZIP cenas un nosacījumi ir piedāvājuma saturs, ne pircēja piegādes tarifi vai
faktisko ienākumu pārskats. 2027. gada piemēri un ienākumu negarantēšana ir skaidri
norādīti; neapstiprinātie brīvo daļu procenti un “vēl 5” netiek rādīti.
Vietu skaits un atvēršanas statusi nāk no kopīgā pakomātu reģistra.
Līgumi, daļu uzskaite, atskaites un izmaksas ar šo darbu netiek aktivizēti.

Oriģinālie ZIP logo un optimizētās fotogrāfijas ir `public/images/franchise/`.
To izcelsme ir `sources.json`; neapstiprinātās Neste vietas foto ir ar neitrālu
aprakstu. Šie attēli nemaina `/piegade` kartīšu fotogrāfijas. Poppins fonts
tiek lietots tikai franšīzes komponentēs; tirgus Inter fonts paliek nemainīts.

`no=tirgus` tiek pārnests caur konta saitēm un callback un glabāts atsevišķā
pieteikuma `source` laukā. Slēptais honeypot, verificēts konts un esošās
servera/DB validācijas ierobežo automatizētu iesniegšanu; publiska anonīma
kontaktu glabātuve netiek izveidota. GA4 `fransize_click` saņem tikai
`placement=home|footer|about`, `fransize_pieteikums` nav kontaktparametru.
Abi notikumi darbojas tikai ar spēkā esošu analītikas piekrišanu; atkārtota
idempotenta atbilde nesūta jaunu iesnieguma notikumu.

### Jaunā backend pirmreizēja palaišana

**Kods pats nepiemēro migrāciju.** Pirms ražošanas pieteikumu pieņemšanas
atsevišķi pārskatīt un apstiprināt tikai
`supabase/migrations/202612220001_franchise_entry.sql` un pēc tās
`supabase/migrations/202612260001_franchise_source.sql`. Neizpildīt visu
vēsturisko migrāciju kopu. Pirms piemērošanas vajadzīgs aktuāls tikai-lasīšanas
preflight, saderīgas testa vides pārbaude un operatora publicēšanas atļauja.

`supabase/deployments/franchise-entry/preflight.sql` pārbauda shēmas objektus
un lomu/ACL priekšnosacījumus, ne klientu rindas. Pārbaudē 2026-12-22 pret
tirgus projektu `wepyslyqcxpszobfkzzs` jaunie objekti vēl neeksistēja, `auth.users.id`
bija UUID, un service_role bija BYPASSRLS. Tas nav migrācijas piemērošanas vai
rezerves kopijas atjaunošanas apliecinājums. Supabase noklusētās ACL bija plašas;
jaunā migrācija tās skaidri atņem.

Migrācija ir vienreizēja atomiska instalācija ar atsevišķām
`marketplace_partner_applications`, `marketplace_partner_memberships` un
`marketplace_partner_audit` tabulām. Pārlūka un service lomām nav tiešu tabulu
tiesību; service lomai piešķirti tikai pieci šauri RPC. Esošās `franchise_*`,
kontu lomas un auth trigeri netiek pārveidoti. Audits ir append-only un nekopē
pieteikuma kontaktlaukus; lietotāja konta dzēšana auditu neizdzēš un netiek
bloķēta ar audita ārējo atslēgu.

Pēc atsevišķi atļautas instalācijas izpildīt tikai-lasīšanas
`supabase/deployments/franchise-entry/verify.sql`: sagaidāms `ready:true`,
`issues:[]`. Pēc lietotnes izvietošanas `/api/fransize/readiness` atbild 200 ar
`ready:true` un versiju `franchise-entry-v2`. Arī tikai v1 shēma nav gatava v2
lietotnei. Atribūcijas migrācija pievieno `source` un šauru submit ietvaru,
atstājot sākotnējo ieviešanu pieejamu tikai DB īpašniekam. Pirms šī papildinājuma
izmantot `source-preflight.sql`; tas nelasa kontaktus. Bez atbilstošas shēmas API atbild 503,
reģistrācijas UI nepieprasa jaunus partneru kontus un pieteikumu API nerāda
viltus veiksmi. Identitātes pieslēgšanās esošā kontā paliek atsevišķa darbība.

`FRANCHISE_ENTRY_ENABLED=false` ir servera avārijas pauze pēc pārizvietošanas:
aptur jaunās sadaļas darbības, nedzēš pieteikumus/auditu un nekad nepiešķir dalību.
Bez šī aizlieguma backend gatavību nosaka pārskatītās shēmas pieejamība.
Nav jāmaina Supabase Auth Site URL, globālais CAPTCHA vai esošās Google plūsmas.

### Vietējā pārbaude

```powershell
npm run test:franchise --workspace apps/tirgus
npm run verify:franchise-ui --workspace apps/tirgus -- --build --screenshots
```

DB/API tests izmanto tikai sintētisku PGlite, arī ar platām sākotnējām ACL.
UI pārbaudei vajadzīgs izolēts checkout bez privātiem `.env` failiem. Tā
izmanto loopback serveri, īstās API/migrācijas darbības atmiņas DB un aizvietotu
identitātes pakalpojumu — nesūta e-pastus un neveido produkcijas kontus.
Paroles un Google callback ir fiktīvi. Šādas pārbaudes būvi nekad neizvietot
produkcijā. Testa Node WASM flags nav ražošanas iestatījums vai NODE_OPTIONS vērtība.

## Partneru kabineta pamata struktūra

`apps/kabinets` ir sagatavoti partnera un admina maršruti un lasāmi dizaina
skati no `izipizi-partneru.zip`. Šis ir **pamata struktūras**, ne pilna finanšu
portāla posms. Produkcijas SQL, autentifikācija, sesijas, banku dati, rezervāciju
glabāšana, rēķini, maksājumi, izmaksas un īsti eksporta faili nav pieslēgti.
Esošā tirgus franšīzes/pieteikumu plūsma netiek aizstāta vai mainīta.

Pēc noklusējuma saglabāts agrākais, credential-free prelaunch. Jaunie admina
maršruti ir nepieejami; URL parametri nevar aktivizēt priekšskatījumu.
Tikai īpašs servera iestatījums `IZIPIZI_CABINET_FOUNDATION_PREVIEW=true`
atver publisku, nepieteiktu lietotāju **izdomāto datu demonstrāciju**. Tas
nepiešķir nekādas īstas partnera vai admina tiesības.

Demonstrācijai ir redzams brīdinājums katrā skatā, savi `demo-*` identifikatori
un `example.invalid` e-pasti. Visas saglabāšanas, rezervēšanas, augšupielādes
un eksporta pogas ir atspējotas; profila lauki tikai lasāmi. Trūkstoši dati
ir “Nav datu”, ne 0 €, un nepārbaudīts sākuma atlikums nav brīvu daļu piedāvājums.
`/api/readiness` abos režīmos atgriež 503 un `ready:false`, ar
`authenticationEnabled:false` un `partnerDataConnected:false`.
`POST /api/commands` vienmēr atsaka ar 503 un neko nesaglabā.

Maršruti: `/`, `/dalas`, `/rezervacijas`, `/izmaksas`, `/profils`,
`/pievienoties`, autentifikācijas informācijas apvalki `/login`,
`/registreties`, `/parole`; adminam — `/admin`, `/admin/pakomati`, partneri,
rezervācijas, daļu reģistrs, izmaksas, iestatījumi un audits. Detalizētie paraugu
skati pieejami tikai ar zināmiem `demo-*` ID. Vienotie DTO un navigācija ir
`lib/cabinet-contract.ts`; nauda — decimālu centu virknes, procenti —
veseli bāzes punkti no pakomāta neto apgrozījuma.

`lib/finance/` ir tikai tīri, precīzi BigInt naudas/daļu/datumu palīgi:
eiro un procentu parsēšana, daļas cenas un ieņēmumu daļas aprēķins, ieskaitot
aktīvās mēneša kalendāra dienas un vienu gala noapaļošanu. Tas vēl nav izmaksu
virsgrāmatas, prognožu vai nodokļu dzinis un netiek lietots īstiem darījumiem.

Lokāls priekšskatījums:

```powershell
$env:IZIPIZI_CABINET_FOUNDATION_PREVIEW="true"
npm run dev --workspace @izipizi/kabinets
```

Atvērt `http://localhost:3012`. Pēc darba noņemt iestatījumu; normālos un
produkcijas apstākļos to atstāt izslēgtu. `.env.example` nesatur pakalpojumu
atslēgas. Fonts ir pašhostēts ar `next/font`; ZIP logo un pārbaudītie SVG ir
`public/partner/`. Datu adapteris neizveido Supabase vai citu pakalpojumu klientus.

```powershell
npm run test:foundation --workspace @izipizi/kabinets
npm run typecheck --workspace @izipizi/kabinets
npm run lint --workspace @izipizi/kabinets
npm run verify:foundation-ui --workspace @izipizi/kabinets -- --build --screenshots
```

Pārlūka verifikatoram vajadzīgs izolēts checkout bez privātiem `.env` failiem.
Tas būvē vienreiz un palaiž divus tikai loopback serverus ar atšķirīgu
priekšskatījuma karodziņu; pārbauda noklusēto HTML/RSC, 21 maršrutu un
390/768/1280 izkārtojumu. Ekrānattēli ir ignorētā `test-results/foundation-ui`.
Netiek sūtīti īsti pieteikumi, e-pasti vai maksājumi.

Turpmākie apstiprinātā lielā plāna posmi ir faktiskās shēmas preflight un
sākuma atlikumu saskaņošana, pārskatītas migrācijas, esošo kontu integrācija
ar pārbaudītu identitāti/RLS, atomiskas rezervāciju un finanšu darbības,
audits un tikai pēc atsevišķiem aktivizācijas vārtiem — reāls Preview/produkcija.
Šī pamata ieviešana nav šo posmu pabeigšanas apliecinājums.

## Atsevišķais kabinets: agrākais prelaunch

`apps/kabinets` ir atsevišķs Next.js 16 / React 19 workspace — ne tirgus
`/profils` aizvietotājs. Šajā posmā tas ir skaidri marķēts **prelaunch** pamats
ar `/`, `/login` un `/registreties` informācijas lapām. Tas nepieņem paroles,
neveido kontus un nelasa finanšu datus. `/api/readiness` atgriež 503 un
`ready:false`; tas nav aktīvs, autorizēts partneru portāls.

Pēc kopīgās atkarību instalēšanas:

```powershell
npm run dev --workspace @izipizi/kabinets
npm run build --workspace @izipizi/kabinets
npm run check:hosting --workspace @izipizi/kabinets
```

Lokālais kabineta ports ir 3012. `check:hosting` pārbauda konfigurācijas
saskaņu, nevis izveido hostingu. Papildu `-- --dns` veic tikai DNS apskati un
atgriež 2, jo pats par sevi neapliecina Vercel projekta piesaisti/TLS/auth.

`apps/kabinets/hosting.json` ir operatora manifests, ne automātiski Vercel
piemērots DNS apraksts. Vercel projekts ir izveidots ar šādu konfigurāciju:
- Project: `izipizi-kabinets`; avota repo `dzenisrolands-web/tirgus-izipizi`.
- Root Directory: **`apps/kabinets`**, nevis repo sakne vai `apps/tirgus`.
- Framework Next.js, Node 24.x; kopīgais root lockfile.
- Plānotais production Git zars ir `main`; jaunā projekta automātiskā GitHub
  izvietošana vēl nav pieslēgta. Pašreizējais izvietojums veikts ar CLI no
  publicētā `feat/partner-entry` zara.
- Domēns **`kabinets.izipizi.lv`** ir piesaistīts projektam, bet DNS vēl
  nenovirza uz šo izvietojumu; skatīt zemāk pārbaudīto stāvokli.

DNS pārvalda trešā puse.
Nemainīt apex, www, e-pastu ierakstus vai nameserverus. Pievienot tikai
konkrētā kabineta hosta ierakstu pēc aktuālajām Vercel norādēm; tad pārbaudīt
domēna verifikāciju, sertifikātu un faktisko piesaisti pareizajam projektam.
Šie faili nerada projektu vai DNS ierakstu, un `.vercel/project.json` ar
izdomātiem ID nav jāveido. Šim prelaunch posmam Supabase/service atslēgas
nav vajadzīgas — nekopēt tirgus noslēpumus jaunajā projektā.

### Pirmā posma publicēšanas momentuzņēmums — 2026-12-22 (UTC)

Vercel komanda: `dzenisrolands-7290s-projects`. Abas lietotnes izvietotas no
atsevišķām tīrām repozitoriju kopijām; tirgus projekts nav pārsaistīts vai
pārizvietots šo partneru lapu publicēšanas ietvaros.

- **Publiskā partneru lapa:** [izipizi-web.vercel.app/partneriem](https://izipizi-web.vercel.app/partneriem).
  Esošais projekts `izipizi-web`, production statuss **Ready**, HTTP 200.
  Avots: atsevišķais `dzenisrolands-web/izipizi-web` repo,
  `feat/partner-entry`, komits `3b882e258ae4926eb3a61afaa7d7f814fa7f1413`.
  Izvietojums: `dpl_C4g7eEnHPZDsxy8cjoeSMcoPYePH`.
- **Kabineta prelaunch lapa:** [izipizi-kabinets.vercel.app](https://izipizi-kabinets.vercel.app).
  Jaunais projekts `izipizi-kabinets`, production statuss **Ready**.
  Avots: šī repo `feat/partner-entry`,
  komits `21c4aae02d3524951938d02e822053cb780cf0b9`.
  Izvietojums: `dpl_HduvhCYqBG8mHc7gEV4b4bzEprxi`.
  `/`, `/login` un `/registreties` atgriež HTTP 200. Pārbaudītas HTML galvenes
  `X-Robots-Tag: noindex, nofollow, noarchive`, `X-Frame-Options: DENY` un
  `X-Content-Type-Options: nosniff`.
- **Gatavība:** kabineta Vercel adreses `/api/readiness` paredzēti atgriež
  HTTP **503** ar `ready:false`, `stage:"prelaunch"`,
  `authenticationEnabled:false`, `partnerDataConnected:false`.
  Tas nav būves bojājums un nav pabeigtas autorizācijas vai finanšu portāla
  apliecinājums. Nav aktivizētas partneru DB migrācijas vai maksājumi.
- **Kabineta domēns vēl nav gatavs:** lai gan Vercel alias
  `kabinets.izipizi.lv` ir piešķirts, Vercel DNS API rāda `misconfigured:true`
  un A vērtību `85.31.101.215`. Publiska HTTPS pārbaude atver citu lietotni
  ar virsrakstu `IziPiziAPP`; arī `/api/readiness` atgriež HTTP 200 HTML,
  nevis jaunā kabineta JSON. Tāpēc HTTP 200 vai alias esamība viena pati
  nav pareizas piesaistes pierādījums.
- **Pamata vietnes pāreja nav veikta:** `www.izipizi.lv` CNAME joprojām ir
  `www175.wixdns.net` (Wix). `www` nav pārvietots uz `izipizi-web`;
  pagaidām partneriem izmantojama iepriekš norādītā Vercel partneru lapas adrese.

### Atlikušie DNS un publicēšanas soļi

1. `izipizi.lv` DNS pārvaldniekā tikai hostam **`kabinets`** pievienot CNAME
   uz **`5720a9397c2e523b.vercel-dns-016.com.`** — tas ir pārbaudes brīdī
   Vercel API ieteiktais mērķis. Pirms labošanas pārbaudīt aktuālās Vercel
   projekta Domains norādes. Ja šim precīzajam hostam ir konfliktējoši
   A/AAAA/CNAME ieraksti, aizstāt tikai tos; neaiztikt wildcard, apex, www,
   pasta ierakstus vai nameserverus. Šajā darbā DNS ieraksti nav mainīti.
2. Pēc DNS izplatīšanās pārbaudīt HTTPS sertifikātu un to, ka pielāgotais
   domēns rāda tieši šo prelaunch lietotni, nevis tikai atbild ar HTTP 200:

   ```powershell
   vercel domains inspect kabinets.izipizi.lv --scope dzenisrolands-7290s-projects
   curl.exe -i https://kabinets.izipizi.lv/api/readiness
   ```

   Šajā posmā pareizā API atbilde ir HTTP 503 ar iepriekš minēto prelaunch JSON.
3. Pēc atsevišķas koda pārskatīšanas un apvienošanas `main` pieslēgt kabineta
   projekta GitHub repo, saglabājot Root Directory `apps/kabinets`. Šī README
   komitēšana pati neapvieno zarus vai neieslēdz automātisku izvietošanu.
4. `www` pāreju no Wix plānot atsevišķi pēc visas jaunās vietnes pārbaudes.
   Tirgus jaunā `/fransize` sadaļa un tās vietējās saites no šīs pārejas nav atkarīgas.

Publiskā lapa `/partneriem` atrodas **atsevišķajā `izipizi-web` repozitorijā**.
Tur `web/partneriem-status.json` noklusēti ir `cabinetReady:false`; kabineta
pieslēgšanās saite paliek paslēpta. Esošais e-pasta/tālruņa saziņas ceļš
darbojas bez formas vai izdomāta “nosūtīts” paziņojuma. Gatavības karodziņu
neieslēgt tikai tāpēc, ka šis prelaunch pamats ir uzbūvēts: vispirms vajadzīgs
pārskatīts datu/auth slānis un partneru izolācijas pārbaudes.

Tirgus sākumlapas/kājenes aicinājumus kontrolē būves mainīgais
`NEXT_PUBLIC_PARTNERS_PAGE_ENABLED`. Vietējās `/fransize` saites ir redzamas
pēc noklusējuma; skaidrs `false` tās paslēpj, bet nepiešķir vai neatņem konta
tiesības un neaizvieto servera backend pauzi.
Saites satur tikai statiskus UTM. Aicinājumi nav redzami grozā, apmaksā,
autorizācijas, admina, pārdevēja paneļa un privātās izsekošanas maršrutos.
DNS pāreja un pilnais finanšu kabinets nav aktivizēti. Jaunā tirgus pieteikumu
slāņa migrācijas/publicēšanas gatavība ir atsevišķa, kā aprakstīts iepriekš.

```powershell
npm run verify:partner-entry-ui --workspace apps/tirgus -- --build
# Papildus jaunās statiskās vietnes pārbaudei norādīt lokālo web/ mapi:
# --marketing-root "C:\private\izipizi-web\web"
```

Rīks izmanto tikai loopback serverus, fiktīvu tirgus konfigurāciju un
pārtvertus publiskos datus. Ar `--build` pārbūvē fiktīvu tirgu un kabinetu;
CI `--build-cabinet` izmanto jau izveidoto partners-preview tirgus būvi.
Tas neapliecina produkcijas domēna vai autorizētā kabineta gatavību.

## Vides mainīgie (tirgus)

Lietotne sagaida:

```
NEXT_PUBLIC_SUPABASE_URL
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
SUPABASE_SECRET_KEY
NEXT_PUBLIC_SITE_URL
```

Pilns saraksts: `apps/tirgus/.env.example`.

## Koda pārskatīšana

`.github/CODEOWNERS` nosaka sākotnējo visu failu īpašnieku
`@dzenisrolands-web`, tostarp skaidru atbildību par CI un datubāzes izmaiņām.
GitHub izmanto PR mērķa zarā esošo CODEOWNERS failu.

Fails pats par sevi nepadara apstiprinājumu obligātu. Lai to pieprasītu `main`
zaram, atsevišķi jākonfigurē branch protection vai ruleset ar prasītu PR
apstiprinājumu un code-owner review. Pašlaik zināmais īpašnieks ir vienīgais
kolaborators un nevar apstiprināt savus PR; neatkarīgai pārskatīšanai vispirms
jāpievieno vēl viens atbilstošs pārskatītājs ar rakstīšanas piekļuvi un jāatjaunina
CODEOWNERS. Šī konfigurācija pati nemaina piekļuves tiesības vai zaru aizsardzību.

## Deploy

Katrai lietotnei savs Vercel projekts.

**Svarīgi pēc pārejas uz monorepo:** esošajam tirgus Vercel projektam jāmaina
Root Directory no repo saknes uz `apps/tirgus`. Bez šīs izmaiņas būvējums
neizdosies, jo saknē vairs nav Next.js lietotnes.

Settings → General → Root Directory → `apps/tirgus`

Cron uzdevumi definēti `apps/tirgus/vercel.json`.

## Datubāze

Viens Supabase projekts. Migrācijas `supabase/migrations/`, izpildāmas
secīgi caur Supabase dashboard SQL editor.

### Pasūtījumu izsekošana: infrastruktūra un migrācijas izmēģinājums

**Stāvoklis pārbaudīts 2026-12-20:** PR #24 ir apvienots; instalators atbilst
produkcijas `orders.seller_ids` tipam `text[]`. Produkcijas tikai-lasīšanas
preflight atbildēja `ready: true`, `issues: []`. Izturēti 122 izolētie testi,
typecheck un mainīto failu lint. Tas **neapliecina** migrācijas izmēģinājumu,
rezerves kopijas atjaunošanu vai gatavību aktivizācijai. Produkcijas izsekošanas
migrācija šī darba ietvaros nav piemērota, un funkcija nav ieslēgta.

#### Atlikušie lokālās infrastruktūras priekšnosacījumi

- BIOS/UEFI jāieslēdz aparatūras virtualizācija (Intel VT-x / AMD-V).
  Pārbaudītajā datorā `VirtualizationFirmwareEnabled=false`; šo soli veic lietotājs,
  saglabājot darbu pirms nepieciešamās pārstartēšanas.
- Windows vidē jāieslēdz WSL un jāsagatavo WSL2 ar nepieciešamajiem Windows
  komponentiem. Pārbaudes laikā WSL bija izslēgts. Sistēmas komponentu uzstādīšanai
  var būt vajadzīgas administratora tiesības un pārstartēšana.
- Jāuzstāda un jāpalaiž Docker Desktop ar Linux konteineru/WSL2 atbalstu un
  Docker Compose v2. Pārbaudes laikā Docker/Podman nebija pieejams.
- Docker kontekstam jābūt lokālam: rīks pieņem tikai `npipe://` vai `unix://`
  galapunktu, nevis attālu Docker serveri. Sākotnējai PostgreSQL attēla lejupielādei
  vajadzīgs internets un pietiekama brīvā vieta.
- Shēmas eksportam vajadzīga autentificēta Supabase CLI piekļuve pārbaudītajam
  avota projektam; šajā darbā izmantota CLI versija `3.7.0`. CLI shēmas eksportam
  arī vajadzīgs Docker vai Podman. Atslēgas, paroles un shēmas eksportus nekomitēt.

Mākoņa testa vide ir alternatīva tikai pēc atsevišķas izmaksu un izolācijas
apstiprināšanas. Esošu rehearsal projektu ar datiem nedrīkst atiestatīt vai
pārrakstīt tikai tā nosaukuma dēļ.

#### Lokālās testa vides sagatavošana

Konfigurācija: `supabase/deployments/order-tracking/rehearsal/`.
Tā izmanto PostgreSQL 17.6 bez ārējā tīkla un publicētiem portiem; piekļuve DB
notiek tikai caur `docker exec`. Lokālo paroli ģenerē palīgrīks, nevis produkcijas
vides fails. Šī ir migrācijas DB vide, nevis pilna Supabase vai lietotnes E2E vide.

No repozitorija saknes:

```powershell
npm run tracking:sql:check --workspace apps/tirgus
npm run tracking:rehearsal:check --workspace apps/tirgus
npm run tracking:rehearsal --workspace apps/tirgus -- start
```

Gatavības pārbaude atgriež kodu `2`, ja Docker/Compose vai lokālais konteksts nav
pieejams. `start` izveido **tukšu bāzi**, nevis produkcijas shēmas kopiju.

Pēc neatkarīgas avota projekta identitātes pārbaudes eksportēt tikai tā
`public,auth` shēmas ar Supabase CLI `db dump --remote=... --schema public,auth --file ...`.
Neizmantot `--data-only` vai klientu datu kopiju. Eksportu glabāt privātā vietā
ārpus repozitorija un norādīt tā faktisko ceļu importa komandai:

```powershell
npm run tracking:rehearsal --workspace apps/tirgus -- restore "C:\private\tracking-schema-only.sql"
npm run tracking:rehearsal --workspace apps/tirgus -- preflight
```

Imports ir atomisks un atsakās pārrakstīt esošas `public`/`auth` tabulas.
Supabase pārvaldītās lomas, paplašinājumi un citas atkarības var prasīt papildu
lokālu pielāgošanu. Importa kļūda nozīmē, ka vide vēl nav gatava. Pēc importa
salīdzināt DB katalogu ar produkciju; tukšs bootstrap, veiksmīgs preflight vai no
nepilnīgas migrāciju vēstures izveidots Supabase zars nav shēmas atbilstības pierādījums.

Palīgrīks migrāciju **neinstalē**. Guardētie `install.sql`, `verify.sql` un
`rollback-empty.sql` atrodas `supabase/deployments/order-tracking/`.
Instalācijas/atcelšanas operatora kopijās jānorāda patiesi mērķa, rezerves kopijas,
shēmas izmēģinājuma un autorizācijas apliecinājumi. Izmēģinājumu izpildīt tikai
lokālajā DB: instalācija, verifikācija, kļūdu atomiskums un tukšas instalācijas
atcelšana. Nepalaist visu vēsturisko migrāciju kopu akli: daļa shēmas agrāk
mainīta manuāli, un failu vēsture var būt nepilnīga.

```powershell
npm run tracking:rehearsal --workspace apps/tirgus -- stop
```

`stop` saglabā lokālo datu sējumu; tas nav atiestatīšanas vai dzēšanas rīks.

#### Finanšu, pasūtījumu un paziņojumu izolētā pārbaude

Pārbaudes var palaist arī bez Docker un Supabase testa projekta:

```powershell
npm run verify:orders --workspace apps/tirgus
```

Komanda apvieno finanšu regresijas, izsekošanas testus un savienotu
pasūtījuma/paziņojumu scenāriju. Tiek izmantota tikai sintētiska PGlite datubāze,
fiktīva konfigurācija un aizvietoti e-pasta, push un SMS sūtītāji. Negaidītiem
`fetch` pieprasījumiem vajadzīga skaidri definēta testa atbilde; produkcijas
pieejas dati netiek ielādēti no `.env` failiem. Netiek veikts īsts maksājums,
Supabase migrācija vai paziņojumu nosūtīšana.

Savienotie scenāriji pārbauda dažādas PVN likmes un variantus, finanšu summu
saglabāšanos no pasūtījuma līdz saņemšanai, vairāku ražotāju daļēju gatavību,
PIN redzamību, saņēmējus, atgādinājumu deduplikāciju, atkārtotus mēģinājumus un
manuālas pārskatīšanas gadījumus. Apmaksa tiek simulēta datubāzē, nevis veikta
bankā. Pakalpojuma pieņemšana testā nav pierādījums reālai piegādei vai saņemšanai.

Rezultātu JSON: `apps/tirgus/test-results/order-verification/results.json`;
tas ir ignorēts testa artefakts, nevis apliecinājums produkcijas gatavībai.
Atsevišķi finanšu testi: `npm run test:finance --workspace apps/tirgus`.
Statistikas privātie dati tiek ielādēti tikai caur `/api/admin/statistics`,
serverī pārbaudot Bearer sesiju un `app_metadata.is_super_admin`.

Admina rēķinu vēsture un detaļas izmanto tikai lasīšanas API
`/api/admin/invoices` un `/api/admin/invoices/[id]` ar to pašu verificēta
superadmina pārbaudi. Šie API saglabā piekļuvi dokumentu vēsturiskajiem
momentuzņēmumiem arī pēc ražotāja dzēšanas, nepaplašinot ražotāju RLS tiesības.
Ielādes kļūda nav tukša vēsture; rēķinu saraksts nav atkarīgs no gatavības
pārbaudes panākumiem.

Vēsturisko preču/ražotāju atsauces pirms UUID vaicājumiem tiek validētas.
Nenosakāma PVN, ražotāja vai finanšu bilances gadījumā gatavības pārbaude rāda
manuālas pārskatīšanas iemeslu (nezināmas summas ir `null`, nevis izdomāta nulle),
un ģenerators bloķē attiecīgo pārdevēja periodu pirms rēķina numura vai dokumenta
izveides. Vēsture netiek pārrakstīta, un nezināmu PVN neaizstāj ar minētu 21%.
Šis lasīšanas labojums pats nepiešķir jaunas apmaksas statusu maiņas tiesības.

#### Neizrakstīto rēķinu pārskatīšana

`/admin/rekini/parskatisana?period=YYYY-MM-01` (vai mēneša 16. datums) rāda
noslēgta perioda neizrakstītos pārdevumus, pozīcijas un bloķēšanas iemeslus.
Superadmins var saglabāt pamatotus labojumus, pārbaudīt jauno priekšskatījumu,
apstiprināt **tikai izvēlēto pilno ražotāja grupu** vai noraidīt to ar iemeslu.
Apstiprināšana izveido `draft`, nevis nosūta rēķinu vai veic izmaksu.
“Noraidīti” saglabā grupas un atļauj atkārtotu atvēršanu; tas nedzēš pārdošanu,
neveic atmaksu un nenoraksta norēķinu saistības.

Labojumi glabājas atsevišķi no `orders.items` ar sākotnējo vērtību un pamatojumu.
Neto/komisija nav brīvi rediģējama, fiksētie monetārie momentuzņēmumi netiek
pārrakstīti. Cenu/daudzumu labojumiem vajadzīga saskaņa ar apmaksāto bruto,
piegādi un reģistrēto atlaidi. Trūkstošs PVN netiek minēts. Ja avota pozīcija
mainījusies, saglabātie labojumi jāizskata no jauna. Jau rēķinā izmantota
pasūtījuma labojumi ir bloķēti. Jauni pārdevumi periodā ar jau esošu rēķinu
prasa atsevišķu norēķinu korekciju, nevis otra tā paša perioda dokumenta izveidi.

GET/POST `/api/admin/invoice-reviews` izmanto serverī verificētu superadminu
un `private, no-store`. Pārskatīšanas tabulas/RPC nav pieejamas pārlūka lomām.
Avota versija un pārskatīšanas revīzija aizsargā pret novecojušiem lēmumiem;
numurēšana, galvene, visas pozīcijas un lēmuma audits ir viena DB transakcija.
Paziņošana notiek tikai pēc commit, ārpus finanšu transakcijas; šīs pārbaudes
neapliecina reālu push piegādi. Visi lēmumi un pirms/pēc labojumi paliek auditā.

Konservatīvs noteikums: **tiklīdz periodā saglabāts pārskatīšanas lēmums vai
labojumi, viss šis periods turpmāk ir manuāli apstiprināms pa ražotāju grupām**.
Gan cron, gan manuālā visa perioda ģenerēšana to izlaiž; arī DB trigeris bloķē
vecā koda tiešu ievietošanu pārskatītajā periodā. Nav automātiskas atgriešanās
cron režīmā pēc “Atvērt atkārtoti”.

Ieviešanas materiāli:
- `supabase/migrations/202612210001_invoice_reviews.sql` — jauna, transakcionāla
  migrācija; nedrīkst akli palaist visu repozitorija migrāciju vēsturi.
- `supabase/deployments/invoice-reviews/preflight.sql` — tikai SELECT DB katalogiem;
  pārbauda pamatshēmu, `service_role` piekļuvi un RPC esamību, nevis datu kvalitāti
  vai rezerves kopijas atjaunojamību.
- `npm run verify:orders --workspace apps/tirgus` ietver sintētiskas PGlite shēmas
  migrācijas, lomu, novecošanas, noraidījumu, dubultu pieprasījumu un rollback testus.
- Pēc `npm run verify:statistics-ui --workspace apps/tirgus` komanda
  `npm run verify:invoice-review-ui --workspace apps/tirgus` pārbauda lokālo
  fiktīvas admina sesijas UI 1440×1000 un 390×844 izmērā. Tā izmanto pārtvertus
  API, atsakās no `.env` failiem un nepieslēdzas produkcijai. Vajadzīgs lokāls
  Chrome vai instalēts Playwright Chromium; CI instalē atsevišķu Chromium.

**Atsevišķs publicēšanas slieksnis:** pirms izvietošanas vajadzīgs aktuāls
rezerves kopijas/atjaunošanas apliecinājums, migrācijas izmēģinājums uz saderīgas
shēmas kopijas un operatora atļauja. PGlite ar sintētisku shēmu nav šis apliecinājums.
Vispirms pārbaudīt preflight un pēc atļaujas palaist tikai šo migrāciju, tad pārbaudīt
jauno tabulu/RPC tiesības un izvietot lietotni. Ja migrācija nav pieejama, jaunais
kods aptur gatavības pārbaudi un ģenerēšanu, nevis atgriežas nedrošā vecajā ceļā.
Publikācijas/cron logu saskaņot, lai nepaliktu nepamanīta ģenerēšanas pauze.
Pēc izvietošanas pārbaudīt autorizēto UI ar kontrolētu testa scenāriju; reālu
grupu apstiprināšana/noraidīšana ir atsevišķs operatora finanšu lēmums.
Atcelšanā saglabāt tabulas, auditu un DB aizsardzības trigeri; neizdzēst vēsturi
un ar vecā koda izvietošanu nemēģināt apiet noraidījumus.

Lapas `/admin/statistika` sākotnējais HTML/RSC ir tikai tukšs ielādes apvalks;
pārlūka pāradresācija viena pati nav datu piekļuves aizsardzība.
`npm run verify:statistics-ui --workspace apps/tirgus` būvē lietotni ar fiktīvu
konfigurāciju un uz pagaidu lokāla servera pārbauda HTML, RSC un anonīmā API
atbildes. Komanda atsakās darboties, ja checkout satur īstus `.env` failus;
vajadzīgs tīrs izolēts checkout. Tā neveic pieprasījumus produkcijai.
GitHub Actions definīcija `.github/workflows/order-verification.yml` palaiž šīs
pārbaudes attiecīgos PR, izmaiņām `main` vai manuāli. Tā neizmanto produkcijas
atslēgas, neprasa repozitorija secrets un neveic izvietošanu vai DB aktivizāciju.

Atgādinājumu SQL labojums ir atsevišķā migrācijā
`supabase/migrations/202612200001_order_tracking_reminders.sql`; sākotnējā
izsekošanas migrācija netiek pārrakstīta. `tracking-deploy-v3` instalators
vienā transakcijā iekļauj abus avotus un verificē gala funkciju definīcijas.
Tas ir pirmās instalācijas komplekts: esošas instalācijas atjauninājumam vajag
atsevišķi pārskatītu pāreju, un pirmās instalācijas skriptu atkārtoti nepalaist.

#### Pirms produkcijas aktivizācijas

- Pārbaudīt aktuālu rezerves kopiju un tās atjaunošanas iespēju atsevišķā vidē;
  shēmas eksports viens pats nav pilna datu rezerves kopija.
- Pabeigt īstās shēmas kopijas migrācijas izmēģinājumu un kontrolētu pilnu
  pasūtījuma scenāriju, arī vairāku ražotāju daļēju gatavību un PIN redzamību.
- E-pastus, SMS, push un atgādinājumus pārbaudīt ar saskaņotiem testa kontaktiem,
  pakalpojumu konfigurāciju un izmaksu robežām. Testa pasūtījumiem pašreizējais
  sūtītājs īpaši atļauj tikai e-pastus uz atļauto saņēmēju sarakstu; SMS/push
  izlaišana nav šo kanālu darbības apliecinājums. Pārbaudīt cron autorizāciju
  (`CRON_SECRET`), kļūdu rindu un gaidošos paziņojumus pirms sūtīšanas ieslēgšanas.
- Atsevišķi apstiprināt produkcijas migrāciju un Vercel konfigurācijas pāreju.
  Vajadzīgs stabils `ORDER_TRACKING_SECRET` (vismaz 32 rakstzīmes), pareizs HTTPS
  `NEXT_PUBLIC_SITE_URL` un pēc instalācijas `ORDER_TRACKING_SCHEMA_READY=true`.
  Jaunu pasūtījumu uzņemšanu (`ORDER_TRACKING_ENABLED`) un paziņojumus
  (`ORDER_TRACKING_NOTIFICATIONS_ENABLED`) ieslēgt atsevišķi pēc pārbaudēm;
  konfigurācijas maiņām var būt vajadzīga pārizvietošana.
- Apturot jaunu pasūtījumu uzņemšanu, jau izsekotajiem saglabāt shēmu,
  `ORDER_TRACKING_SCHEMA_READY=true` un to pašu parakstīšanas atslēgu.
  Pēc izsekošanas vēstures rašanās destruktīvu rollback neizmantot.
