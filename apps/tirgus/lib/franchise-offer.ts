import { openLockers, publicLockers } from "./locker-policy";

/** Copy supplied in izipizi-fransize-warp.zip. This is an offer, not an income report. */
export const FRANCHISE_OFFER = {
  hero: {
    eyebrow: "Pārtikas pakomāta franšīze",
    titleLead: "Pārtikas pakomāta",
    titleStrong: "franšīze",
    description: "Zemnieks izaudzē, maiznieks izcep, pakomāts atved tuvāk mājām. Kļūsti par IziPizi partneri: palīdzi vietējam ēdienam nonākt uz vēl vienas ģimenes galda un saņem daļu no pakomāta apgrozījuma.",
  },
  home: {
    description: "Zemnieks izaudzē, maiznieks izcep, pakomāts atved tuvāk mājām. Atver pārtikas pakomātu savā pilsētā vai iegādājies daļu esošā.",
    action: "Nāc pulkā!",
    hint: "Uzzini par pakomāta franšīzi",
  },
  agreement: { duration: "10 gadi", durationLabel: "līguma termiņš", payoutFrequency: "2× gadā", payoutLabel: "izmaksa partneriem" },
  models: {
    headingLead: "Divi ceļi,",
    headingStrong: "kā pievienoties",
    description: "Partneris saņem daļu no pakomāta neto apgrozījuma 10 gadus. Izvēlies, cik lielu daļu gribi.",
    items: [
      { title: "Viss pakomāts", amount: "20 000 €", tax: "+ PVN", description: "Tev 50 % no pakomāta neto apgrozījuma. Jauna vieta tavā pilsētā vai kāda no brīvajām." },
      { title: "Daļa pakomātā", amount: "no 400 €", tax: "+ PVN", description: "Par katriem 400 € + PVN saņem 1 % no pakomāta neto apgrozījuma. Daļas vari izvēlēties arī vairākos pakomātos un tā izlīdzināt risku." },
    ],
  },
  responsibilities: {
    headingLead: "Tu pazīsti savu pilsētu,",
    headingStrong: "mēs to savienosim ar vienotu tīklu.",
    yours: [
      "Finansējums visam pakomātam vai tā daļai",
      "Vieta jaunam pakomātam un tās noma. Tirgos un pie ražotājiem tā bieži ir bez maksas",
      "Ieteikums vietējiem zemniekiem, maizniekiem un kafejnīcām, kam būtu ko sūtīt",
    ],
    ours: [
      "Uzbūvējam un uzturam pakomātu, maksājam par elektrību",
      "Vedam sūtījumus 7 dienas nedēļā, +2…+6 °C un −18 °C",
      "Piesaistām sūtītājus un rūpējamies par mārketingu",
      "Nodrošinām lietotni, maksājumus un partneru kabinetu ar atskaitēm",
    ],
  },
  earnings: {
    headingLead: "Pelni ar katru sūtījumu,",
    headingStrong: "kas nonāk uz galda",
    items: [
      { amount: "1,65 €", tax: "+ PVN", description: "par sūtījumu, ko nodod un izņem tavā pakomātā" },
      { amount: "1,00 €", tax: "+ PVN", description: "par sūtījumu, kas no tava pakomāta dodas uz citu vai atbrauc pie tevis" },
      { amount: "40 €", tax: "+ PVN mēnesī", description: "par katru izīrētu palešu vietu tava pakomāta noliktavā" },
    ],
    note: "Partnera daļa, ja tev pieder viss pakomāts ar 50 % daļu, pēc 2027. gada plānotajām cenām. Ar mazāku daļu ienākumi ir proporcionāli mazāki. Kopējie ienākumi atkarīgi no sūtījumu skaita un vietas, tāpēc tos negarantējam.",
  },
  availabilityNotice: "Pieejamās partneru daļas un īpašā piedāvājuma atlikumu precizēsim individuāli. Šis saraksts nav tiešsaistes rezervāciju vai brīvo daļu atlikumu pārskats.",
  newLocation: {
    title: "Tava pilsēta vēl bez pakomāta?",
    description: "Piedāvā vietu, un izvērtēsim to kopā. Vislabāk der tirgus, veikals vai vieta pie ražotāja, kurš pats sūtīs.",
    requirements: ["3 × 2,5 m platība", "230 V elektrības pieslēgums", "Piekļuve 24/7 un vieta, kur uz mirkli apstāties ar auto"],
  },
  steps: [
    { title: "Iepazīstamies", description: "Pastāsti par sevi, savu vietu un interesi." },
    { title: "Parādām skaitļus", description: "Aizpildi anketu, parakstām konfidencialitātes līgumu, un tu saņem pakomātu datus un prognozi." },
    { title: "Slēdzam līgumu", description: "Franšīzes līgums uz 10 gadiem." },
    { title: "Pakomāts strādā", description: "Jaunu pakomātu atveram 1–3 mēnešos. Rezultātus redzi partneru kabinetā." },
  ],
  contact: {
    headingLead: "No savējiem,",
    headingStrong: "savējiem!",
    description: "Atstāj savu kontaktu, un es tev piezvanīšu.",
    name: "Rolands Dzenis", phone: "+371 20031552", phoneHref: "tel:+37120031552", email: "birojs@izipizi.lv",
  },
  legal: "Pakomāts paliek IziPizi īpašumā. Partneris iegādājas tiesības uz daļu no tā neto apgrozījuma līguma termiņā. Šī informācija nav garantija par ienākumiem. Precīzi nosacījumi ir franšīzes līgumā.",
  portalNotice: "Piedāvājumā aprakstīta sadarbība un tās plānotās iespējas. Šajā tirgus kabinetā pašlaik pieejams pieteikums un tā statuss; līgumi, faktiskie ieņēmumi, daļu uzskaite un izmaksas vēl nav pieslēgti.",
} as const;

export const FRANCHISE_ASSETS = {
  whiteLogo: "/images/franchise/izipizi-logo-balts.png",
  blueLogo: "/images/franchise/izipizi-logo-zils.png",
  marupe: "/images/franchise/pakomats-marupe.webp",
  rolands: "/images/franchise/rolands-pakomats.webp",
  neste: "/images/franchise/pakomats-neste.webp",
} as const;

export const franchiseOfferCounts = {
  open: openLockers.length,
  upcoming: publicLockers.filter(locker => locker.coming_soon).length,
};

export const franchiseOfferLocations = ["kekava", "tinuzi", "iukstes", "brivibas", "salaspils", "agenskalna"]
  .flatMap(id => {
    const locker = publicLockers.find(item => item.id === id);
    return locker ? [{ id, name: locker.name, city: locker.city, comingSoon: Boolean(locker.coming_soon),
      address: locker.coming_soon ? "Precīzu atrašanās vietu publicēsim pirms atvēršanas." : locker.address }] : [];
  });
