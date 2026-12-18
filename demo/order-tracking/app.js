"use strict";

const HOUR = 3_600_000;
const labels = {
  awaiting_confirmation: "Gaida ražotāja apstiprinājumu",
  preparing: "Tiek gatavots",
  handed_over: "Nodots piegādei",
  ready: "Gatavs saņemšanai",
  collected: "Saņemts",
  cancelled: "Atcelts",
};
const places = {
  brivibas: ["Brīvības iela 253", "Brīvības iela 253 / NESTE", "Rīga", "24/7"],
  agenskalna: ["Āgenskalna tirgus", "Nometņu iela 64 / Tirgus", "Rīga", "24/7"],
  ikskile: ["Ikšķile", "Daugavas iela 63 / Labumu bode", "Ikšķile", "10:00–20:00"],
};
const clockFormat = new Intl.DateTimeFormat("lv-LV", {
  timeZone: "Europe/Riga", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
});
const state = { scenario: "partial", baseline: Date.now(), clock: Date.now(), manualStage: "awaiting", manualCode: "" };
const DEMO_SELLER_PREFIX = "DEMO · ";

const scenarios = {
  awaiting: {
    title: "1. Apmaksāts, ražotāji vēl neapstiprina",
    payment: "paid",
    shipments: () => [
      shipment("Pļavas Vistas", "awaiting_confirmation", "brivibas", [["Lauku olas, 10 gab.", 2]]),
      shipment("Cake Break", "awaiting_confirmation", "brivibas", [["Piparkūku mīkla ar medu, 400 g", 1]]),
      shipment("WILD’N’FREE", "awaiting_confirmation", "brivibas", [["Brieža gaļas velingtons", 1]]),
    ],
  },
  confirmed: {
    title: "2. Ražotāji apstiprinājuši, solītie laiki redzami",
    payment: "paid",
    shipments: () => [
      shipment("Pļavas Vistas", "preparing", "brivibas", [["Lauku olas, 10 gab.", 2]], { confirmed: -2, promised: 20 }),
      shipment("Cake Break", "preparing", "brivibas", [["Piparkūku mīkla ar medu, 400 g", 1]], { confirmed: -1, promised: 30 }),
      shipment("WILD’N’FREE", "preparing", "brivibas", [["Brieža gaļas velingtons", 1]], { confirmed: -1, promised: 44, verified: false }),
    ],
  },
  partial: {
    title: "3. Daļēji gatavs: 2 no 3 daļām jau pakomātā",
    payment: "paid",
    shipments: () => [
      shipment("Pļavas Vistas", "ready", "brivibas", [["Lauku olas, 10 gab.", 2]], { confirmed: -9, promised: -2, ready: -1, collectBy: 42, pin: "482615" }),
      shipment("Cake Break", "ready", "brivibas", [["Piparkūku mīkla ar medu, 400 g", 1]], { confirmed: -8, promised: -1, ready: -0.5, collectBy: 30, pin: "703184" }),
      shipment("WILD’N’FREE", "handed_over", "brivibas", [["Brieža gaļas velingtons", 1]], { confirmed: -8, promised: 18, handed: -1, verified: false }),
    ],
  },
  ready: {
    title: "4. Viss atlikušais ir pakomātā",
    payment: "paid",
    shipments: () => [
      shipment("Pļavas Vistas", "ready", "brivibas", [["Lauku olas, 10 gab.", 2]], { confirmed: -12, promised: -6, ready: -5, collectBy: 31, pin: "482615" }),
      shipment("Cake Break", "ready", "brivibas", [["Piparkūku mīkla ar medu, 400 g", 1]], { confirmed: -11, promised: -5, ready: -3, collectBy: 28, pin: "703184" }),
      shipment("WILD’N’FREE", "ready", "brivibas", [["Brieža gaļas velingtons", 1]], { confirmed: -11, promised: -2, ready: -1, collectBy: 38, pin: "291047" }),
    ],
  },
  delayed: {
    title: "5. Solījums kavējas",
    payment: "paid",
    shipments: () => [
      shipment("Pļavas Vistas", "ready", "agenskalna", [["Lauku olas, 10 gab.", 2]], { confirmed: -30, promised: -26, ready: -24, collectBy: 3, pin: "194856" }),
      shipment("WILD’N’FREE", "preparing", "agenskalna", [["Brieža gaļas velingtons", 1]], { confirmed: -29, promised: -3, issue: "Ražotājs norādīja: sūtījums kavējas aukstuma ķēdes pārbaudes dēļ. Gaidām jaunu laiku." }),
    ],
  },
  expired: {
    title: "6. Saņemšanas termiņš beidzies",
    payment: "paid",
    shipments: () => [
      shipment("Pļavas Vistas", "ready", "ikskile", [["Lauku olas, 10 gab.", 2]], { confirmed: -78, promised: -74, ready: -72, collectBy: -1, pin: "560213" }),
    ],
  },
  courier: {
    title: "7. Piegāde uz adresi",
    payment: "paid",
    shipments: () => [
      shipment("Bujums", "collected", "address", [["Mežacūkas gaļas konservi", 3]], { confirmed: -52, promised: -30, ready: -28, collected: -28, method: "courier" }),
    ],
  },
  complete: {
    title: "8. Viss saņemts",
    payment: "paid",
    shipments: () => [
      shipment("Pļavas Vistas", "collected", "brivibas", [["Lauku olas, 10 gab.", 2]], { confirmed: -72, promised: -50, ready: -48, collected: -45 }),
      shipment("Cake Break", "collected", "brivibas", [["Piparkūku mīkla ar medu, 400 g", 1]], { confirmed: -70, promised: -49, ready: -47, collected: -44 }),
    ],
  },
  awaitingPayment: {
    title: "9. Gaida apmaksu",
    payment: "awaiting",
    shipments: () => [
      shipment("Pļavas Vistas", "awaiting_confirmation", "brivibas", [["Lauku olas, 10 gab.", 2]]),
    ],
  },
  split: {
    title: "10. Viena ražotāja daļa divos iepakojumos",
    payment: "paid",
    shipments: () => [
      shipment("Pļavas Vistas · iepakojums 1", "ready", "brivibas", [["Lauku olas, 10 gab.", 1]], { confirmed: -6, promised: -1, ready: -0.5, collectBy: 24, pin: "162540" }),
      shipment("Pļavas Vistas · iepakojums 2", "preparing", "brivibas", [["Lauku olas, 10 gab.", 1]], { confirmed: -6, promised: 16 }),
    ],
  },
  cancelled: {
    title: "11. Viena daļa atcelta, pārējā gatava",
    payment: "paid",
    shipments: () => [
      shipment("Pļavas Vistas", "ready", "brivibas", [["Lauku olas, 10 gab.", 2]], { confirmed: -8, promised: -2, ready: -1, collectBy: 30, pin: "126340" }),
      shipment("Cake Break", "cancelled", "brivibas", [["Piparkūku mīkla ar medu, 400 g", 1]], { issue: "Šī daļa atcelta. Par finanšu noregulējumu sazinies ar administratoru; šeit nav apstiprināta automātiska atmaksa." }),
    ],
  },
  offline: {
    title: "12. Neizdevās atjaunot — saglabājas pēdējie dati",
    payment: "paid",
    notice: "Statusu neizdevās atjaunot. Redzi pēdējo veiksmīgi saņemto informāciju.",
    shipments: () => scenarios.partial.shipments(),
  },
  product: {
    title: "13. Publiskā produkta kartīte ar vidējo laiku",
    view: "product", average: true,
  },
  productNoHistory: {
    title: "14. Produkta kartīte bez fiksētas piegādes vēstures",
    view: "product", average: false,
  },
  email: {
    title: "15. Pircēja e-pasts ar statusa saiti",
    view: "email",
  },
  invalidLink: {
    title: "16. Nederīga vai beigusies privātā saite",
    view: "error",
  },
  manualCode: {
    title: "17. Manuālais kods: ražotājs → superadmins → saņēmējs",
    view: "manual",
  },
};

function shipment(seller, status, destination, items, extra = {}) {
  return { seller: `${DEMO_SELLER_PREFIX}${seller}`, status, destination, items, method: "locker", verified: true, ...extra };
}
function at(hours) { return typeof hours === "number" ? state.baseline + hours * HOUR : null; }
function format(value) { return value ? clockFormat.format(new Date(value)) : "Vēl nav norādīts"; }
function html(value) {
  return String(value).replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}
function normalize(raw) {
  const place = raw.destination === "address"
    ? ["Piegāde uz adresi", "Demo iela 1", "Rīga", ""]
    : places[raw.destination];
  return {
    ...raw, place,
    confirmedAt: at(raw.confirmed), promisedAt: at(raw.promised), handedAt: at(raw.handed),
    readyAt: at(raw.ready), collectedAt: at(raw.collected), collectBy: at(raw.collectBy),
  };
}
function summarize(shipments) {
  const active = shipments.filter(s => !["cancelled", "collected"].includes(s.status));
  const ready = active.filter(s => s.status === "ready" && s.collectBy && s.collectBy > state.clock);
  const expired = active.filter(s => s.status === "ready" && s.collectBy && s.collectBy <= state.clock);
  const overdue = active.filter(s => s.status !== "ready" && s.promisedAt && s.promisedAt < state.clock);
  const deadlines = ready.map(s => s.collectBy).sort((a, b) => a - b);
  return {
    active: active.length, ready: ready.length, waiting: active.length - ready.length,
    collected: shipments.filter(s => s.status === "collected").length,
    cancelled: shipments.filter(s => s.status === "cancelled").length,
    expired: expired.length, overdue: overdue.length, earliest: deadlines[0] ?? null,
  };
}
function card(s) {
  const expired = s.status === "ready" && s.collectBy && s.collectBy <= state.clock;
  const label = expired ? "Saņemšanas termiņš beidzies — sazinies ar atbalstu"
    : s.method !== "locker" && s.status === "collected" ? "Piegādāts uz adresi" : labels[s.status];
  const [name, address, city, hours] = s.place;
  const query = encodeURIComponent([address, city].filter(Boolean).join(", "));
  return `<article class="card ${s.status}">
    <h2>${html(s.seller)}</h2>
    <p class="state ${expired ? "bad" : ""}">${html(label)}</p>
    <ul>${s.items.map(([title, quantity]) => `<li>${html(title)} × ${quantity}</li>`).join("")}</ul>
    <p class="place">${html(name)}</p>
    <p class="muted">${html(address)} ${html(city)}</p>
    ${hours ? `<p class="small">Darba laiks: ${html(hours)}</p>` : ""}
    <a href="https://www.google.com/maps/search/?api=1&query=${query}" target="_blank" rel="noopener noreferrer">Atvērt kartē</a>
    <dl>
      <dt>Apstiprināts:</dt><dd>${format(s.confirmedAt)}</dd>
      <dt>Solīts gatavs:</dt><dd>${format(s.promisedAt)}</dd>
      ${s.handedAt ? `<dt>Nodots piegādei:</dt><dd>${format(s.handedAt)}</dd>` : ""}
      ${s.readyAt ? `<dt>Faktiski piegādāts:</dt><dd>${format(s.readyAt)}</dd>` : ""}
    </dl>
    ${s.promisedAt && !s.verified ? '<p class="estimate">Ražotāja aplēse — vēl jāapstiprina loģistikai.</p>' : ""}
    ${s.status === "ready" ? `<div class="collect">
      <p><strong>Saņem līdz ${format(s.collectBy)}</strong></p>
      ${s.pin && !expired ? `<p class="pin">PIN: ${html(s.pin)}</p>` : "<p>PIN nav pieejams vai saņemšanas termiņš beidzies. Sazinies ar atbalstu.</p>"}
      <p class="small">Kodu manuāli piešķīra superadmins. Saņēmējam tas redzams pēc ievietošanas apstiprinājuma.</p>
    </div>` : ""}
    ${s.issue ? `<p role="status" class="issue">${html(s.issue)}</p>` : ""}
    <p class="small">Visi laiki norādīti pēc Rīgas laika.</p>
  </article>`;
}
function render() {
  const scenario = scenarios[state.scenario];
  const extra = document.getElementById("extra-preview");
  const isOrder = !scenario.view;
  document.getElementById("page-title").textContent = scenario.view === "product" ? "Ražotāja produkti"
    : scenario.view === "email" ? "Pasūtījuma e-pasta piemērs"
    : scenario.view === "manual" ? "Manuālā pakomāta koda plūsma" : "Tavs pasūtījums";
  document.querySelector(".privacy").hidden = !isOrder && scenario.view !== "error";
  document.getElementById("order-number").hidden = !isOrder && scenario.view !== "error";
  document.getElementById("summary").hidden = !isOrder;
  document.getElementById("shipments").hidden = !isOrder;
  document.getElementById("reset-clock").hidden = !isOrder;
  document.getElementById("updated").hidden = !isOrder;
  extra.hidden = isOrder;
  const notice = document.getElementById("notice");
  notice.hidden = true;
  if (!isOrder) {
    extra.innerHTML = scenario.view === "product" ? productPreview(scenario.average)
      : scenario.view === "email" ? emailPreview()
      : scenario.view === "manual" ? manualCodePreview()
      : `<div class="notice"><strong>Saite ir nederīga, atsaukta vai beigusies.</strong><p>Vari pieprasīt jaunu statusa saiti uz pirkumā norādīto e-pastu vai pieslēgties savam kontam.</p><button data-demo-action="renew">Nosūtīt jaunu saiti uz pirkuma e-pastu</button></div>`;
    document.getElementById("order-number").textContent = "DEMO-PRIVATA-SAITE";
    return;
  }
  const shipments = scenario.shipments().map(normalize);
  const summary = summarize(shipments);
  document.getElementById("order-number").textContent = `DEMO-${state.scenario.toUpperCase()}`;
  notice.hidden = !scenario.notice && scenario.payment === "paid";
  notice.textContent = scenario.notice ?? (scenario.payment === "paid" ? "" : "Pasūtījums gaida apmaksu vai maksājuma pārbaudi. Fiziskā izpilde vēl nav sākta.");
  const headline = summary.active === 0 ? summary.collected > 0 ? "Pasūtījums ir pabeigts" : "Pasūtījums atcelts"
    : `${summary.ready} no ${summary.active} atlikušajām daļām gatavas saņemšanai`;
  document.getElementById("summary").innerHTML = `
    <p>${scenario.payment === "paid" ? "Apmaksāts" : "Gaida apmaksu vai maksājuma pārbaudi"}</p>
    <p class="headline">${headline}</p>
    <p>Saņemtas: ${summary.collected} · Atceltas: ${summary.cancelled}</p>
    ${summary.overdue ? '<p class="warn">Daļai pasūtījuma solītais laiks ir pagājis. Gaidām precizējumu.</p>' : ""}
    ${summary.expired ? '<p class="danger">Daļai pasūtījuma saņemšanas termiņš ir beidzies. Pirms braukšanas sazinies ar atbalstu.</p>' : ""}
    ${summary.earliest && summary.waiting ? `<p class="warn">Vari saņemt gatavās daļas jau tagad. Gaidot pārējās, nepalaid garām pirmo saņemšanas termiņu: ${format(summary.earliest)}.</p>` : ""}`;
  document.getElementById("shipments").innerHTML = shipments.map(card).join("");
  document.getElementById("updated").textContent = `Demo laiks: ${format(state.clock)}`;
}
function productPreview(average) {
  return `<article class="product-card">
    <div class="product-art" aria-label="Produkta demonstrācijas ilustrācija"><span>Lauku olas</span><small>10 gab.</small></div>
    <div class="product-body"><h2>Lauku olas, 10 gab.</h2><p class="muted">DEMO · Pļavas Vistas</p><p class="small">no Ogres novada</p>
      ${average ? `<div class="average"><p><strong>Vēsturiskais vidējais laiks kopš apmaksas</strong></p>
        <p>Apstiprināts: 2,5 h</p><p>Gatavs saņemšanai: 26,5 h</p><p>Nav piegādes laika garantija.</p></div>` : ""}
      <p class="price">4,90 € <small>/ paka</small></p><button class="primary" data-demo-action="cart">Grozā</button>
    </div></article>
    <p class="demo-explainer">Šis ir izdomāts kartītes piemērs. ${average ? "Vidējais laiks redzams bez pasūtījumu skaita." : "Ja nav fiksētas derīgas vēstures, vidējā laika bloks vispār netiek rādīts."}</p>`;
}
function emailPreview() {
  return `<article class="email-card"><div class="email-meta"><p><strong>Kam:</strong> demo-pircejs@example.invalid</p>
    <p><strong>Temats:</strong> Pasūtījuma daļa ir klienta pakomātā — DEMO-PARTIAL</p></div>
    <div class="email-brand">tirgus.izipizi.lv</div><div class="email-body">
    <h2>Pasūtījuma daļa ir klienta pakomātā</h2><p>DEMO-PARTIAL · DEMO · Pļavas Vistas</p>
    <p>Saņemšanas pakomāts: Brīvības iela 253, Rīga.</p><p>Saņem līdz ${format(at(30))} (Rīgas laiks). Gaidot citas daļas, nepalaid garām šo termiņu.</p>
    <a class="email-cta" href="?scenario=partial">Atvērt pasūtījuma statusu</a>
    <p class="small">Demo poga atver izdomātu pasūtījumu šajā pašā demonstrācijas vietnē. E-pasts netiek sūtīts.</p>
    </div></article>`;
}
function manualCodePreview() {
  const confirmed = state.manualStage !== "awaiting";
  const assigned = state.manualStage === "assigned" || state.manualStage === "ready";
  const ready = state.manualStage === "ready";
  return `<p class="demo-explainer">Šeit vienlaikus redzi trīs atsevišķu lomu demonstrācijas skatus. Īstā rezervācija jāveic ārpus šīs sistēmas. Pamēģini apstiprināt piegādi, manuāli ievadīt izdomātu kodu un tikai tad apstiprināt ievietošanu.</p>
    <div class="role-grid">
      <article class="role-card"><h2>1. Ražotāja skats</h2><p>Lauku olas × 2 · Brīvības iela 253, Rīga</p>
        ${!confirmed ? `<button class="primary" data-demo-action="manual_confirm">Apstiprināt piegādi</button>`
          : `<p class="role-status">${ready ? "Ievietots klienta pakomātā" : "Piegāde apstiprināta"}</p>`}
        ${assigned ? `<div class="role-code"><p>Superadmina piešķirtais pakomāta kods:</p><p class="pin" id="merchant-code">${html(state.manualCode)}</p>
          <p class="small">${ready ? "Ievietošana apstiprināta." : "Saņēmējs kodu vēl neredz."}</p></div>`
          : `<p>${confirmed ? "Gaida superadmina manuāli ievadīto kodu." : "Vispirms jāapstiprina pasūtījuma daļas piegāde."}</p>`}
        <button data-demo-action="manual_deposit" ${state.manualStage !== "assigned" ? "disabled" : ""}>Apstiprināt ievietošanu klienta pakomātā</button>
      </article>
      <article class="role-card"><h2>2. Superadmina skats</h2>
        <p>Veic īsto rezervāciju pakomātu sistēmā un šeit ievadi iegūto kodu.</p>
        <label for="manual-code-input">Tikai izdomāts demo kods</label>
        <input id="manual-code-input" placeholder="DEMO-4826" maxlength="25" autocomplete="off" ${state.manualStage !== "confirmed" ? "disabled" : ""}>
        <button class="primary" data-demo-action="manual_save" ${state.manualStage !== "confirmed" ? "disabled" : ""}>Saglabāt kodu ražotājam</button>
        <p class="small">${!confirmed ? "Pieejams pēc ražotāja apstiprinājuma." : assigned ? "Kods piešķirts. Tas pats par sevi nenozīmē ievietošanu." : "Kods tiks parādīts tikai šī sūtījuma ražotājam."}</p>
      </article>
      <article class="role-card" id="recipient-demo"><h2>3. Saņēmēja skats</h2><p>Lauku olas × 2 · Brīvības iela 253, Rīga</p>
        <p class="role-status">${ready ? "Gatavs saņemšanai" : confirmed ? "Tiek gatavots" : "Gaida ražotāja apstiprinājumu"}</p>
        ${ready ? `<div class="collect"><p>Saņem līdz ${format(at(30))}</p><p class="pin">${html(state.manualCode)}</p></div>`
          : `<p class="small">Pakomāta kods vēl nav pieejams. To redzēsi pēc faktiskās ievietošanas apstiprinājuma.</p>`}
      </article>
    </div><button class="manual-reset" data-demo-action="manual_reset">Sākt plūsmu no jauna</button>`;
}
function init() {
  const select = document.getElementById("scenario");
  for (const [id, item] of Object.entries(scenarios)) select.add(new Option(item.title, id));
  const requested = new URLSearchParams(location.search).get("scenario");
  if (requested && Object.hasOwn(scenarios, requested)) state.scenario = requested;
  select.value = state.scenario;
  select.addEventListener("change", () => {
    state.scenario = select.value;
    state.baseline = state.clock = Date.now();
    state.manualStage = "awaiting"; state.manualCode = "";
    history.replaceState(null, "", `?scenario=${encodeURIComponent(state.scenario)}`);
    render();
  });
  document.getElementById("refresh").addEventListener("click", () => { state.clock = Date.now(); render(); });
  document.getElementById("reset-clock").addEventListener("click", () => { state.baseline = state.clock = Date.now(); render(); });
  document.getElementById("help").addEventListener("click", () => {
    alert("Šī ir demonstrācija. Reālajā pircēja skatā šeit būs saziņa ar atbalstu. Neviens ziņojums netika nosūtīts.");
  });
  document.getElementById("extra-preview").addEventListener("click", event => {
    const action = event.target.closest("[data-demo-action]")?.dataset.demoAction;
    if (action === "manual_confirm" && state.manualStage === "awaiting") {
      state.manualStage = "confirmed"; render(); return;
    }
    if (action === "manual_save" && state.manualStage === "confirmed") {
      const code = document.getElementById("manual-code-input").value.trim();
      if (!/^DEMO-[A-Za-z0-9-]{4,20}$/.test(code)) {
        alert("Izmanto tikai izdomātu demo kodu, piemēram, DEMO-4826. Īsti rezervāciju kodi šeit nav jāievada."); return;
      }
      state.manualCode = code; state.manualStage = "assigned"; render(); return;
    }
    if (action === "manual_deposit" && state.manualStage === "assigned") {
      state.manualStage = "ready"; render(); return;
    }
    if (action === "manual_reset") {
      state.manualStage = "awaiting"; state.manualCode = ""; render(); return;
    }
    if (action) alert("DEMO: darbība tikai ilustrē pircēja skatu. Nekas netika pievienots, apmaksāts vai nosūtīts.");
  });
  setInterval(() => { state.clock = Date.now(); if (!scenarios[state.scenario].view) render(); }, 30_000);
  render();
}
init();
