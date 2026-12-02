-- IP22 pruning link for the worker (docs/budama-onerisi.md,
-- docs/superpowers/specs/2026-12-02-budama-usta-baglantisi-design.md §1): the
-- worker bundle of a pre-pruning winter scan (orchados.pruning_advice_link/1,
-- docs/arayuzler.md "Budama önerisi"). A kind of its own: parcel readers'
-- policies (asset_parcel_reader_kinds, authz.parcel_reader_media_object) do not
-- cover it; only the pruning link opens it. The enum value is added in its own
-- migration: a new value cannot be used in the transaction that adds it
-- (functions in 20261202100100).
alter type public.asset_kind add value if not exists 'pruning_advice';
