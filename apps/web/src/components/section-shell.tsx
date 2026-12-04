import { signOut } from "@/app/actions";
import { AppShell } from "@/components/ui/app-shell";
import { shellLinks, type Section } from "@/lib/auth/roles";
import type { SessionUser } from "@/lib/auth/session";
import { t } from "@/lib/i18n";
import { fleetMapText } from "@/lib/i18n/messages/fleet-map";
import styles from "./section-shell.module.css";

// Frame of a signed-in section: the sections the user may open, the account
// and logout. The portal is the owner's shell; ofis, operasyon and uzman use
// the staff shell (components/ui/app-shell.tsx), compact throughout.
export function SectionShell({
  user,
  section,
  children,
}: {
  user: SessionUser;
  section: Section;
  children: React.ReactNode;
}) {
  const links = shellLinks(user.roles, section);
  const initial = (user.email ?? "?").slice(0, 1).toLocaleUpperCase("tr-TR");

  return (
    <AppShell
      variant={section === "portal" ? "portal" : "staff"}
      // Staff screens are dense desktop work (docs/tasarim-sistemi.md §Personel).
      dense={section !== "portal"}
      navLabel={t.nav.sections}
      nav={links.map((l) => ({
        href: l.href,
        label: l.key === "fleet" ? fleetMapText.nav : t.sections[l.key],
        current: l.current,
      }))}
      account={
        <>
          <span className={styles.avatar} aria-hidden>
            {initial}
          </span>
          <span className={styles.email} data-testid="user-email">
            {user.email}
          </span>
          <form action={signOut}>
            <button className="button button-secondary button-sm" type="submit">
              {t.nav.logout}
            </button>
          </form>
        </>
      }
    >
      {children}
    </AppShell>
  );
}
