-- Robot working hours 07:00-24:00, package N (owner notices,
-- docs/superpowers/specs/2026-12-06-calisma-saatleri-design.md §6): the two
-- new message templates. In a file of their own: a new enum value cannot be
-- used in the transaction that adds it (20261211100201_owner_robot_notices.sql
-- uses them).
--
-- robot_evening_notice: at 18:00 local, one message per owner listing that
--   evening's robot work on their parcels that runs past sunset.
-- robot_morning_summary: at 08:00 local, what became of last night's work
--   after sunset (done, continues, not done, a problem).
-- Service messages in the sense of docs/hukuk/kararlar.md H06.

alter type public.notification_template add value if not exists 'robot_evening_notice';
alter type public.notification_template add value if not exists 'robot_morning_summary';

-- superseded: a held message the morning summary replaced (the night's
-- service_completed / service_postponed of a request the summary lists); not
-- sent, not failed.
alter type public.notification_status add value if not exists 'superseded';
