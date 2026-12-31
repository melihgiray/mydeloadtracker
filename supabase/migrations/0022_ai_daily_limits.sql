-- 0022 - Count AI requests per athlete per day, so one account cannot run up
-- the model bill.
--
-- The count lives in Postgres because serverless instances share no memory.
-- Athletes get no direct access to the table: the only way to touch it is the
-- function below, which can only ever add one to the caller's own count.

create table if not exists public.ai_usage (
  user_id   uuid not null references auth.users (id) on delete cascade,
  day       date not null,
  surface   text not null check (surface in ('scan', 'coach', 'plan')),
  requests  integer not null check (requests > 0),
  primary key (user_id, day, surface)
);

-- RLS on with no policies: nothing is readable or writable through the API.
alter table public.ai_usage enable row level security;
revoke all on table public.ai_usage from anon, authenticated;

-- Returns true and counts the request when the athlete is under the limit,
-- false when they have reached it. One statement, so parallel requests cannot
-- both take the last slot. Days are UTC.
create or replace function public.consume_ai_request(p_surface text, p_limit integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_requests integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required.' using errcode = '42501';
  end if;
  if p_limit is null or p_limit < 1 then
    return false;
  end if;

  insert into public.ai_usage as usage (user_id, day, surface, requests)
  values (auth.uid(), (now() at time zone 'utc')::date, p_surface, 1)
  on conflict (user_id, day, surface) do update
    set requests = usage.requests + 1
    where usage.requests < p_limit
  returning usage.requests into v_requests;

  return v_requests is not null;
end;
$$;

revoke all on function public.consume_ai_request(text, integer) from public, anon;
grant execute on function public.consume_ai_request(text, integer) to authenticated;

comment on table public.ai_usage is
  'AI requests per athlete, UTC day and surface. Written only by consume_ai_request.';

notify pgrst, 'reload schema';
