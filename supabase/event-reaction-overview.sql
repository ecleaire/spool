-- Sparse per-work points keep the Administrator's combined view to one request.
begin;
create or replace function public.spool_event_reaction_overview()
returns jsonb language sql stable security definer set search_path='' as $$
  with bounds as (
    select (started_at at time zone 'Asia/Tokyo')::date as first_day,
      (statement_timestamp() at time zone 'Asia/Tokyo')::date as today
    from public.spool_event_reaction_log where singleton
  )
  select jsonb_build_object('startedOn',bounds.first_day,'today',bounds.today,'points',coalesce((
    select jsonb_agg(jsonb_build_object(
      'workId',work_id,'day',day,'opening',opening::text,'received',received::text,'closing',closing::text
    ) order by work_id,day)
    from public.spool_event_reaction_days
    where day between bounds.first_day and bounds.today
  ),'[]'::jsonb))
  from bounds;
$$;
revoke all on function public.spool_event_reaction_overview() from public, anon, authenticated;
grant execute on function public.spool_event_reaction_overview() to service_role;
commit;
