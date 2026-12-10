-- Host accounts can reopen their rooms on another device. The projector gets an
-- increasing revision so delayed network responses cannot rewind its state.
alter table horns_private.rooms
  add column created_at timestamptz not null default now();

create index horns_rooms_by_host on horns_private.rooms(host_id, created_at desc);

alter table public.horns_screen add column version bigint not null default 0;

create or replace function horns_private.publish(p_code text, at_ms bigint)
returns jsonb language plpgsql set search_path = '' as $$
declare
  r horns_private.rooms;
  players jsonb;
  display_state jsonb;
  display_version bigint;
begin
  select * into strict r from horns_private.rooms where code = p_code;
  select jsonb_object_agg(p.color, jsonb_build_object(
    'name', p.name,
    'connected', at_ms - p.seen_ms < 1800,
    'ready', p.ready and at_ms - p.seen_ms < 1800,
    'power', case when r.phase = 'playing' then horns_private.intensity(p, at_ms) else 0 end
  )) into players from horns_private.players as p where p.code = p_code;

  display_state := jsonb_build_object(
    'code', r.code, 'phase', r.phase,
    'players', '{"blue":null,"red":null}'::jsonb || coalesce(players, '{}'::jsonb),
    'round', case when r.round_id is not null then jsonb_build_object(
      'id', r.round_id, 'startsAt', r.starts_ms, 'endsAt', r.ends_ms,
      'position', r.position / r.boundary, 'result', r.result
    ) end
  );
  insert into public.horns_screen as s (code, state) values (p_code, display_state)
  on conflict (code) do update set state = excluded.state, version = s.version + 1
    where s.state is distinct from excluded.state;
  select version into strict display_version from public.horns_screen where code = p_code;
  return display_state || jsonb_build_object('version', display_version);
end
$$;

create function public.horns_host_rooms()
returns table(code text, phase text, duration integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from horns_private.hosts where user_id = auth.uid())
      or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'У этого аккаунта нет прав ведущего' using errcode = '42501';
  end if;

  return query
    select r.code, r.phase, r.duration
    from horns_private.rooms as r
    where r.host_id = auth.uid()
    order by r.created_at desc, r.code
    limit 50;
end
$$;

revoke execute on function public.horns_host_rooms() from public, anon, authenticated;
grant execute on function public.horns_host_rooms() to authenticated;
