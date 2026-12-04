-- Fleet planner (stage 2 of the robot fleet,
-- docs/superpowers/specs/2026-12-03-filo-planlayici-design.md): the template of
-- the "iş ertelendi" message (owner decision 8). In a file of its own: a new
-- enum value cannot be used in the transaction that adds it.
--
-- service_postponed: a committed job moved to another day; the owner learns
-- the new day again one day before (service_scheduled). ref_id: a key of its
-- own per move. A service message in the sense of docs/hukuk/kararlar.md H06.

alter type public.notification_template add value if not exists 'service_postponed';
