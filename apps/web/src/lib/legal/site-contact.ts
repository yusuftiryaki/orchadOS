// Contact lines a deployment shows in place of the footer's company
// placeholders while the seller's company information is incomplete
// (public_company_info, T21). Set per deployment with ORCHADOS_SITE_CONTACT,
// a JSON object with every key of SiteContact; the demo host uses it
// (docs/deployment.md › Demo turu). Display only: the legal texts keep their
// placeholders until the company information is complete (H34), and complete
// company information always wins. Pure, so the footer test shares it.

export interface SiteContact {
  legal_name: string;
  address: string;
  mersis_number: string;
  email: string;
  phone: string;
}

const KEYS = ["legal_name", "address", "mersis_number", "email", "phone"] as const;

// A complete SiteContact from the variable's value, else null (unset, not
// JSON, a key missing or empty).
export function parseSiteContact(raw: string | undefined): SiteContact | null {
  if (!raw?.trim()) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  const out: Partial<SiteContact> = {};
  for (const key of KEYS) {
    const v = record[key];
    if (typeof v !== "string" || v.trim() === "") return null;
    out[key] = v.trim();
  }
  return out as SiteContact;
}

export function siteContact(): SiteContact | null {
  return parseSiteContact(process.env.ORCHADOS_SITE_CONTACT);
}
