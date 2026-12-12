-- Tracks per-work reaction totals in the same transaction as the accepted write.
begin;
lock table public.spool_event_records in share row exclusive mode;

create table if not exists public.spool_event_reaction_log (
  singleton boolean primary key default true check(singleton),
  started_at timestamptz not null
);
create table if not exists public.spool_event_reaction_days (
  work_id text not null,
  day date not null,
  opening numeric not null,
  received numeric not null default 0,
  closing numeric not null,
  primary key (work_id, day)
);
alter table public.spool_event_reaction_log enable row level security;
alter table public.spool_event_reaction_days enable row level security;
revoke all on public.spool_event_reaction_log, public.spool_event_reaction_days
  from public, anon, authenticated;

create or replace function public.spool_event_reaction_count(record_value jsonb)
returns numeric language sql immutable set search_path='' as $$
  select coalesce(sum(case when jsonb_typeof(entry)='number'
    and (entry #>> '{}') ~ '^[0-9]+$' then (entry #>> '{}')::numeric else 0 end),0)
  from jsonb_each(case when jsonb_typeof(record_value->'counts')='object'
    then record_value->'counts' else '{}'::jsonb end) as counts(kind,entry);
$$;
revoke all on function public.spool_event_reaction_count(jsonb) from public, anon, authenticated;

with started as (
  insert into public.spool_event_reaction_log(singleton,started_at)
  values(true,clock_timestamp())
  on conflict(singleton) do nothing returning started_at
)
insert into public.spool_event_reaction_days(work_id,day,opening,closing)
select substr(records.key,11,length(records.key)-15),
  (started.started_at at time zone 'Asia/Tokyo')::date,total.amount,total.amount
from started cross join public.spool_event_records records
cross join lateral (select public.spool_event_reaction_count(records.value) amount) total
where records.key ~ '^reactions/[A-Za-z0-9_-]{1,90}[.]json$'
on conflict(work_id,day) do nothing;

create or replace function public.spool_event_log_reaction()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  record_key text;
  before_value jsonb;
  after_value jsonb;
  before_count numeric;
  after_count numeric;
  received_count numeric;
begin
  if tg_op <> 'INSERT' then
    record_key:=old.key;
    before_value:=old.value;
  end if;
  if tg_op <> 'DELETE' then
    record_key:=new.key;
    after_value:=new.value;
  end if;
  if record_key !~ '^reactions/[A-Za-z0-9_-]{1,90}[.]json$' then return null; end if;

  before_count:=public.spool_event_reaction_count(before_value);
  after_count:=public.spool_event_reaction_count(after_value);
  if before_count=after_count then return null; end if;
  -- Backup restores change the cumulative total without representing new reactions.
  received_count:=case when after_count=before_count+1
    and after_value->>'reactionReceipt' is not null
    and after_value->>'reactionReceipt' is distinct from before_value->>'reactionReceipt'
    then 1 else 0 end;
  insert into public.spool_event_reaction_days(work_id,day,opening,received,closing)
    values(substr(record_key,11,length(record_key)-15),(clock_timestamp() at time zone 'Asia/Tokyo')::date,
      before_count,received_count,after_count)
    on conflict(work_id,day) do update set
      received=spool_event_reaction_days.received+excluded.received,closing=excluded.closing;
  return null;
end;
$$;
revoke all on function public.spool_event_log_reaction() from public, anon, authenticated;
drop trigger if exists spool_event_log_reaction on public.spool_event_records;
create trigger spool_event_log_reaction after insert or update or delete on public.spool_event_records
  for each row execute function public.spool_event_log_reaction();

create or replace function public.spool_event_reaction_history(target_work text)
returns jsonb language sql stable security definer set search_path='' as $$
  with bounds as (
    select (started_at at time zone 'Asia/Tokyo')::date as first_day,
           (statement_timestamp() at time zone 'Asia/Tokyo')::date as today
    from public.spool_event_reaction_log where singleton
  ), dates as (
    select bounds.*, first_day + position as day
    from bounds cross join lateral generate_series(0,today-first_day) as page(position)
  ), rows as (
    select date.day, date.day=date.today as current, date.day=date.first_day as baseline,
      coalesce(entry.opening,previous.closing,0) as opening,
      coalesce(entry.received,0) as received,
      coalesce(entry.closing,previous.closing,0) as closing
    from dates date
    left join public.spool_event_reaction_days entry on entry.work_id=target_work and entry.day=date.day
    left join lateral (
      select history.closing from public.spool_event_reaction_days history
      where history.work_id=target_work and history.day<date.day order by history.day desc limit 1
    ) previous on entry.day is null
    where date.day>=date.first_day and target_work ~ '^[A-Za-z0-9_-]{1,90}$'
  )
  select jsonb_build_object('rows',coalesce(jsonb_agg(jsonb_build_object(
    'day',day,'today',current,'baseline',baseline,'opening',opening::text,'received',received::text,
    'closing',closing::text,'adjustment',(closing-opening-received)::text) order by day desc),'[]'::jsonb),
    'startedOn',(select first_day from bounds), 'today',(select today from bounds))
  from rows;
$$;
revoke all on function public.spool_event_reaction_history(text) from public, anon, authenticated;
grant execute on function public.spool_event_reaction_history(text) to service_role;
commit;
