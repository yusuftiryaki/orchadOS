// Paths a signed-out visitor may open (docs/musteri-yonetimi.md §9). Every
// other path sends them to the login page. Each prefix also covers its
// subpaths ("/kayit/dogrula"), but not lookalikes ("/kayitlar").
const PUBLIC_PREFIXES = [
  "/giris",
  "/kayit",
  "/nasil-calisir",
  "/paketler",
  "/sss",
  "/iletisim",
  "/kvkk",
  "/acik-riza",
  "/gizlilik",
  "/mesafeli-satis",
  "/on-bilgilendirme",
  "/iade",
  "/bahcede-bulunanlar",
  "/bakim-hizmeti",
  // The demo start page and its exit route (docs/demo-turu.md §11.1).
  "/demo",
  // IP22: the worker's account-free pruning link and its data route
  // (docs/superpowers/specs/2026-12-02-budama-usta-baglantisi-design.md).
  "/budama",
  // T04: the contract-document sweep (pg_cron; the cron secret, no session).
  "/sistem/sozlesme-tarama",
  "/robots.txt",
  "/sitemap.xml",
] as const;

export function isPublicPath(path: string): boolean {
  if (path === "/") return true;
  return PUBLIC_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`));
}
