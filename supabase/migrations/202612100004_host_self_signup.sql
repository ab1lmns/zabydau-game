-- A confirmed email account can host. Anonymous guests keep the same rights.
create function horns_private.email_host()
returns uuid language sql stable set search_path = '' as $$
  select id from auth.users
    where id = auth.uid() and email is not null and email_confirmed_at is not null
      and not coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false)
$$;

create or replace function public.horns_create(p_duration integer default 20, p_arena text default 'medium')
returns text language plpgsql security definer set search_path = '' as $$
declare
  host_user uuid := horns_private.email_host();
  new_code text;
  inserted_code text;
  chars constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  if host_user is null then
    raise exception 'Войди с подтверждённой почтой, чтобы создать комнату' using errcode = '42501';
  end if;
  if p_duration is null or p_duration not between 5 and 60 or p_arena is null or p_arena not in ('small', 'medium', 'large') then
    raise exception 'Проверь длительность и размер арены' using errcode = '22023';
  end if;

  insert into horns_private.hosts(user_id) values (host_user) on conflict do nothing;

  loop
    select string_agg(substr(chars, 1 + floor(random() * length(chars))::integer, 1), '')
      into new_code from generate_series(1, 5);
    insert into horns_private.rooms(code, host_id, duration, arena)
      values (new_code, host_user, p_duration, p_arena)
      on conflict (code) do nothing returning code into inserted_code;
    exit when inserted_code is not null;
  end loop;
  perform horns_private.publish(new_code, horns_private.time_ms());
  return new_code;
end
$$;

create or replace function public.horns_host_rooms()
returns table(code text, phase text, duration integer)
language plpgsql stable security definer set search_path = '' as $$
declare
  host_user uuid := horns_private.email_host();
begin
  if host_user is null then
    raise exception 'Войди с подтверждённой почтой, чтобы открыть свои комнаты' using errcode = '42501';
  end if;

  return query
    select r.code, r.phase, r.duration
    from horns_private.rooms as r
    where r.host_id = host_user
    order by r.created_at desc, r.code
    limit 50;
end
$$;
