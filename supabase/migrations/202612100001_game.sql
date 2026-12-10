-- Prepared for Supabase. Apply only when moving the browser transport to Supabase.
create schema horns_private;
revoke all on schema horns_private from public, anon, authenticated;

create table horns_private.hosts (
  user_id uuid primary key references auth.users on delete cascade
);

create table horns_private.rooms (
  code text primary key check (code ~ '^[A-Z2-9]{5}$'),
  host_id uuid not null references horns_private.hosts(user_id) on delete cascade,
  duration integer not null default 20 check (duration between 5 and 60),
  arena text not null default 'medium' check (arena in ('small', 'medium', 'large')),
  phase text not null default 'lobby' check (phase in ('lobby', 'countdown', 'playing', 'finished')),
  round_id uuid,
  starts_ms bigint,
  ends_ms bigint,
  step_ms bigint,
  boundary integer,
  position double precision not null default 0,
  velocity double precision not null default 0,
  result jsonb
);

create table horns_private.players (
  code text not null references horns_private.rooms on delete cascade,
  color text not null check (color in ('blue', 'red')),
  user_id uuid not null,
  name text not null check (char_length(name) between 1 and 24),
  seen_ms bigint not null,
  ready boolean not null default false,
  sample_ms bigint,
  power double precision not null default 0 check (power between 0 and 1),
  seq bigint not null default -1,
  primary key (code, color),
  unique (code, user_id)
);

-- Realtime contains only the data displayed on the projector.
create table public.horns_screen (
  code text primary key references horns_private.rooms on delete cascade,
  state jsonb not null
);

alter table horns_private.hosts enable row level security;
alter table horns_private.rooms enable row level security;
alter table horns_private.players enable row level security;
alter table public.horns_screen enable row level security;
revoke all on public.horns_screen from public, anon, authenticated;
grant select on public.horns_screen to anon, authenticated;
create policy "Projector reads display state" on public.horns_screen for select to anon, authenticated using (true);
alter publication supabase_realtime add table public.horns_screen;

create function horns_private.time_ms()
returns bigint language sql volatile set search_path = '' as $$
  select floor(extract(epoch from pg_catalog.clock_timestamp()) * 1000)::bigint
$$;

create function horns_private.intensity(p horns_private.players, at_ms bigint)
returns double precision language sql immutable set search_path = '' as $$
  select case when not p.ready or p.sample_ms is null or p.sample_ms > at_ms then 0
    else p.power * greatest(0, 1 - greatest(0, at_ms - p.sample_ms - 250) / 400.0) end
$$;

create function horns_private.advance(p_code text, at_ms bigint)
returns horns_private.rooms language plpgsql set search_path = '' as $$
declare
  r horns_private.rooms;
  blue horns_private.players;
  red horns_private.players;
  diff double precision;
  pressure double precision;
  winner text;
  reason text;
  ended_ms bigint;
begin
  select * into r from horns_private.rooms where code = p_code for update;
  if not found or r.phase not in ('countdown','playing') or at_ms < r.starts_ms then return r; end if;
  if r.phase = 'playing' and r.step_ms + 100 > least(at_ms, r.ends_ms) and at_ms < r.ends_ms then return r; end if;
  r.phase := 'playing';

  select * into blue from horns_private.players where code = p_code and color = 'blue';
  select * into red from horns_private.players where code = p_code and color = 'red';
  while r.step_ms + 100 <= least(at_ms, r.ends_ms) loop
    r.step_ms := r.step_ms + 100;
    diff := horns_private.intensity(blue, r.step_ms) - horns_private.intensity(red, r.step_ms);
    pressure := sign(diff) * greatest(0, abs(diff) - 0.09);
    r.velocity := greatest(-325, least(325, r.velocity * 0.65 + pressure * 125));
    r.position := r.position + r.velocity * 0.1;

    if abs(r.position) >= r.boundary then
      r.position := sign(r.position) * r.boundary;
      winner := case when r.position > 0 then 'blue' else 'red' end;
      reason := 'ring';
      ended_ms := r.step_ms;
      exit;
    end if;
  end loop;

  if reason is null and at_ms >= r.ends_ms then
    winner := case when abs(r.position) <= r.boundary * 0.08 then null when r.position > 0 then 'blue' else 'red' end;
    reason := case when winner is null then 'draw' else 'time' end;
    ended_ms := r.ends_ms;
  end if;
  if reason is not null then
    r.phase := 'finished';
    r.result := jsonb_build_object('winner', winner, 'reason', reason, 'at', ended_ms);
  end if;

  update horns_private.rooms
    set phase = r.phase, step_ms = r.step_ms, position = r.position, velocity = r.velocity, result = r.result
    where code = p_code;
  return r;
end
$$;

create function horns_private.publish(p_code text, at_ms bigint)
returns jsonb language plpgsql set search_path = '' as $$
declare
  r horns_private.rooms;
  players jsonb;
  display_state jsonb;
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
  on conflict (code) do update set state = excluded.state where s.state is distinct from excluded.state;
  return display_state;
end
$$;

create function public.horns_create(p_duration integer default 20, p_arena text default 'medium')
returns text language plpgsql security definer set search_path = '' as $$
declare
  new_code text;
  inserted_code text;
  chars constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  if not exists (select 1 from horns_private.hosts where user_id = auth.uid())
      or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Требуется аккаунт ведущего' using errcode = '42501';
  end if;
  if p_duration is null or p_duration not between 5 and 60 or p_arena is null or p_arena not in ('small', 'medium', 'large') then
    raise exception 'Проверь длительность и размер арены' using errcode = '22023';
  end if;
  loop
    select string_agg(substr(chars, 1 + floor(random() * length(chars))::integer, 1), '')
      into new_code from generate_series(1, 5);
    insert into horns_private.rooms(code, host_id, duration, arena)
      values (new_code, auth.uid(), p_duration, p_arena)
      on conflict (code) do nothing returning code into inserted_code;
    exit when inserted_code is not null;
  end loop;
  perform horns_private.publish(new_code, horns_private.time_ms());
  return new_code;
end
$$;

create function public.horns_room(p_code text, p_action text default 'view', p_body jsonb default '{}')
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r horns_private.rooms;
  player horns_private.players;
  actor uuid := auth.uid();
  at_ms bigint;
  is_host boolean;
  seat text;
  guest_name text;
  input_seq bigint;
  input_power double precision;
  input_ready boolean;
  duration_s integer;
  arena_size text;
begin
  if p_action is distinct from 'view' and actor is null then
    raise exception 'Войди в комнату' using errcode = '42501';
  end if;
  select * into r from horns_private.rooms where code = p_code for update;
  if not found then raise exception 'Комната не найдена' using errcode = 'P0002'; end if;
  at_ms := horns_private.time_ms();
  r := horns_private.advance(p_code, at_ms);
  is_host := coalesce(r.host_id = actor, false) and not coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false);
  select * into player from horns_private.players where code = p_code and user_id = actor;
  seat := player.color;

  if p_action = 'join' then
    if seat is null then
      guest_name := btrim(regexp_replace(p_body ->> 'name', '\s+', ' ', 'g'));
      if guest_name is null or char_length(guest_name) not between 1 and 24 then
        raise exception 'Введи имя до 24 символов' using errcode = '22023';
      end if;
      select candidate into seat from unnest(array['blue','red']) with ordinality as slots(candidate, priority)
        where not exists (select 1 from horns_private.players where code = p_code and color = candidate)
        order by priority limit 1;
      if seat is null then raise exception 'Оба места заняты'; end if;
      if r.phase <> 'lobby' then raise exception 'Дождись новой пары'; end if;
      insert into horns_private.players(code, color, user_id, name, seen_ms) values (p_code, seat, actor, guest_name, at_ms);
    end if;

  elsif p_action = 'signal' then
    if seat is null then raise exception 'Твоё место освобождено' using errcode = '42501'; end if;
    input_seq := (p_body ->> 'seq')::bigint;
    if (p_body ->> 'roundId') is not distinct from r.round_id::text and input_seq > player.seq then
      input_ready := coalesce(p_body -> 'ready' = 'true'::jsonb, false);
      input_power := case when jsonb_typeof(p_body -> 'power') = 'number' then greatest(0, least(1, (p_body ->> 'power')::numeric)) else 0 end;
      update horns_private.players
        set seen_ms = at_ms, seq = input_seq, ready = input_ready,
          sample_ms = case when r.phase = 'playing' and input_ready then at_ms end,
          power = case when r.phase = 'playing' and input_ready then input_power else 0 end
        where code = p_code and color = seat;
    end if;

  elsif p_action is distinct from 'view' then
    if not is_host then raise exception 'Это действие доступно ведущему' using errcode = '42501'; end if;
    case p_action
      when 'settings' then
        if r.phase not in ('lobby','finished') then raise exception 'Настройки зафиксированы до конца раунда'; end if;
        duration_s := (p_body ->> 'duration')::integer;
        arena_size := p_body ->> 'arena';
        if duration_s is null or duration_s not between 5 and 60 or arena_size is null or arena_size not in ('small', 'medium', 'large') then
          raise exception 'Проверь длительность и размер арены' using errcode = '22023';
        end if;
        update horns_private.rooms set duration = duration_s, arena = arena_size where code = p_code;
      when 'release' then
        if r.phase <> 'lobby' then raise exception 'Освободи место до старта'; end if;
        delete from horns_private.players where code = p_code and color = p_body ->> 'color';
      when 'start' then
        if r.phase not in ('lobby','finished') then raise exception 'Раунд уже идёт'; end if;
        if (select count(*) from horns_private.players where code = p_code and ready and at_ms - seen_ms < 1800) <> 2 then
          raise exception 'Оба игрока должны пройти проверку движения';
        end if;
        update horns_private.rooms
          set phase = 'countdown', round_id = gen_random_uuid(), starts_ms = at_ms + 3000,
            ends_ms = at_ms + 3000 + duration * 1000, step_ms = at_ms + 3000,
            boundary = case arena when 'small' then 650 when 'medium' then 1000 else 1350 end,
            position = 0, velocity = 0, result = null
          where code = p_code;
        update horns_private.players set power = 0, sample_ms = null where code = p_code;
      when 'abort', 'reset' then
        if p_action = 'abort' and r.phase not in ('countdown','playing') then raise exception 'Раунд уже завершён'; end if;
        if p_action = 'reset' and r.phase <> 'finished' then raise exception 'Смена пары доступна после результата'; end if;
        if p_action = 'reset' then delete from horns_private.players where code = p_code; seat := null; end if;
        update horns_private.rooms
          set phase = 'lobby', round_id = null, starts_ms = null, ends_ms = null,
            step_ms = null, boundary = null, position = 0, velocity = 0, result = null
          where code = p_code;
      else raise exception 'Действие не найдено';
    end case;
  end if;

  select * into strict r from horns_private.rooms where code = p_code;
  return horns_private.publish(p_code, at_ms) || jsonb_build_object(
    'settings', jsonb_build_object('duration', r.duration, 'arena', r.arena),
    'now', at_ms, 'you', seat, 'host', is_host
  );
end
$$;

revoke execute on function public.horns_create(integer, text) from public, anon, authenticated;
revoke execute on function public.horns_room(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.horns_create(integer, text) to authenticated;
grant execute on function public.horns_room(text, text, jsonb) to anon, authenticated;
