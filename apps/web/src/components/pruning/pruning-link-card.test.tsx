import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { pruningLinkCardText as T } from "@/lib/i18n/messages/pruning-link";
import {
  createLink,
  PruningLinkCard,
  PruningLinkCardView,
  type PruningLinkRow,
} from "./pruning-link-card";

// The owner's and back office's pruning link card (İP22,
// docs/superpowers/specs/2026-12-02-budama-usta-baglantisi-design.md §4).

vi.mock("@/lib/pruning/link-actions", () => ({
  createPruningLinkAction: async () => ({ ok: false, error: "failed" }),
  revokePruningLinkAction: async () => ({ ok: true }),
}));

const links: PruningLinkRow[] = [
  {
    id: "l1",
    createdRole: "owner",
    createdAt: "2026-12-01T09:00:00Z",
    expiresAt: "2027-03-31T21:00:00Z",
  },
  {
    id: "l2",
    createdRole: "ops",
    createdAt: "2026-11-20T09:00:00Z",
    expiresAt: "2027-03-31T21:00:00Z",
  },
];

const URL_ = `https://orchados.example/budama#${"a".repeat(64)}`;

describe("PruningLinkCard", () => {
  it("lists the active links with who made them and a revoke button", () => {
    const html = renderToStaticMarkup(
      <PruningLinkCard parcelId="p" available links={links} disabled={null} audience="owner" />,
    );
    expect(html).toContain(T.cardTitle);
    expect(html).toContain(T.create);
    expect(html).toContain(T.createdBy.you);
    expect(html).toContain(T.createdBy.ops);
    expect(html.split(T.revoke).length - 1).toBe(2);
    expect(html).not.toContain("disabled");
  });

  it("names the owner as such to back office", () => {
    const html = renderToStaticMarkup(
      <PruningLinkCard parcelId="p" available links={links} disabled={null} audience="ops" />,
    );
    expect(html).toContain(T.createdBy.owner);
    expect(html).not.toContain(T.createdBy.you);
  });

  it("disables the buttons with the reason for a demo visitor", () => {
    const html = renderToStaticMarkup(
      <PruningLinkCard parcelId="p" available links={links} disabled="demo" audience="owner" />,
    );
    expect(html).toContain(T.demoDisabled);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>[^<]*Bağlantı üret/);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>[^<]*İptal et/);
  });

  it("disables the buttons on a read-only parcel", () => {
    const html = renderToStaticMarkup(
      <PruningLinkCard
        parcelId="p"
        available={false}
        links={links}
        disabled="read_only"
        audience="owner"
      />,
    );
    expect(html).toContain(T.readOnlyDisabled);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>[^<]*Bağlantı üret/);
  });

  it("renders nothing without advice and without links", () => {
    const html = renderToStaticMarkup(
      <PruningLinkCard
        parcelId="p"
        available={false}
        links={[]}
        disabled={null}
        audience="owner"
      />,
    );
    expect(html).toBe("");
  });
});

describe("createLink", () => {
  it("calls the action and returns the URL with its QR as SVG", async () => {
    const create = vi.fn(async () => ({
      ok: true as const,
      url: URL_,
      expiresAt: "2027-03-31T21:00:00Z",
    }));
    const result = await createLink(create, "p");
    expect(create).toHaveBeenCalledWith("p");
    expect("created" in result && result.created.url).toBe(URL_);
    expect("created" in result && result.created.qrSvg).toMatch(/^<svg[\s\S]*<\/svg>\s*$/);
  });

  it("passes the action's error on", async () => {
    const result = await createLink(
      async () => ({ ok: false as const, error: "no_advice" as const }),
      "p",
    );
    expect(result).toEqual({ error: "no_advice" });
  });
});

describe("PruningLinkCardView after create", () => {
  it("shows the URL, the QR, WhatsApp and the once note", async () => {
    const result = await createLink(
      async () => ({ ok: true as const, url: URL_, expiresAt: "2027-03-31T21:00:00Z" }),
      "p",
    );
    if (!("created" in result)) throw new Error("expected a link");
    const html = renderToStaticMarkup(
      <PruningLinkCardView
        available
        links={links}
        disabled={null}
        audience="owner"
        created={result.created}
        error={null}
        pending={false}
        onCreate={() => {}}
        onClose={() => {}}
        onRevoke={() => {}}
      />,
    );
    expect(html).toContain(`value="${URL_}"`);
    expect(html).toContain("<svg");
    expect(html).toContain(T.onceNote);
    expect(html).toContain(T.copy);
    expect(html).toContain(`https://wa.me/?text=${encodeURIComponent(T.shareMessage(URL_))}`);
  });
});
