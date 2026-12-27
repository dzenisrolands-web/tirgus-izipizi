import { createRequire } from "node:module";
import { resolve } from "node:path";
import type { Page, Route } from "@playwright/test";
import type { PGlite } from "@electric-sql/pglite";
import type { Scope } from "../../lib/partner-cabinet/contract";
import { ids, rpc, type Identity } from "./harness";

export const FIXTURE_BACKEND_ORIGIN = "https://example.invalid";
export const FIXTURE_PUBLIC_KEY = "nonfunctional-cabinet-public";
export const FIXTURE_STORAGE_KEY = "sb-example-auth-token";
export type UserIdentity = keyof typeof ids;
type FixtureUser = {
  id: string; aud: string; role: string; email: string; email_confirmed_at: string | null;
  confirmed_at: string | null; created_at: string; updated_at: string; identities: unknown[];
  app_metadata: Record<string, unknown>; user_metadata: Record<string, unknown>; is_anonymous: boolean;
};
export type FixtureSession = {
  access_token: string; refresh_token: string; token_type: string;
  expires_in: number; expires_at: number; user: FixtureUser;
};
export type AdapterCall = {
  kind: "auth" | "rpc" | "denied" | "transport"; path: string; identity: Identity | null;
  body?: Record<string, unknown>; authHeaderPresent?: boolean; fixtureIdentityMatched?: boolean;
};
type HandlerApi = {
  handleCabinet(request: Request, scope: Scope): Promise<Response>;
  handleExport(request: Request, scope: Scope): Promise<Response>;
  handleReadiness(): Promise<Response>;
  handleCatalog(): Promise<Response>;
};
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
export function fixtureToken(identity: UserIdentity) {
  // These are deliberately not cryptographically valid; only this test adapter accepts them.
  return `${encode({ alg: "HS256", typ: "JWT" })}.${encode({
    sub: ids[identity], aud: "authenticated", role: "authenticated", iat: 1577836800, exp: 4102444800,
  })}.synthetic-offline-signature-${identity}`;
}
export function fixtureAuthStorageKey(backendOrigin = FIXTURE_BACKEND_ORIGIN) {
  return `sb-${new URL(backendOrigin).hostname.split(".")[0]}-auth-token`;
}

/**
 * Uses actual API handlers and actual SQL; this does not start a server.
 * All configuration is overwritten with synthetic values, never read from .env.
 * Global fetch and handler environment are worker-global: install one adapter
 * per worker and restore it after the test. Environment stays synthetic.
 */
export function createCabinetHttpAdapter(
  db: PGlite, options: { libRoot?: string; backendOrigin?: string } = {},
) {
  const backendOrigin = options.backendOrigin ?? FIXTURE_BACKEND_ORIGIN;
  const backendUrl = new URL(backendOrigin);
  if (backendUrl.origin !== backendOrigin || !backendUrl.hostname.endsWith(".invalid")) {
    throw new Error("Offline adapter requires an explicit synthetic .invalid backend origin");
  }
  process.env.NEXT_PUBLIC_SUPABASE_URL = backendOrigin;
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = FIXTURE_PUBLIC_KEY;
  process.env.PARTNER_CABINET_ENABLED = "true";
  const libRoot = options.libRoot ?? process.env.CABINET_TEST_LIB_ROOT ?? resolve(__dirname, "../../lib/partner-cabinet");
  const handlers = createRequire(__filename)(resolve(libRoot, "server.ts")) as HandlerApi;
  const originalFetch = globalThis.fetch;
  const calls: AdapterCall[] = [];
  let pending: Promise<unknown> = Promise.resolve();
  function queued<T>(run: () => Promise<T>): Promise<T> {
    const result = pending.then(run, run);
    pending = result.then(() => undefined, () => undefined);
    return result;
  }
  function identityFromHeaders(headers: Headers): UserIdentity | null {
    const token = /^Bearer (.+)$/i.exec(headers.get("authorization") ?? "")?.[1];
    return (Object.keys(ids) as UserIdentity[]).find(identity => fixtureToken(identity) === token) ?? null;
  }
  async function fixtureUser(identity: UserIdentity): Promise<FixtureUser> {
    const row = (await queued(() => db.query<{
      id: string; email: string; confirmed: string | null;
      app: Record<string, unknown>; user: Record<string, unknown>;
    }>(`SELECT id::text,email,email_confirmed_at::text confirmed,
      raw_app_meta_data app,raw_user_meta_data "user" FROM auth.users WHERE id=$1`, [ids[identity]]))).rows[0];
    if (!row) throw new Error("Synthetic auth identity was removed");
    return {
      id: row.id, aud: "authenticated", role: "authenticated", email: row.email,
      email_confirmed_at: row.confirmed, confirmed_at: row.confirmed,
      app_metadata: row.app, user_metadata: row.user,
      created_at: "2020-01-01T00:00:00Z", updated_at: "2020-01-01T00:00:00Z",
      identities: [], is_anonymous: false,
    };
  }
  async function session(identity: UserIdentity): Promise<FixtureSession> {
    return {
      access_token: fixtureToken(identity), refresh_token: `synthetic-unusable-refresh-${identity}`,
      token_type: "bearer", expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: await fixtureUser(identity),
    };
  }
  const rpcArguments: Record<string, readonly string[]> = {
    fr_cabinet_ready: [], fr_catalog: [],
    fr_cabinet_snapshot: ["p_scope", "p_query"],
    fr_cabinet_command: ["p_action", "p_args", "p_request_id", "p_expected_revision"],
    fr_cabinet_export: ["p_report", "p_query", "p_scope"],
  };
  async function backendFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const request = new Request(input, init);
    const url = new URL(request.url), identity = identityFromHeaders(request.headers);
    const authDiagnostic = { authHeaderPresent: request.headers.has("authorization"), fixtureIdentityMatched: identity !== null };
    if (url.origin !== backendOrigin) {
      calls.push({ kind: "denied", path: request.url, identity, ...authDiagnostic });
      throw new Error("Offline cabinet adapter forbids external network requests");
    }
    if (url.pathname === "/auth/v1/user" && request.method === "GET") {
      calls.push({ kind: "auth", path: url.pathname, identity, ...authDiagnostic });
      return identity
        ? Response.json(await fixtureUser(identity))
        : Response.json({ code: "bad_jwt", message: "Invalid synthetic token" }, { status: 401 });
    }
    const name = /^\/rest\/v1\/rpc\/([a-z_]+)$/.exec(url.pathname)?.[1];
    const keys = name ? rpcArguments[name] : undefined;
    if (!name || !keys || request.method !== "POST") {
      calls.push({ kind: "denied", path: url.pathname, identity, ...authDiagnostic });
      throw new Error("Offline cabinet adapter allows only explicitly mapped RPCs");
    }
    const raw: unknown = await request.json();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)
      || Object.keys(raw).some(key => !keys.includes(key))) throw new Error("Unexpected synthetic RPC arguments");
    const body = raw as Record<string, unknown>;
    calls.push({ kind: "rpc", path: name, identity, body, ...authDiagnostic });
    const publicRpc = name === "fr_cabinet_ready" || name === "fr_catalog";
    if (!identity && !publicRpc) return Response.json({ code: "P3003", message: "Synthetic identity required" }, { status: 403 });
    try {
      return Response.json(await queued(() => rpc(db, identity ?? "anon", name, keys.map(key => body[key]))));
    } catch (error) {
      return Response.json({ code: (error as { code?: string }).code ?? "XX000", message: "Synthetic SQL operation refused" }, { status: 400 });
    }
  }
  globalThis.fetch = backendFetch;
  async function dispatch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    const match = /^\/api\/(admin\/)?fransize\/cabinet(?:\/(readiness|catalog|export))?$/.exec(path);
    if (!match) return Response.json({ ok: false, code: "FIXTURE_ROUTE_NOT_IMPLEMENTED" }, { status: 503 });
    const scope: Scope = match[1] ? "admin" : "partner";
    const endpoint = match[2];
    if (endpoint && request.method !== "GET" || !endpoint && !["GET", "POST"].includes(request.method)) {
      return new Response(null, { status: 405 });
    }
    if (endpoint === "readiness") return handlers.handleReadiness();
    if (endpoint === "catalog") return handlers.handleCatalog();
    if (endpoint === "export") return handlers.handleExport(request, scope);
    return handlers.handleCabinet(request, scope);
  }
  async function installPage(page: Page, config: { appOrigin: string; identity: UserIdentity | null }) {
    const appOrigin = new URL(config.appOrigin).origin;
    if (!["127.0.0.1", "localhost", "[::1]"].includes(new URL(appOrigin).hostname)) {
      throw new Error("Browser adapter only permits the parent's local fixture server");
    }
    const storageKey = fixtureAuthStorageKey(backendOrigin);
    const value = config.identity ? await session(config.identity) : null;
    await page.addInitScript(({ origin, key, stored }) => {
      if (location.origin !== origin) return;
      if (stored) localStorage.setItem(key, JSON.stringify(stored));
      else localStorage.removeItem(key);
    }, { origin: appOrigin, key: storageKey, stored: value });
    const routeHandler = async (route: Route) => {
      const browserRequest = route.request(), url = new URL(browserRequest.url());
      const browserHeaders = new Headers(await browserRequest.allHeaders());
      const isApi = url.origin === appOrigin && /^\/api\/(?:admin\/)?fransize\/cabinet(?:\/|$)/.test(url.pathname);
      const isAuth = url.origin === backendOrigin && url.pathname === "/auth/v1/user";
      if (isApi || isAuth) {
        const matched = identityFromHeaders(browserHeaders);
        calls.push({
          kind: "transport", path: url.pathname + url.search, identity: matched,
          authHeaderPresent: browserHeaders.has("authorization"), fixtureIdentityMatched: matched !== null,
        });
      }
      if (isAuth && browserRequest.method() === "OPTIONS") {
        await route.fulfill({ status: 204, headers: {
          "Access-Control-Allow-Origin": appOrigin,
          "Access-Control-Allow-Methods": "GET, OPTIONS",
          "Access-Control-Allow-Headers": browserHeaders.get("access-control-request-headers") ?? "authorization, apikey, x-client-info",
          Vary: "Origin",
        } });
        return;
      }
      if (isApi || isAuth) {
        const body = browserRequest.postData();
        const request = new Request(url, {
          method: browserRequest.method(), headers: browserHeaders,
          ...(body !== null && !["GET", "HEAD"].includes(browserRequest.method()) ? { body } : {}),
        });
        const response = isAuth ? await backendFetch(request) : await dispatch(request);
        await route.fulfill({
          status: response.status, headers: {
            ...Object.fromEntries(response.headers.entries()),
            ...(isAuth ? { "Access-Control-Allow-Origin": appOrigin, Vary: "Origin" } : {}),
          },
          body: Buffer.from(await response.arrayBuffer()),
        });
        return;
      }
      if (url.origin === appOrigin && !url.pathname.startsWith("/api/")
        && ["GET", "HEAD"].includes(browserRequest.method())) { await route.continue(); return; }
      calls.push({ kind: "denied", path: url.origin + url.pathname, identity: config.identity });
      await route.abort("blockedbyclient");
    };
    await page.route("**/*", routeHandler);
    return async () => page.unroute("**/*", routeHandler);
  }
  return {
    calls, dispatch, backendFetch, fixtureUser, session, installPage,
    token: fixtureToken,
    async restore() {
      await pending;
      if (globalThis.fetch === backendFetch) globalThis.fetch = originalFetch;
    },
  };
}
