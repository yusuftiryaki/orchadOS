// The run a visit's LiDAR products are shown from, for staff (docs/3d-dunya.md
// §9, §12): the staff world's cloud and the tree's 3D both pick with it, so
// the reviewer sees the same run in both. Pure (also used by tree-3d.ts).

// The cloud to show for a visit, of its clouds newest first: the one of the
// registration on the band (the run under review, or the newest run; see
// registration.ts registrationBand), so the reviewer looks at what is being
// decided; otherwise the visit's newest cloud (a run without a cloud yet, or
// clouds without a registration).
export function pickCloud<T extends { registrationId: string | null }>(
  clouds: T[],
  registrationId: string | null,
): T | null {
  return (
    (registrationId ? clouds.find((c) => c.registrationId === registrationId) : undefined) ??
    clouds[0] ??
    null
  );
}
