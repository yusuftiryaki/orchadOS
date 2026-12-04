-- İP17 single-tree 3D (docs/superpowers/specs/2026-12-04-tek-agac-design.md §3.2):
-- the per-tree blocks of a visit's registered cloud (docs/arayuzler.md, "Ağaç
-- bulutları"), one asset per visit, for the 3D on the tree card. A kind of its
-- own beside world_cloud. The enum value is added in its own migration: a new
-- value cannot be used in the transaction that adds it (policies and functions
-- in 20261209100500, after the world_cloud precedent 20261107500000/500100).
alter type public.asset_kind add value if not exists 'tree_clouds';
