// Addresses of the service pages of the portal (IP15) and the result a
// redirect puts into the URL (`?bilgi=` / `?hata=`). Only known codes are
// read back (servicesText.notices / .errors).

// alan / neden: a parameter's key and what is wrong with it (?hata=params).
type Result = { bilgi?: string; hata?: string; alan?: string; neden?: string };

function withResult(path: string, result?: Result): string {
  const params = new URLSearchParams();
  if (result?.bilgi) params.set("bilgi", result.bilgi);
  if (result?.hata) params.set("hata", result.hata);
  if (result?.alan) params.set("alan", result.alan);
  if (result?.neden) params.set("neden", result.neden);
  const query = params.toString();
  return query ? `${path}${path.includes("?") ? "&" : "?"}${query}` : path;
}

export const serviceHref = {
  list: (r?: Result) => withResult("/portal/hizmetler", r),
  request: (id: string, r?: Result) => withResult(`/portal/hizmetler/${id}`, r),
  newRequest: (parcelId: string, serviceTypeId: string, r?: Result) =>
    withResult(
      `/portal/hizmetler/yeni?parsel=${encodeURIComponent(parcelId)}&hizmet=${encodeURIComponent(serviceTypeId)}`,
      r,
    ),
};
