// Local stand-in for the demo-start Edge Function (edge runtime is off locally):
// demo_admit, visitor account, demo_start, magic link; the session is set as the
// app's SSR auth cookies on the browser context.
import { randomUUID, randomBytes } from "node:crypto";
import { createRequire } from "node:module";
const require = createRequire(new URL("../../../../apps/web/package.json", import.meta.url));
const { createServerClient } = require("@supabase/ssr");
const SB = "http://127.0.0.1:54321";
const KEY = process.env.SERVICE_ROLE_KEY;
const ANON = process.env.ANON_KEY;
const H = { apikey: KEY, authorization: `Bearer ${KEY}`, "content-type": "application/json" };
async function call(path, body) {
  const r = await fetch(SB + path, { method: "POST", headers: H, body: JSON.stringify(body) });
  const t = await r.text(); if (!r.ok) throw new Error(`${path} ${r.status} ${t}`); return t ? JSON.parse(t) : null;
}
export async function demoLogin(context) {
  const ipHash = randomBytes(32).toString("hex");
  const admit = await call("/rest/v1/rpc/demo_admit", { p_ip_hash: ipHash });
  const email = `ziyaretci-${randomUUID()}@${admit.email_domain}`;
  const user = await call("/auth/v1/admin/users", { email, email_confirm: true, app_metadata: { demo: true } });
  const res = await call("/rest/v1/rpc/demo_start", { p_user_id: user.id, p_ip_hash: ipHash });
  const link = await call("/auth/v1/admin/generate_link", { type: "magiclink", email });
  const props = link.hashed_token ? link : link.properties;
  const jar = [];
  const client = createServerClient(SB, ANON, { cookies: { getAll: () => [], setAll: (c) => jar.push(...c) } });
  const { error } = await client.auth.verifyOtp({ token_hash: props.hashed_token, type: "magiclink" });
  if (error) throw error;
  await context.addCookies(jar.map((c) => ({ name: c.name, value: c.value, url: "http://127.0.0.1:3400" })));
  return res.next;
}
