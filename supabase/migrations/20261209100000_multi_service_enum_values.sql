-- Multi-service robot fleet (docs/superpowers/specs/2026-12-03-coklu-hizmet-design.md
-- §5.5): the template of the "robot sağlanamadı" message. In a file of its
-- own: a new enum value cannot be used in the transaction that adds it.
--
-- service_unavailable: no robot for a committed hourly rental (the window
-- never moves); no charge, ops offers a new time. ref_id: a key of its own.
-- A service message in the sense of docs/hukuk/kararlar.md H06.

alter type public.notification_template add value if not exists 'service_unavailable';
