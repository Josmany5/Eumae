-- Eumae's plan cards — added 2026-12-20 (S7).
--
-- Paste this whole file into the Supabase dashboard for this project:
--   SQL Editor -> New query -> paste -> Run.
-- Running it twice is safe: every statement is `if not exists` / `create or
-- replace`, and nothing is dropped.
--
-- WHAT IT HOLDS. One row per plan Eumae staged: the card the person sees and
-- the server later approves, cancels or undoes (api/_tools/plans.ts, api/act.ts).
--   steps   the card's lines, exactly as api/_tools/dispatcher.ts built them
--   before  the item rows as they stood before an approved plan ran — Undo
--           puts them back (null until the plan runs)
--   status  pending → running → done | failed; pending → cancelled; done → undone
--   error   the plain sentence a failed plan is refused with
--   receipt what each step said when it ran; touched the items it changed
-- A plan is always the caller's own: `user_id` defaults to auth.uid() and the
-- policies below refuse any row whose user_id is not the caller, so another
-- person's plan cannot be read, approved, cancelled or undone from the browser
-- (every query in api/ also names user_id = the caller). `thread_id` keeps a
-- card to the chat it was staged in; a turn only picks up a plan whose user_id
-- is the caller and whose thread_id is its own thread.

create table if not exists public.plans (
  id         text primary key,          -- the app's own id: 'plan…'
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  thread_id  text,                      -- the chat the card sits in
  steps      jsonb not null default '[]'::jsonb,
  before     jsonb,                     -- row snapshots for Undo (after it ran)
  status     text not null default 'pending'
             check (status in ('pending', 'running', 'done', 'failed', 'cancelled', 'undone')),
  receipt    jsonb,
  touched    jsonb,
  error      text,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  ran_at     timestamptz
);

create index if not exists plans_user_thread on public.plans (user_id, thread_id, status);
create index if not exists plans_user_created on public.plans (user_id, created_at desc);

-- Lock: each person sees and changes only their own plans.
alter table public.plans enable row level security;

drop policy if exists own_rows on public.plans;
create policy own_rows on public.plans
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
