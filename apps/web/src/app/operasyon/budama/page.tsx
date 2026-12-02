import { PruningTrial } from "@/components/pruning/pruning-trial";
import { PageHeader } from "@/components/ui/page-header";
import { requireSection } from "@/lib/auth/session";
import { pruningText } from "@/lib/i18n/messages/pruning";

// Pruning advice trial (İP22, docs/budama-onerisi.md): staff only, synthetic
// trees and a synthetic model. It reads no customer data and writes none.
export default async function Page() {
  await requireSection("operasyon");
  return (
    <main className="page">
      <PageHeader title={pruningText.title} lead={pruningText.lead} />
      <PruningTrial />
    </main>
  );
}
