import type { Database } from "@/lib/database.types";

export type OrgRole = Database["public"]["Enums"]["org_role"];
export type ParcelRole = Database["public"]["Enums"]["parcel_role"];

export interface UserRoles {
  orgRoles: OrgRole[];
  parcelRoles: ParcelRole[];
  // The user has a customer (owner) profile: my_owner_profile() returns a row.
  // A self-service customer has one before any parcel is theirs.
  customer: boolean;
}

// URL segment of each section, in the order they are offered to the user.
export const SECTIONS = ["portal", "uzman", "ofis", "operasyon"] as const;
export type Section = (typeof SECTIONS)[number];

// Which roles open which section. Org roles come from `membership`, parcel
// roles from `parcel_access`, `customer` from the owner profile. Data
// visibility inside a section is still decided by row level security, not by
// this table.
export const SECTION_ACCESS: Record<
  Section,
  { org: OrgRole[]; parcel: ParcelRole[]; customer?: true }
> = {
  portal: { org: [], parcel: ["owner", "viewer"], customer: true },
  uzman: { org: ["expert"], parcel: [] },
  ofis: { org: ["field_staff", "ops"], parcel: [] },
  operasyon: { org: ["ops"], parcel: [] },
};

export function isSection(value: string): value is Section {
  return (SECTIONS as readonly string[]).includes(value);
}

export function canAccessSection(roles: UserRoles, section: Section): boolean {
  const rule = SECTION_ACCESS[section];
  return (
    rule.org.some((role) => roles.orgRoles.includes(role)) ||
    rule.parcel.some((role) => roles.parcelRoles.includes(role)) ||
    (rule.customer === true && roles.customer)
  );
}

export function accessibleSections(roles: UserRoles): Section[] {
  return SECTIONS.filter((section) => canAccessSection(roles, section));
}

// Landing section after login: the first one the user can open, or null.
export function defaultSection(roles: UserRoles): Section | null {
  return accessibleSections(roles)[0] ?? null;
}

// The fleet map (/operasyon/filo) is the one operations screen field staff
// open too (spec 2026-12-04-filo-haritasi-design.md §4.1): the org roles that
// read robot_state. Owners and viewers never.
export const FLEET_ROLES: readonly OrgRole[] = ["ops", "field_staff"];

export function canSeeFleet(roles: UserRoles): boolean {
  return FLEET_ROLES.some((role) => roles.orgRoles.includes(role));
}

// The section links of the signed-in frame. Field staff (not ops) also get
// the fleet map, the one operations screen they open, current while they are
// in the operations frame (which then holds only that screen).
export interface ShellLink {
  href: string;
  key: Section | "fleet";
  current: boolean;
}

export const FLEET_PATH = "/operasyon/filo";

export function shellLinks(roles: UserRoles, current: Section): ShellLink[] {
  const links: ShellLink[] = accessibleSections(roles).map((s) => ({
    href: `/${s}`,
    key: s,
    current: s === current,
  }));
  if (!canAccessSection(roles, "operasyon") && canSeeFleet(roles)) {
    links.push({ href: FLEET_PATH, key: "fleet", current: current === "operasyon" });
  }
  return links;
}
