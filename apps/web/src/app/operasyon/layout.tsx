import { forbidden } from "next/navigation";
import { OpsNav } from "@/components/operations/ops-nav";
import styles from "@/components/operations/ops-layout.module.css";
import { SectionShell } from "@/components/section-shell";
import { canAccessSection, canSeeFleet } from "@/lib/auth/roles";
import { requireUser } from "@/lib/auth/session";

// Ops open every operations screen. Field staff open only the fleet map
// (/operasyon/filo, spec 2026-12-04-filo-haritasi-design.md §4.1): they get
// the frame with that one link, and every other page still answers 403
// because each page calls requireSection("operasyon") itself (a layout is not
// re-rendered on every navigation, so it is never the only gate; a unit test
// checks every page does).
export default async function Layout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const ops = canAccessSection(user.roles, "operasyon");
  if (!ops && !canSeeFleet(user.roles)) forbidden();
  return (
    <SectionShell user={user} section="operasyon">
      <div className={styles.layout}>
        <div className={styles.nav}>
          <OpsNav fleetOnly={!ops} />
        </div>
        <div className={styles.content}>{children}</div>
      </div>
    </SectionShell>
  );
}
