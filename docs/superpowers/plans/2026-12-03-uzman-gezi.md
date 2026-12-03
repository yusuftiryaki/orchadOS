# Expert and ops garden tour Implementation Plan

**Goal:** The expert and ops open the owner's 360° tour (panorama walking, map, time travel, tree markers, 3D world, descent with the water flow) on `/uzman/parsel/[parcelId]/gezi` and `/operasyon/parsel/[parcelId]/gezi`, visits in review included and labelled.

**Spec:** `docs/superpowers/specs/2026-12-03-uzman-gezi-design.md`.

**Architecture:**
- **Data (`lib/portal/data.ts`):** `getTour(supabase, parcelId, { audience })`. The visit list comes from `tourVisitRows(supabase, parcelIds, audience)`: the owner gets `publishedVisits` exactly as today; staff get `published` plus the expert queue statuses (`processed`, `in_review`). `TourVisit.inReview` marks the latter. `signPanoramaImages` and `signWorldCloud` take the same `audience` so the staff path signs in-review panoramas while the owner path is unchanged.
- **Signing (`lib/portal/tour-sign.ts`):** `signStaffTourImages` / `signStaffTourWorld`: same per-request limit (50 ids) and URL lifetime (15 min, `SIGNED_URL_TTL_S`) as the owner's; signer scope `staff:<user id>` (`staffSignScope`), no demo counter, no public mirror. Server actions in `app/uzman/parsel/[parcelId]/gezi/actions.ts` accept a user who can open `uzman` or `operasyon`.
- **Viewer (`components/portal/tour.tsx`):** `audience: "owner" | "staff"` and, for staff, `section: "uzman" | "operasyon"`. Pure `tourMode()` (`lib/portal/tour-view.ts`) decides the tree link (owner: tree card; expert: the tree in the review of the visit on screen; ops: none) and signing. The visit picker (`tour-visit-picker.tsx`) labels in-review visits and shows "Bu ziyaret henüz yayımlanmadı". `?ziyaret=<id>` opens a visit.
- **Routes:** a shared server component `components/staff/staff-tour-page.tsx` used by both routes (`requireSection`); entry buttons on the expert parcel page, the ops parcel page, the expert visit review (header) and the tree review (tree head).
- **No migration:** staff already read every visit's rows and files (verified by the integration test). The reserved name `20261206200000_staff_tour.sql` stays unused.

**Tests:**
- Integration `tests/integration/staff-tour.test.ts` (portal fixture + an expert of the org + an expert of another org): staff tour lists the in-review visit with `inReview`, signs its panorama and the file reads back; the owner's tour and signing never return it; the other org's expert gets no tour, no URL and the storage API refuses the file.
- Unit: `tour-view.test.ts` (`tourMode`, `tourStart` with a visit id), `tour-visit-picker.test.tsx` and `tour-tree-panel` without a card link.
- E2E `tests/e2e/staff-tour.spec.ts`: the expert opens the tour from the parcel page, sees the in-review label, opens the 3D world.

**Docs:** `panorama-gezi.md`, `3d-dunya.md` §5 and §9, `kullanim-kilavuzu.md` (expert and ops), `haritalar.md`, `plan.md`.
