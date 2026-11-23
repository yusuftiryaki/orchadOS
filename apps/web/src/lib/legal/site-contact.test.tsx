import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SiteFooter } from "@/components/site/site-footer";
import { siteText } from "@/lib/i18n/messages/site";
import type { CompanyFields } from "./company-placeholders";
import { parseSiteContact } from "./site-contact";

const CONTACT = {
  legal_name: "Örnek Lab.",
  address: "Antalya",
  mersis_number: "0000",
  email: "iletisim@example.com",
  phone: "+90 500 000 00 00",
};

const COMPLETE: CompanyFields = {
  legal_name: "Tam Unvan A.Ş.",
  mersis_number: "0123456789012345",
  address: "Tam adres",
  phone: "+90 212 000 00 00",
  email: "info@example.com",
  kep_address: "tam@hs01.kep.tr",
  tax_office: "Kadıköy",
  tax_number: "0123456789",
  site_domain: "example.com",
  kvkk_email: "kvkk@example.com",
  complete: true,
};

describe("parseSiteContact", () => {
  it("reads every key, trimmed", () => {
    const raw = JSON.stringify({ ...CONTACT, address: "  Antalya " });
    expect(parseSiteContact(raw)).toEqual(CONTACT);
  });

  it("is null when unset, not JSON, not an object or a key is missing or empty", () => {
    expect(parseSiteContact(undefined)).toBeNull();
    expect(parseSiteContact("  ")).toBeNull();
    expect(parseSiteContact("{")).toBeNull();
    expect(parseSiteContact('"x"')).toBeNull();
    expect(parseSiteContact("null")).toBeNull();
    expect(parseSiteContact(JSON.stringify({ ...CONTACT, phone: undefined }))).toBeNull();
    expect(parseSiteContact(JSON.stringify({ ...CONTACT, email: " " }))).toBeNull();
    expect(parseSiteContact(JSON.stringify({ ...CONTACT, phone: 5 }))).toBeNull();
  });
});

describe("site footer contact lines", () => {
  it("shows the deployment's contact lines instead of the placeholders", () => {
    const html = renderToStaticMarkup(<SiteFooter company={null} contact={CONTACT} />);
    expect(html).toContain('data-testid="footer-contact"');
    for (const v of [
      CONTACT.legal_name,
      CONTACT.address,
      "MERSİS: 0000",
      CONTACT.email,
      CONTACT.phone,
    ]) {
      expect(html).toContain(v);
    }
    for (const placeholder of [...siteText.footer.company, ...siteText.footer.contactLine]) {
      expect(html).not.toContain(placeholder);
    }
  });

  it("keeps the placeholders without contact lines", () => {
    const html = renderToStaticMarkup(<SiteFooter company={null} />);
    expect(html).not.toContain('data-testid="footer-contact"');
    for (const placeholder of siteText.footer.company) expect(html).toContain(placeholder);
  });

  it("complete company information wins over the contact lines", () => {
    const html = renderToStaticMarkup(<SiteFooter company={COMPLETE} contact={CONTACT} />);
    expect(html).toContain('data-testid="footer-company"');
    expect(html).not.toContain('data-testid="footer-contact"');
    expect(html).not.toContain(CONTACT.legal_name);
  });
});
