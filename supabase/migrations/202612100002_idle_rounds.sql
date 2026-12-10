-- Advance rounds even if all browsers close. Normal RPC calls drive the same
-- fixed 100 ms steps while phones and the projector are connected.
create extension if not exists pg_cron;

create function horns_private.tick_active()
returns void language plpgsql set search_path = '' as $$
declare
  room_code text;
  at_ms bigint;
begin
  for room_code in
    select code from horns_private.rooms
      where phase in ('countdown', 'playing')
      for update skip locked
  loop
    at_ms := horns_private.time_ms();
    perform horns_private.advance(room_code, at_ms);
    perform horns_private.publish(room_code, at_ms);
  end loop;
end
$$;

select cron.schedule('horns-tick-active-rounds', '1 second', 'select horns_private.tick_active()');
