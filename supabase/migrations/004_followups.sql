-- =============================================================================
-- 004 · Follow-ups & activity log
--   One table for scheduled follow-ups (open: done_at is null) and the lead's
--   activity history (done). WhatsApp messages sent from the CRM are logged here
--   as completed 'whatsapp' activities.
-- =============================================================================

create type public.followup_kind as enum ('call', 'whatsapp', 'visit', 'meeting', 'email');

create table public.follow_ups (
  id          uuid primary key default gen_random_uuid(),
  lead_id     uuid not null references public.leads (id) on delete cascade,
  branch_id   smallint not null references public.branches (id),
  kind        public.followup_kind not null default 'call',
  due_at      timestamptz not null,
  note        text check (note is null or length(note) <= 1000),
  assigned_to uuid references public.profiles (id) on delete set null default auth.uid(),
  done_at     timestamptz,
  outcome     text check (outcome is null or length(outcome) <= 1000),
  done_by     uuid references public.profiles (id) on delete set null,
  created_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create index follow_ups_open_idx on public.follow_ups (assigned_to, due_at) where done_at is null;
create index follow_ups_branch_open_idx on public.follow_ups (branch_id, due_at) where done_at is null;
create index follow_ups_lead_idx on public.follow_ups (lead_id, due_at desc);
create index follow_ups_created_by_idx on public.follow_ups (created_by);
create index follow_ups_done_by_idx on public.follow_ups (done_by);

alter table public.follow_ups enable row level security;

-- Same people who work leads work their follow-ups.
create policy follow_ups_select on public.follow_ups for select to authenticated
  using ((select private.has_branch_access(branch_id)));
create policy follow_ups_insert on public.follow_ups for insert to authenticated
  with check ((select private.can_write(branch_id, '{branch_manager,sales_exec,engineer}')));
create policy follow_ups_update on public.follow_ups for update to authenticated
  using ((select private.can_write(branch_id, '{branch_manager,sales_exec,engineer}')))
  with check ((select private.can_write(branch_id, '{branch_manager,sales_exec,engineer}')));
-- Only open follow-ups can be deleted, by their creator or a manager. History stays.
create policy follow_ups_delete on public.follow_ups for delete to authenticated
  using (
    done_at is null
    and (select private.can_write(branch_id, '{branch_manager,sales_exec,engineer}'))
    and (created_by = (select auth.uid()) or (select private.has_role('{super_admin,branch_manager}')))
  );

create or replace function private.guard_follow_ups()
returns trigger language plpgsql set search_path = '' as $$
begin
  if private.guards_off() then return new; end if;
  -- Branch always comes from the lead, so a follow-up can't leak across branches.
  new.branch_id := private.lead_branch(new.lead_id);
  if new.branch_id is null then raise exception 'Lead not found'; end if;

  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
    if new.done_at is not null then
      new.done_at := now();
      new.done_by := auth.uid();
    else
      new.done_by := null;
    end if;
  else
    new.lead_id := old.lead_id;
    new.branch_id := old.branch_id;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    if old.done_at is not null then
      -- Completed activities are history: only the outcome text can be corrected.
      new.kind := old.kind;
      new.due_at := old.due_at;
      new.assigned_to := old.assigned_to;
      new.done_at := old.done_at;
      new.done_by := old.done_by;
    elsif new.done_at is not null then
      new.done_at := now();
      new.done_by := auth.uid();
    end if;
  end if;

  if new.assigned_to is distinct from (case when tg_op = 'UPDATE' then old.assigned_to end)
     and not private.is_branch_member(new.assigned_to, new.branch_id) then
    raise exception 'Follow-up owner must be an active member of this branch';
  end if;
  return new;
end $$;
create trigger follow_ups_guard before insert or update on public.follow_ups
  for each row execute function private.guard_follow_ups();

revoke all on function private.guard_follow_ups() from public, anon;

alter publication supabase_realtime add table public.follow_ups;
