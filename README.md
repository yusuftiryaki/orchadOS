# Screenshots: root-zone-v2 (PR #263)

Tree card 3D of the demo tour tree S3-6 (parcel A, synthetic data), soil and
root zone switched on, "Bu nedir?" opened. Local Supabase with
`pnpm db:demo-tour --profile test`; production build; Chromium (SwiftShader),
device scale 2. Desktop 1440 x 900, phone 390 x 844. The species, irrigation
and crown changes below were made **only in the local database** with SQL and
restored afterwards; nothing of it is committed.

For each case: `*-3d.png` is the viewer with the fixed label, the scene words
and the legend; `*-panel.png` is the takeaway, legend and the full
"Bu nedir?" text with the practical note.

| Files | Case | Label line 2 | Practical note extra |
| --- | --- | --- | --- |
| `a-pistachio-*` | Unchanged demo tree (parcel species Antep fıstığı, irrigated, crown ≈ 4.5 m) | root-zone-v2 · Antep fıstığı | none (pistachio irrigated base, new closing) |
| `b-limon-*` | `tree.species = 'limon'` | root-zone-v2 · Limon | `note_extra_citrus_shallow`; rootstock sentence in the explanation |
| `c-ceviz-crown-11m-*` | `tree.species = 'ceviz'` and the visit's `crown_diameter` set to 11 m (irrigated: R1 5.5, D2 2.2; block radius 6.1 m, depth 2.8 m) | root-zone-v2 · Ceviz | `note_extra_walnut`; "aşılıysa" rootstock sentence |
| `d-diger-*` | `tree.species = 'diger'` | root-zone-v2 · genel meyve ağacı | `note_extra_generic`; generic explanation |
| `e-pistachio-in-rainfed-olive-parcel-*` | Tree `antep_fistigi`, parcel `species = 'zeytin'`, `irrigation = 'rainfed'` | root-zone-v2 · Antep fıstığı | `note_extra_mixed_rainfed` (pistachio rainfed base, "dalların uçlarının altına denk gelen geniş bir halka") |

The synthetic tree's point cloud stays the size it was scanned at; in `c` only
the crown measurement was enlarged, so the walnut zone is much wider than the
drawn tree.
