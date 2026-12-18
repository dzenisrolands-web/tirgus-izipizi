import { test, expect, type Page } from "@playwright/test";
import type { TrackingOrder, TrackingShipment } from "../../lib/order-tracking-model";

const future = () => new Date(Date.now()+86400000).toISOString();
const shipment = (id: string, state: TrackingShipment["state"]): TrackingShipment => ({
  id, sellerId: id, sellerName: `Ražotājs ${id}`, state, revision: 0, method: "locker",
  destination: { locker_id: "brivibas", locker_name: "Brīvības iela 253", locker_address: "Brīvības iela 253", locker_city: "Rīga" },
  items: [{ itemIndex: 0, title: "Lauku olas", quantity: 2, price: 5 }],
  confirmedAt: state==="awaiting_confirmation" ? null : new Date().toISOString(),
  promisedReadyAt: state==="awaiting_confirmation" ? null : future(), promiseVerified: true,
  handedOverAt: null, readyAt: state==="ready" ? new Date().toISOString() : null,
  collectedAt: null, collectBy: state==="ready" ? future() : null, lockerCode: state==="ready" ? "123456" : null, issue: null,
});
const order = (shipments: TrackingShipment[]): TrackingOrder => ({
  orderNumber: "TRG-FIXTURE", paymentStatus: "paid", createdAt: new Date().toISOString(),
  paidAt: new Date().toISOString(), shipments,
});
async function dummyServices(page: Page, admin = false, authenticated = true) {
  const user = { id: "10000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated",
    email: "fixture@example.invalid", app_metadata: { is_super_admin: admin }, user_metadata: {}, email_confirmed_at: new Date().toISOString() };
  if (authenticated) await page.addInitScript(({ user }) => {
    const encoded = btoa(JSON.stringify({ ...user, exp: Math.floor(Date.now()/1000)+3600 })).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");
    localStorage.setItem("sb-example-auth-token", JSON.stringify({
      access_token: `eyJhbGciOiJIUzI1NiJ9.${encoded}.nonfunctional`, refresh_token: "nonfunctional",
      token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now()/1000)+3600, user,
    }));
  },{ user });
  await page.route("https://example.invalid/**",async route=>{
    const url=new URL(route.request().url());
    if(url.pathname==="/auth/v1/user") return route.fulfill({json:user});
    if(url.pathname.includes("/sellers")) return route.fulfill({json:{
      id:user.id,status:"approved",name:"Fixture",description:"A sufficiently long fixture description",
      legal_name:"Fixture",registration_number:"fixture",bank_iban:"fixture",legal_address:"fixture",
      self_billing_agreed:true,home_locker_ids:["brivibas"],
    }});
    return route.fulfill({json:[],headers:{"content-range":"*/0"}});
  });
}
test("mobile buyer sees partial readiness, promised times and only ready PIN",async({page})=>{
  await page.setViewportSize({width:390,height:844});
  await dummyServices(page,false,false);
  let accessed = false;
  const data=order([shipment("A","ready"),shipment("B","handed_over"),shipment("C","awaiting_confirmation")]);
  await page.route("**/api/order-tracking/**",route=>{
    if(route.request().url().endsWith("/access")) {
      accessed=true; return route.fulfill({json:{ok:true,orderNumber:data.orderNumber}});
    }
    if(!accessed) return route.fulfill({status:403,json:{error:"Link exchange required"}});
    return route.fulfill({json:{ok:true,order:data}});
  });
  const response=await page.goto("/pasutijums/TRG-FIXTURE#access=nonfunctional-fixture");
  expect(response!.headers()["referrer-policy"]).toBe("no-referrer");
  await expect(page.getByText("1 no 3 atlikušajām daļām gatavas saņemšanai")).toBeVisible();
  await expect(page.getByText("PIN: 123456")).toBeVisible();
  await expect(page.getByText("Nodots piegādei",{exact:true})).toBeVisible();
  await expect(page.getByText(/Vari saņemt gatavās daļas jau tagad/)).toBeVisible();
  expect(page.url()).not.toContain("#");
  expect(accessed).toBe(true);
  expect(await page.locator("body").evaluate(el=>el.scrollWidth<=window.innerWidth)).toBe(true);
});
test("refresh failure keeps last known shipment information",async({page})=>{
  await dummyServices(page);
  let calls=0;
  await page.route("**/api/order-tracking/TRG-FIXTURE",route=>{
    calls++;
    return calls===1 ? route.fulfill({json:{ok:true,order:order([shipment("A","ready")])}})
      : route.fulfill({status:503,json:{error:"Statusu neizdevās atjaunot."}});
  });
  await page.goto("/pasutijums/TRG-FIXTURE");
  await expect(page.getByText("PIN: 123456")).toBeVisible();
  await page.getByRole("button",{name:"Atjaunot",exact:true}).click();
  await expect(page.getByText("Statusu neizdevās atjaunot.")).toBeVisible();
  await expect(page.getByText("PIN: 123456")).toBeVisible();
});
test("expiry advances locally when polling fails and hides the collection code",async({page})=>{
  await dummyServices(page);
  const s=shipment("A","ready");
  s.collectBy=new Date(Date.now()+60000).toISOString();
  let calls=0;
  await page.route("**/api/order-tracking/TRG-FIXTURE",route=>++calls===1
    ? route.fulfill({json:{ok:true,order:order([s])}})
    : route.fulfill({status:503,json:{error:"Offline fixture"}}));
  await page.goto("/pasutijums/TRG-FIXTURE");
  await expect(page.getByText("PIN: 123456")).toBeVisible();
  await page.clock.install({time:Date.now()});
  await page.clock.fastForward(70000);
  await expect(page.getByText("PIN: 123456")).toHaveCount(0);
  await expect(page.getByText("Saņemšanas termiņš beidzies — sazinies ar atbalstu")).toBeVisible();
});
test("definitive denied access clears previously visible private order data",async({page})=>{
  await dummyServices(page);
  let calls=0;
  await page.route("**/api/order-tracking/TRG-FIXTURE",route=>++calls===1
    ? route.fulfill({json:{ok:true,order:order([shipment("A","ready")])}})
    : route.fulfill({status:403,json:{error:"Saite atsaukta"}}));
  await page.goto("/pasutijums/TRG-FIXTURE");
  await expect(page.getByText("PIN: 123456")).toBeVisible();
  await page.getByRole("button",{name:"Atjaunot",exact:true}).click();
  await expect(page.getByText("Saite atsaukta")).toBeVisible();
  await expect(page.getByText("PIN: 123456")).toHaveCount(0);
});
test("seller confirms with a Riga promise through the guarded API",async({page})=>{
  await dummyServices(page);
  const s=shipment("33333333-3333-4333-8333-333333333333","awaiting_confirmation");
  let submitted: Record<string,unknown>|null=null;
  await page.route("**/api/order-tracking/manage**",async route=>{
    if(route.request().method()==="POST") {
      submitted=route.request().postDataJSON();
      s.state="preparing";s.revision++;
      s.promisedReadyAt=String(submitted!.promisedReadyAt);
      return route.fulfill({json:{ok:true}});
    }
    return route.fulfill({json:{ok:true,admin:false,orders:[order([s])],events:[],problems:[],hasMore:false}});
  });
  await page.goto("/dashboard/piegades");
  await expect(page.getByRole("heading",{name:"Piegāžu plāns"})).toBeVisible();
  await page.getByLabel("Kad būs klienta saņemšanas vietā? (Rīgas laiks)").fill("2027-01-10T12:30");
  await page.getByRole("button",{name:"Apstiprināt un saglabāt solījumu"}).click();
  await expect(page.getByRole("button",{name:"Precizēt solījumu"})).toBeVisible();
  expect(submitted).toMatchObject({action:"confirm",revision:0,promisedReadyAt:"2027-01-10T10:30:00.000Z"});
  expect(submitted).not.toHaveProperty("actorId");
});
test("merchant sees the assigned code but cannot edit it or include it in a deposit command",async({page})=>{
  await dummyServices(page);
  const s={...shipment("33333333-3333-4333-8333-333333333333","preparing"),lockerCode:"004821",codeAssignedAt:new Date().toISOString()};
  let submitted:Record<string,unknown>|null=null;
  await page.route("**/api/order-tracking/manage**",route=>{
    if(route.request().method()==="POST"){
      submitted=route.request().postDataJSON();
      s.state="ready";s.readyAt=new Date().toISOString();s.collectBy=future();s.revision++;
      return route.fulfill({json:{ok:true}});
    }
    return route.fulfill({json:{ok:true,admin:false,orders:[order([s])],events:[],problems:[],hasMore:false}});
  });
  await page.goto("/dashboard/piegades");
  await expect(page.getByText("Pakomāta kods: 004821")).toBeVisible();
  await expect(page.getByLabel("Ārējā sistēmā iegūtais pakomāta kods")).toHaveCount(0);
  await page.getByText("Ievietots klienta saņemšanas pakomātā",{exact:true}).click();
  await page.getByLabel("Saņemšanas termiņš (Rīgas laiks)").fill("2027-01-10T12:30");
  await page.getByLabel("Apstiprinu, ka viss šajā sūtījumā ir norādītajā klienta pakomātā.").check();
  await page.getByRole("button",{name:"Atzīmēt gatavu saņemšanai"}).click();
  await expect(page.getByText("PIN: 004821")).toBeVisible();
  expect(submitted).toMatchObject({action:"ready",atDestination:true});
  expect(submitted).not.toHaveProperty("lockerCode");
});
test("superadmin manually assigns a code without marking the parcel ready",async({page})=>{
  await dummyServices(page,true);
  const s=shipment("33333333-3333-4333-8333-333333333333","preparing");
  let submitted:Record<string,unknown>|null=null;
  await page.route("**/api/order-tracking/manage**",route=>{
    if(route.request().method()==="POST"){
      submitted=route.request().postDataJSON();
      s.lockerCode=String(submitted!.lockerCode);s.codeAssignedAt=new Date().toISOString();s.revision++;
      return route.fulfill({json:{ok:true}});
    }
    return route.fulfill({json:{ok:true,admin:true,orders:[order([s])],events:[],problems:[],hasMore:false}});
  });
  await page.goto("/admin/piegades");
  await page.getByText("Superadmins: manuāli piešķirt pakomāta kodu",{exact:true}).click();
  await page.getByLabel("Ārējā sistēmā iegūtais pakomāta kods").fill("004821");
  await page.getByRole("button",{name:"Piešķirt kodu ražotājam"}).click();
  await expect(page.getByText("Pakomāta kods: 004821")).toBeVisible();
  expect(s.state).toBe("preparing");
  expect(submitted).toMatchObject({action:"assign_code",lockerCode:"004821"});
  expect(submitted).not.toHaveProperty("collectBy");
});
test("superadmin sees notification failures and revocation control",async({page})=>{
  await dummyServices(page,true);
  await page.route("**/api/order-tracking/manage**",route=>route.fulfill({json:{
    ok:true,admin:true,orders:[order([shipment("A","ready")])],events:[],
    problems:[{id:"job",channel:"sms",outcome:"review"}],hasMore:false,
  }}));
  await page.goto("/admin/piegades");
  await expect(page.getByRole("heading",{name:"Piegāžu plāns"})).toBeVisible();
  await expect(page.getByText("Jāpārbauda paziņojumu nosūtīšana")).toBeVisible();
  await expect(page.getByRole("button",{name:"Atsaukt klienta statusa saiti"})).toBeVisible();
});
