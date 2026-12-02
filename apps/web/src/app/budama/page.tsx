import type { Metadata } from "next";
import { PruningLink } from "@/components/pruning/pruning-link";
import { pruningLinkText } from "@/lib/i18n/messages/pruning-link";

// The worker's pruning link (İP22,
// docs/superpowers/specs/2026-12-02-budama-usta-baglantisi-design.md §3):
// /budama#<token>, without an account and without the portal's frame. The
// token stays in the fragment; the page posts it to /budama/veri.
export const metadata: Metadata = {
  title: pruningLinkText.title,
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function Page() {
  return <PruningLink />;
}
