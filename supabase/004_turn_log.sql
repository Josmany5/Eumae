-- Eumae's log — added 2026-12-24.
--
-- Paste this whole file into the Supabase dashboard for this project:
--   SQL Editor -> New query -> paste -> Run.
-- Running it twice is safe: every statement is `if not exists` / `create or
-- replace` / drop-then-create for the one policy, and no data is dropped.
--
-- WHAT IT HOLDS. One row per chat turn, for the accounts on the server's
-- LOG_EMAILS list only (the owner's own address when it is unset; see
-- api/_turnlog.ts). Everybody else's turns are never written here.
--   message      what the person typed (first 2,000 characters)
--   model        the model that answered, and the key asked for: 'gemini-3.8-flash (best)'
--   outcome      ok | card | refused | error | slow | too_many_rounds | empty
--   seconds      how long the turn took on the server
--   rounds       how many times the server asked Google
--   steps        one entry per round: the start of the model's words, Google's
--                finishReason, and every tool call with its arguments, whether
--                it ran (ok), was refused or threw, and the exact words sent back
--                to the model. The last round also carries the plan card's lines.
--   error        the exact upstream failure: HTTP status and Google's own body
--   search_used  whether Google grounded the turn in a web search
-- No key or token is ever stored: the server cuts anything shaped like one.
--
-- WHO CAN READ IT. Each signed-in person can read only their own rows (the one
-- policy below), which is what Settings -> Logs shows. Nobody the browser can
-- be may add, change or delete a row; only the server's service key writes.

create table if not exists public.turn_log (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  at          timestamptz not null default now(),
  thread_id   text,
  model       text,
  message     text,
  outcome     text,
  seconds     numeric,
  rounds      integer,
  steps       jsonb,
  error       text,
  search_used boolean
);

create index if not exists turn_log_user_at on public.turn_log (user_id, at desc);

alter table public.turn_log enable row level security;

drop policy if exists turn_log_read_own on public.turn_log;
create policy turn_log_read_own on public.turn_log
  for select
  to authenticated
  using (user_id = (select auth.uid()));

revoke all on table public.turn_log from public, anon, authenticated;
grant select on table public.turn_log to authenticated;
revoke insert, update, delete on table public.turn_log from anon, authenticated;
grant all on table public.turn_log to service_role;
