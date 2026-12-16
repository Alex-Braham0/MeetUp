-- pg_cron jobs (run after pg_cron extension is enabled)

create extension if not exists pg_cron;

select cron.schedule(
  'resolve-due-meets',
  '* * * * *',
  $$select resolve_due_meets()$$
);

select cron.schedule(
  'prune-telemetry',
  '0 4 * * *',
  $$delete from telemetry_points where ts < now() - interval '30 days'$$
);