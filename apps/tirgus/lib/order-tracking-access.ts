import crypto from "node:crypto";
import type { NextResponse } from "next/server";

type Claim = { v: 1; orderNumber: string; nonce: string; expiresAt: number };
export function trackingEnabled() { return process.env.ORDER_TRACKING_ENABLED === "true"; }
/** Kept true after schema installation, including when enrollment is switched off. */
export function trackingSchemaReady() {
  return trackingEnabled() || process.env.ORDER_TRACKING_SCHEMA_READY === "true";
}
export function validateTrackingConfiguration() { key(); trackingSite(); }
export function trackingSite() {
  const url = new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "https://tirgus.izipizi.lv");
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("Invalid tracking origin");
  return url.origin;
}
function key() {
  const value = process.env.ORDER_TRACKING_SECRET;
  if (!value || value.length < 32) throw new Error("Tracking signing key not configured");
  return value;
}
const sign = (text: string) => crypto.createHmac("sha256", key()).update(`order-tracking-read-v1:${text}`).digest("hex");
export function trackingToken(orderNumber: string, nonce: string, expiresAt: string): string {
  const claim: Claim = { v: 1, orderNumber, nonce, expiresAt: Math.floor(Date.parse(expiresAt) / 1000) };
  const body = Buffer.from(JSON.stringify(claim)).toString("base64url");
  return `${body}.${sign(body)}`;
}
export function verifyTrackingToken(token: string, now = Date.now()): Claim | null {
  if (token.length > 1500) return null;
  const match = /^([A-Za-z0-9_-]+)\.([a-f0-9]{64})$/.exec(token);
  if (!match) return null;
  try {
    if (!crypto.timingSafeEqual(Buffer.from(match[2], "hex"), Buffer.from(sign(match[1]), "hex"))) return null;
    const c = JSON.parse(Buffer.from(match[1], "base64url").toString("utf8"));
    if (c.v !== 1 || !/^[A-Za-z0-9-]{1,40}$/.test(c.orderNumber) || typeof c.nonce !== "string"
      || !/^[a-f0-9-]{36}$/i.test(c.nonce) || !Number.isSafeInteger(c.expiresAt) || c.expiresAt <= now / 1000
      || c.expiresAt > now / 1000 + 31 * 86400) return null;
    return c as Claim;
  } catch { return null; }
}
export function trackingLink(orderNumber: string, nonce: string, expiresAt: string) {
  // Fragments are not transmitted to access logs or as HTTP referrers.
  return `${trackingSite()}/pasutijums/${encodeURIComponent(orderNumber)}#access=${trackingToken(orderNumber, nonce, expiresAt)}`;
}
export function trackingCookieName(orderNumber: string) {
  return `tracking_read_${crypto.createHash("sha256").update(orderNumber).digest("hex").slice(0, 24)}`;
}
export function trackingCookie(req: Request, orderNumber: string): string | null {
  const key = `${trackingCookieName(orderNumber)}=`;
  const values = (req.headers.get("cookie") ?? "").split(";").map(s => s.trim()).filter(s => s.startsWith(key));
  return values.length === 1 ? values[0].slice(key.length) : null;
}
export function attachTrackingCookie(res: NextResponse, token: string, claim: Claim) {
  res.cookies.set(trackingCookieName(claim.orderNumber), token, {
    httpOnly: true, secure: true, sameSite: "strict", path: "/api/order-tracking",
    maxAge: Math.max(0, claim.expiresAt - Math.floor(Date.now() / 1000)),
  });
  return res;
}
export function sameTrackingOrigin(req: Request) {
  return req.headers.get("origin") === trackingSite();
}
