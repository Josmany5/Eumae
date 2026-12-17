-- Eumae's AI usage meter — added 2026-12-16.
--
-- Paste this whole file into the Supabase dashboard for this project:
--   SQL Editor -> New query -> paste -> Run.
-- Running it twice is safe: every statement is `if not exists` / `create or
-- replace`, and nothing is dropped.
--
-- WHAT IT HOLDS. One row per AI call that succeeded (a call that failed and
-- cost nothing writes nothing): who made it, when, which action and model,
-- the tokens / image tokens / characters / ground searches Google reported,
-- and what that call cost in dollars.
--
-- WHO CAN READ IT. Nobody but the server. Row-level security is on and there
-- are NO policies, and every privilege is revoked from `anon`,
-- `authenticated` and `public` — so a browser holding the project's public key
-- cannot read, add, change or delete a single row, not even the caller's own.
-- That is deliberate: the dollar column exists to enforce and audit the
-- allowance, and a "never show dollars" rule that a curious person can undo
-- from the browser console is not a rule. The app's meter comes from
-- /api/usage, which answers with a percentage and a refill date and nothing
-- else.
--
-- The only key that reads or writes this table is SUPABASE_SERVICE_ROLE_KEY.
-- It lives in the server's environment (Vercel), never in the built
-- JavaScript, and must never be given a VITE_ prefix.

create table if not exists public.ai_usage (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  at            timestamptz not null default now(),
  action        text not null,            -- 'chat' | 'chatStream' | 'speak' | 'generateImage'
  model         text not null,
  input_tokens  integer not null default 0,
  output_tokens integer not null default 0,
  cached_tokens integer not null default 0,
  images        integer not null default 0,
  audio_chars   integer not null default 0,
  searches      integer not null default 0,
  cost_usd      numeric(12, 6) not null default 0 check (cost_usd >= 0)
);

-- The two reads the server makes: one person's month, and the whole account's
-- search count for the free pool.
create index if not exists ai_usage_user_at on public.ai_usage (user_id, at desc);
create index if not exists ai_usage_at on public.ai_usage (at desc);

-- Lock: no direct access for anybody the browser can be.
alter table public.ai_usage enable row level security;
revoke all on table public.ai_usage from public, anon, authenticated;
grant all on table public.ai_usage to service_role;

-- One person's spend since a moment (the caller passes the start of the UTC
-- month). Sums live in the database so a month with more rows than PostgREST's
-- page size still adds up.
create or replace function public.ai_usage_month_cost(p_user uuid, p_since timestamptz)
returns numeric
language sql
stable
security invoker
set search_path = public
as $$
  select coalesce(sum(cost_usd), 0)::numeric
  from public.ai_usage
  where user_id = p_user and at >= p_since;
$$;

-- Every search the whole account made since a moment. Google's free search
-- pool is one per billing account shared by every user of this app, so the
-- count has to be across all rows, not one person's (see api/_usage.ts).
create or replace function public.ai_usage_search_count(p_since timestamptz)
returns bigint
language sql
stable
security invoker
set search_path = public
as $$
  select coalesce(sum(searches), 0)::bigint
  from public.ai_usage
  where at >= p_since;
$$;

revoke all on function public.ai_usage_month_cost(uuid, timestamptz) from public, anon, authenticated;
revoke all on function public.ai_usage_search_count(timestamptz) from public, anon, authenticated;
grant execute on function public.ai_usage_month_cost(uuid, timestamptz) to service_role;
grant execute on function public.ai_usage_search_count(timestamptz) to service_role;
