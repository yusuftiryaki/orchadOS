import { returnOriginOf } from "@/lib/portal-billing/payments";

// The origin of a worker pruning link (İP22): the configured public address
// (ORCHADOS_SITE_URL) first, since the request's Host can be spoofed and the
// link leaves the site; the request's own origin only when nothing public is
// configured (local runs), then the local default.

type HeaderBag = { get(name: string): string | null };

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "0.0.0.0"]);

function configuredOrigin(value: string | undefined): string | null {
  const raw = (value ?? "").trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    const host = url.hostname.toLowerCase();
    if (LOCAL_HOSTS.has(host) || host.endsWith(".localhost")) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function linkOrigin(siteUrl: string | undefined, headers: HeaderBag): string {
  return configuredOrigin(siteUrl) ?? returnOriginOf(headers) ?? "http://localhost:3000";
}
