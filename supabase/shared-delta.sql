-- Reuse the existing membership-checked projections. Omitted payloads are
-- referenced by their digest, so removals and reordering need no tombstones.
begin;
create or replace function public.get_shared_delta(shared_lib uuid, known text[] default '{}')
returns jsonb language sql stable security invoker set search_path='' as $$
 with source as materialized (
   select 1 as kind, public.get_shared_filaments(shared_lib) as rows
   union all select 2, public.get_shared_bookings(shared_lib)
 ), entries as materialized (
   select kind,ord,value,encode(sha256(convert_to(value::text,'UTF8')),'hex') as digest
   from source cross join lateral jsonb_array_elements(rows) with ordinality a(value,ord)
 ), seen as (select distinct unnest(known) as digest)
 select jsonb_build_object('version',1,'rows',coalesce(jsonb_agg(case when seen.digest is null
     then jsonb_build_array(kind,e.digest,e.value) else jsonb_build_array(kind,e.digest) end
     order by kind,ord),'[]'::jsonb))
 from entries e left join seen using(digest);
$$;
revoke all on function public.get_shared_delta(uuid,text[]) from public,anon;
grant execute on function public.get_shared_delta(uuid,text[]) to authenticated;
commit;
