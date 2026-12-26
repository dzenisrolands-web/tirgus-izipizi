import "../public-phase3/react-runtime";
import { test, expect } from "@playwright/test";
import { renderToStaticMarkup } from "react-dom/server";
import { load } from "cheerio";
import { readFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { ZonesMap } from "../../components/zones-map";
import { FoundResult, NotFoundResult } from "../../components/postal-zone-lookup";
import Delivery from "../../app/piegade/page";
import How from "../../app/how-it-works/page";
import Home from "../../app/page";
import { GET as llms } from "../../app/llms.txt/route";
import { ZONE_PRICING, postalCodesByZone, lookupPostalCode } from "../../lib/postal-zones";
import { BUYER_LOCKER_FEE_CENTS } from "../../lib/delivery-policy";
import { formatPrice } from "../../lib/utils";
import { CartProvider } from "../../lib/cart-context";
import { StorageTypesProvider } from "../../lib/storage-types-context";
import { openLockers, getOpenLocker } from "../../lib/locker-policy";
import { LockerCard } from "../../components/locker-card";
import LockersPage from "../../app/lockers/page";
import { approvedLockerPhoto } from "../../lib/lockers";

const originalFetch = globalThis.fetch;
test.beforeEach(() => {
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin !== "https://example.invalid") throw new Error("Non-dummy network forbidden");
    expect(init?.method ?? "GET").toBe("GET");
    return Response.json([]);
  };
});
test.afterEach(() => { globalThis.fetch = originalFetch; });
const text = (value: string) => value.replace(/\s+/g, " ").trim();
const render = (node: React.ReactNode) => load(renderToStaticMarkup(
  <CartProvider><StorageTypesProvider>{node}</StorageTypesProvider></CartProvider>,
));
const source = (path: string) => readFileSync(resolve(__dirname, "../..", path), "utf8");

test("postcode table renders the same gross matrix with no fictional geographic coverage", () => {
  const $ = render(<ZonesMap />);
  expect($("tbody tr")).toHaveLength(4);
  for (const zone of [0,1,2,3] as const) {
    const cells = $(`tr[data-zone="${zone}"] td`).toArray().map(element => text($(element).text()));
    const rate = ZONE_PRICING[zone];
    expect(cells).toEqual([
      formatPrice(rate.singleTemp), formatPrice(rate.dualTemp),
      rate.expressSingle === null ? "Nav publicēts" : formatPrice(rate.expressSingle),
      rate.expressDual === null ? "Nav publicēts" : formatPrice(rate.expressDual),
    ].map(text));
    for (const code of postalCodesByZone(zone)) expect($("details").text()).toContain(`LV-${code}`);
  }
  expect($("body").text()).not.toContain("Tukuma tirgus");
  expect($('a[href="#pakomati"]')).toHaveLength(1);
  expect($("li")).toHaveLength(0);
  expect($("body").text()).not.toContain("km");
  expect($("body").text()).toContain("Tarifa aprēķins nav pārvadātāja maršruta");
  expect($("body").text()).toContain("arī divām temperatūrām");
  expect(source("components/zones-map.tsx")).not.toContain("leaflet");
  expect(source("components/zones-map.tsx")).not.toContain("POLYGON");
});

test("every open location has a local WebP and attribution; illustrative assets are clearly labeled", () => {
  const $ = render(<Delivery />);
  const sources = JSON.parse(source("public/images/lockers/sources.json")) as Array<{
    filename: string; sourceUrl: string; sourceImageUrl: string; credit: string; illustrative: boolean;
  }>;
  for (const locker of openLockers) {
    const photo = approvedLockerPhoto(locker.photo);
    expect(photo, locker.id).toBeTruthy();
    if (!photo) throw new Error("Missing locker image");
    const bytes = readFileSync(resolve(__dirname, "../..", "public" + photo.src));
    expect(bytes.toString("ascii", 0, 4)).toBe("RIFF");
    expect(bytes.toString("ascii", 8, 12)).toBe("WEBP");
    expect(bytes.length).toBeLessThan(250_000);
    const attribution = sources.find(item => item.filename === basename(photo.src));
    expect(attribution).toMatchObject({
      sourceUrl: photo.sourceUrl, credit: photo.credit, illustrative: photo.illustrative === true,
    });
    const card = $(`[data-locker-id="${locker.id}"]`);
    expect(card.find("img")).toHaveLength(1);
    expect(card.find("figcaption a").attr("href")).toBe(photo.sourceUrl);
    if (photo.illustrative) {
      expect(card.find('[data-locker-image="illustration"]')).toHaveLength(1);
      expect(card.find("figcaption").text()).toContain("Ilustratīvs attēls");
    } else {
      expect(card.find('[data-locker-image="photo"]')).toHaveLength(1);
      expect(card.find("figcaption").text()).not.toContain("Ilustratīvs attēls");
    }
  }
});

test("Dundaga and Ilukstes use approved uncropped photos while unapproved replacements stay unchanged", () => {
  const $ = render(<Delivery />);
  for (const [id, filename, alt, sourceUrl] of [
    ["dundaga", "dundaga.webp", "IziPizi pakomāts Dundagas tirgū", "https://static.lsm.lv/media/2024/07/large/1/o4iq.jpg"],
    ["iukstes", "ilukstes-40a.webp", "IziPizi pakomāts Ilūkstes ielā 40A", "https://franchising.lv/wp-content/uploads/2026/06/05_IziPizi_Ilukstes40A_konteiners_plasais.jpg"],
  ]) {
    const locker = getOpenLocker(id)!;
    expect(locker.photo).toMatchObject({ src: `/images/lockers/${filename}`, alt, sourceUrl, fitContain: true });
    const card = $(`[data-locker-id="${id}"]`);
    expect(card.find('[data-locker-image="photo"]')).toHaveLength(1);
    expect(card.find("img").attr("alt")).toBe(alt);
    expect(card.find("img").hasClass("object-contain")).toBe(true);
    expect(card.find("figcaption a").attr("href")).toBe(sourceUrl);
    expect(card.find("figcaption").text()).not.toContain("Ilustratīvs attēls");
  }
  expect(getOpenLocker("brivibas")!.photo).toMatchObject({ src: "/images/lockers/izipizi-illustration.webp", illustrative: true });
  expect(getOpenLocker("salaspils")!.photo!.src).toBe("/images/lockers/salaspils.webp");
});

test("a location with no approved photo still has an honest fallback", () => {
  const $ = render(<LockerCard locker={{ ...getOpenLocker("business_garden")!, photo: undefined }} />);
  expect($('[data-locker-image="placeholder"]')).toHaveLength(1);
  expect($("img")).toHaveLength(0);
  expect($("body").text()).toContain("Vietas foto vēl nav pievienots");
});

test("home, delivery and help display current per-producer prices instead of ambient or doubled-locker tariffs", async () => {
  const pages = [render(await Home()), render(<Delivery />), render(<How />)];
  for (const $ of pages) {
    const body = text($("body").text());
    expect(body).toContain(text(formatPrice(ZONE_PRICING[0].singleTemp)));
    expect(body).toContain(text(formatPrice(ZONE_PRICING[0].expressSingle!)));
    expect(body).toContain(text(formatPrice(BUYER_LOCKER_FEE_CENTS / 100)));
    expect(body).toContain("par ražotāju");
    expect(body).not.toMatch(/5[.,]45|6[.,]66|10[.,]77|skapītis|2 temperaturas zonas ×/);
    expect(body).not.toContain("attāluma līdz ražotājam");
  }
  expect(pages[1]("body").text()).toContain("Maksa netiek reizināta ar produktu skaitu");
});

test("lookup estimates show destination prices and all-item constraints without origin or distance promises", () => {
  for (const code of ["1001","1005","1016","2105"]) {
    const result = lookupPostalCode(code);
    expect(result.found).toBe(true);
    if (!result.found) throw new Error("Fixture code must exist");
    const $ = render(<FoundResult result={result} />);
    const body = text($("body").text());
    expect(body).toContain(text(formatPrice(result.pricing.singleTemp)));
    expect(body).toContain("Zonas tarifs");
    expect(body).toContain("visu produktu atļautajiem piegādes veidiem");
    expect(body).not.toMatch(/tuvāk|~[\d.]| km|skapītis/);
  }
  const unknown = lookupPostalCode("9999");
  if (unknown.found) throw new Error("Unknown fixture must fail closed");
  expect(render(<NotFoundResult result={unknown} />)("body").text()).toContain("nav mūsu sarakstā");
  const component = source("components/postal-zone-lookup.tsx");
  const editHandler = component.slice(component.indexOf("function handleAddressChange"), component.indexOf("\n  return ("));
  expect(editHandler).toContain("setResult(null)");
  expect(editHandler).toContain("setParsedAddress(null)");
  expect(editHandler).not.toContain("if (");
});

test("llms publishes current tariff ranges and exact coverage without changing closed-locker policy", async () => {
  const body = await (await llms()).text();
  expect(body).toContain("7.74 €–13.19 € per producer");
  expect(body).toContain("9.08 €–16.34 € per producer");
  expect(body).toContain("3.00 € once per producer and pickup destination, including dual temperature");
  expect(body).toContain("79 published destination postcodes");
  expect(body).toContain("No express tariff for zone 3");
  expect(body).toContain("every product permitting express");
  expect(body).not.toMatch(/5[.,]45|6[.,]66|10[.,]77|700\+|per producer cabinet|Tukuma tirgus/);
  expect(body).toContain("Ilūkstes");
});

test("public location pages share Marupe details, its real photo and Maps links", () => {
  for (const node of [<Delivery key="delivery" />, <LockersPage key="lockers" />]) {
    const $ = render(node);
    const card = $('[data-locker-id="business_garden"]');
    expect(card).toHaveLength(1);
    for (const value of ["Mārupes pakomāts", "Vērdiņu iela 3", "Mārupe", "LV-2167", "24/7", "DEPO", "Business Garden"]) {
      expect(card.text()).toContain(value);
    }
    expect(card.find('[data-locker-image="photo"]')).toHaveLength(1);
    expect(card.find("img")).toHaveLength(1);
    expect(card.find("img").attr("alt")).toBe(getOpenLocker("business_garden")!.photo!.alt);
    expect(card.find('a[href="/catalog?delivery=locker"]')).toHaveLength(1);
    expect(card.find('a[href*="city="]')).toHaveLength(0);
    const map = new URL(card.find('a[aria-label^="Atvērt kartē"]').attr("href")!);
    expect(map.searchParams.get("query")).toContain("Vērdiņu iela 3");
    expect(card.text()).not.toContain("Jūrmalas gatve");
    expect(card.text()).not.toContain("Atveras");
    expect($('[data-locker-id="tukums"]')).toHaveLength(0);
  }
});

test("home totals, postcode information and llms use the current open registry", async () => {
  const $ = render(await Home());
  expect($("body").text()).toContain(`Saņem kādā no ${openLockers.length} atvērtajām vietām`);
  const zones = render(<ZonesMap />)("body").text();
  expect(zones).not.toContain("Mārupes pakomāts");
  expect(zones).not.toContain("Vērdiņu iela 3");
  const delivery = render(<Delivery />);
  expect(delivery('[data-locker-status="open"]')).toHaveLength(openLockers.length);
  expect(delivery('[data-locker-status="coming-soon"]')).toHaveLength(2);
  expect(delivery("body").text().match(/Vērdiņu iela 3/g)).toHaveLength(1);
  const body = await (await llms()).text();
  expect(body).toContain(`currently ${openLockers.length} open locations`);
  expect(body).toContain("Mārupes pakomāts / Vērdiņu iela 3, Mārupe (24/7)");
});

test("approved local locker photos render with credit instead of an unrelated Google image", () => {
  const locker = { ...getOpenLocker("business_garden")!, photo: {
    src: "/images/lockers/marupe.webp", alt: "Mārupes pakomāts Vērdiņu ielā 3",
    credit: "IziPizi", sourceUrl: "https://www.izipizi.lv/pakomati",
  } };
  const $ = render(<LockerCard locker={locker} />);
  expect($('[data-locker-image="photo"]')).toHaveLength(1);
  expect($("img").attr("alt")).toBe(locker.photo.alt);
  expect($("figcaption").text()).toContain("IziPizi");
  expect($("figcaption a").attr("href")).toBe(locker.photo.sourceUrl);
});

test("upcoming Neste points are informational only and Dundaga shares the Sigulda row", () => {
  const $ = render(<Delivery />);
  const grid = $("[data-locker-grid]");
  const ids = grid.children("[data-locker-id]").toArray().map(element => $(element).attr("data-locker-id"));
  expect(ids.indexOf("dundaga")).toBe(ids.indexOf("sigulda") + 1);
  for (const columns of [2, 3]) {
    expect(Math.floor(ids.indexOf("dundaga") / columns)).toBe(Math.floor(ids.indexOf("sigulda") / columns));
  }
  expect($('[data-locker-id="dundaga"]').text()).toContain("Tikai vietēja saņemšana");
  for (const [id, name] of [["tinuzi", "Tīnūžu NESTE"], ["kekava", "Ķekavas NESTE"]]) {
    const card = grid.find(`[data-locker-id="${id}"]`);
    expect(card).toHaveLength(1);
    expect(card.text()).toContain(name);
    expect(card.text()).toContain("Drīzumā");
    expect(card.text()).not.toContain("24/7");
    expect(card.find("a")).toHaveLength(0);
    expect(getOpenLocker(id)).toBeUndefined();
  }
  expect(grid.find('[data-locker-id="saga"], [data-locker-id="tukums"]')).toHaveLength(0);
  const banner = $("[data-franchise-banner]");
  expect(banner).toHaveLength(1);
  expect(banner.text()).toContain("Kļūsti par IziPizi franšīzes partneri");
  expect(banner.find('a[href="/fransize"]')).toHaveLength(1);
  expect(grid.nextAll("[data-franchise-banner]")).toHaveLength(1);
});

test("seller and admin selections use the open registry rather than separate hardcoded lists", () => {
  expect(source("components/onboarding-form.tsx")).toContain('openLockers as LOCKERS');
  expect(source("components/dashboard-profile-editor.tsx")).toContain("openLockers.filter");
  expect(source("app/admin/razotaji/page.tsx")).toContain("openLockers.map");
  expect(source("components/product-form.tsx")).toContain('publicLockers as lockers');
  expect(source("app/api/shipments/create-from-order/route.ts")).toContain("getOpenLocker(fromLockerId)");
  expect(source("scripts/build-mock-data.mjs")).toContain("../lib/locker-locations.json");
  expect(source("scripts/build-mock-data.mjs")).toContain("lockers.find(locker => locker.id === l.lockerId)");
});
