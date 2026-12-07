-- =============================================================================
-- 015: Annual maintenance contracts (AMC) and their scheduled visits.
--
--   amc_contracts   a term (start..end), a fee, what is covered, and how many
--                   visits a year; linked to an installation project or for a
--                   walk-in customer. Numbered AEP-AMC-2026-101 (AES- for AE Solar).
--                   A renewal is a new contract pointing at the one it renews.
--   amc_visits      generated evenly across the term when a contract is created;
--                   each is scheduled -> done (or skipped with a reason).
--                   Cancelling a contract skips the visits still scheduled.
-- =============================================================================

create type public.amc_status as enum ('active', 'cancelled');
create type public.amc_visit_status as enum ('scheduled', 'done', 'skipped');
create sequence public.amc_no_seq start 101;

create table public.amc_contracts (
  id               uuid primary key default gen_random_uuid(),
  contract_no      text not null unique,
  brand            public.brand not null default 'ae_power',
  branch_id        smallint not null references public.branches (id),
  project_id       uuid references public.projects (id) on delete set null,
  customer_name    text not null check (length(trim(customer_name)) between 1 and 200),
  phone            text check (phone is null or length(phone) <= 50),
  site_address     text check (site_address is null or length(site_address) <= 500),
  system_kw        numeric(8,2) check (system_kw is null or system_kw > 0),
  start_date       date not null,
  end_date         date not null,
  visits_per_year  smallint not null check (visits_per_year between 1 and 24),
  fee_pkr          numeric(12,2) not null default 0 check (fee_pkr >= 0),
  fee_received_on  date,
  fee_reference    text check (fee_reference is null or length(fee_reference) <= 200),
  scope            text check (scope is null or length(scope) <= 2000),
  status           public.amc_status not null default 'active',
  cancel_reason    text check (cancel_reason is null or length(cancel_reason) <= 500),
  cancelled_at     timestamptz,
  renewed_from     uuid unique references public.amc_contracts (id) on delete set null,
  created_by       uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (end_date > start_date and end_date <= start_date + 366 * 5)
);
create index amc_contracts_branch_idx on public.amc_contracts (branch_id, status, end_date);
create index amc_contracts_brand_idx on public.amc_contracts (brand, branch_id);
create index amc_contracts_project_idx on public.amc_contracts (project_id);
create index amc_contracts_created_by_idx on public.amc_contracts (created_by);

create table public.amc_visits (
  id           uuid primary key default gen_random_uuid(),
  contract_id  uuid not null references public.amc_contracts (id) on delete cascade,
  branch_id    smallint not null references public.branches (id),
  brand        public.brand not null default 'ae_power',
  visit_no     smallint not null,
  due_on       date not null,
  status       public.amc_visit_status not null default 'scheduled',
  assigned_to  uuid references public.profiles (id) on delete set null,
  done_on      date,
  done_by      uuid references public.profiles (id) on delete set null,
  notes        text check (notes is null or length(notes) <= 2000),
  created_at   timestamptz not null default now(),
  unique (contract_id, visit_no)
);
create index amc_visits_branch_due_idx on public.amc_visits (branch_id, due_on) where status = 'scheduled';
create index amc_visits_contract_idx on public.amc_visits (contract_id, due_on);
create index amc_visits_assigned_idx on public.amc_visits (assigned_to);
create index amc_visits_done_by_idx on public.amc_visits (done_by);

create or replace function private.amc_row(c uuid)
returns public.amc_contracts language sql stable security definer set search_path = '' as $$
  select * from public.amc_contracts where id = c
$$;

-- -----------------------------------------------------------------------------
-- Contracts
-- -----------------------------------------------------------------------------
create or replace function private.guard_amc_contracts()
returns trigger language plpgsql set search_path = '' as $$
declare
  pj public.projects;
  prev public.amc_contracts;
begin
  if tg_op = 'INSERT' then
    if new.project_id is not null then
      pj := private.project_row(new.project_id);
      if pj.id is null then raise exception 'Project not found'; end if;
      new.branch_id := pj.branch_id;
      new.brand := pj.brand;
      new.customer_name := coalesce(nullif(trim(new.customer_name), ''), pj.customer_name);
      new.phone := coalesce(new.phone, pj.phone);
      new.site_address := coalesce(new.site_address, pj.site_address);
      new.system_kw := coalesce(new.system_kw, pj.system_kw);
    end if;
    if new.renewed_from is not null then
      prev := private.amc_row(new.renewed_from);
      if prev.id is null then raise exception 'The contract being renewed was not found'; end if;
      if prev.branch_id <> new.branch_id or prev.project_id is distinct from new.project_id then
        raise exception 'A renewal must be for the same customer';
      end if;
      if new.start_date <= prev.start_date then raise exception 'A renewal must start after the contract it renews'; end if;
    end if;
    new.contract_no := private.brand_number('AEP-AMC-' || to_char(now(), 'YYYY') || '-' || nextval('public.amc_no_seq'), new.brand);
    new.status := 'active';
    new.cancelled_at := null;
    new.cancel_reason := null;
    if not private.guards_off() then
      new.created_by := auth.uid();
      new.created_at := now();
    end if;
  else
    -- Who, where and when are fixed; visits were scheduled from them.
    new.contract_no := old.contract_no;
    new.brand := old.brand;
    new.branch_id := old.branch_id;
    new.project_id := old.project_id;
    new.renewed_from := old.renewed_from;
    new.start_date := old.start_date;
    new.end_date := old.end_date;
    new.visits_per_year := old.visits_per_year;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    if old.status = 'cancelled' and not private.guards_off()
       and (new.status, new.fee_pkr, new.scope, new.customer_name, new.phone, new.site_address)
           is distinct from (old.status, old.fee_pkr, old.scope, old.customer_name, old.phone, old.site_address) then
      raise exception 'This contract is cancelled';
    end if;
    if new.status = 'cancelled' and old.status = 'active' then
      if coalesce(trim(new.cancel_reason), '') = '' then raise exception 'Give a reason for cancelling'; end if;
      new.cancelled_at := now();
    else
      new.cancelled_at := old.cancelled_at;
      new.cancel_reason := old.cancel_reason;
    end if;
  end if;
  if new.fee_received_on is not null and new.fee_received_on > current_date + 1 then
    raise exception 'Fee date cannot be in the future';
  end if;
  return new;
end $$;
create trigger amc_contracts_guard before insert or update on public.amc_contracts
  for each row execute function private.guard_amc_contracts();
create trigger amc_contracts_touch before update on public.amc_contracts
  for each row execute function private.touch_updated_at();

-- Visits spread evenly over the term, the first on the start date.
create or replace function private.on_amc_created()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  days integer := new.end_date - new.start_date + 1;
  n integer := greatest(1, round(new.visits_per_year * days / 365.0)::integer);
begin
  perform set_config('app.bypass_guards', 'on', true);
  insert into public.amc_visits (contract_id, branch_id, brand, visit_no, due_on)
  select new.id, new.branch_id, new.brand, i, new.start_date + floor(days * (i - 1)::numeric / n)::integer
  from generate_series(1, n) i;
  perform set_config('app.bypass_guards', 'off', true);
  return null;
end $$;
create trigger amc_contracts_created after insert on public.amc_contracts
  for each row execute function private.on_amc_created();

-- Cancelling skips what is still scheduled.
create or replace function private.on_amc_cancelled()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'cancelled' and old.status <> 'cancelled' then
    perform set_config('app.bypass_guards', 'on', true);
    update public.amc_visits set status = 'skipped', notes = coalesce(notes || ' · ', '') || 'Contract cancelled'
    where contract_id = new.id and status = 'scheduled';
    perform set_config('app.bypass_guards', 'off', true);
  end if;
  return null;
end $$;
create trigger amc_contracts_cancelled after update of status on public.amc_contracts
  for each row execute function private.on_amc_cancelled();

-- -----------------------------------------------------------------------------
-- Visits
-- -----------------------------------------------------------------------------
create or replace function private.guard_amc_visits()
returns trigger language plpgsql set search_path = '' as $$
declare
  c public.amc_contracts;
begin
  c := private.amc_row(new.contract_id);
  if c.id is null then raise exception 'Contract not found'; end if;
  new.branch_id := c.branch_id;
  new.brand := c.brand;
  if private.guards_off() then return new; end if;

  if c.status = 'cancelled' then raise exception 'This contract is cancelled'; end if;
  if tg_op = 'INSERT' then
    -- An extra visit within the contract.
    new.visit_no := coalesce((select max(visit_no) from public.amc_visits where contract_id = c.id), 0) + 1;
    new.status := 'scheduled';
    new.done_on := null;
    new.done_by := null;
    new.created_at := now();
    if new.due_on < c.start_date or new.due_on > c.end_date then
      raise exception 'Visits must fall within the contract (% to %)', c.start_date, c.end_date;
    end if;
  else
    new.contract_id := old.contract_id;
    new.visit_no := old.visit_no;
    new.created_at := old.created_at;
    if old.status <> 'scheduled' and new.status = old.status
       and (new.due_on, new.assigned_to, new.done_on) is distinct from (old.due_on, old.assigned_to, old.done_on) then
      raise exception 'This visit is already %', old.status;
    end if;
    if new.status is distinct from old.status then
      if old.status = 'scheduled' and new.status = 'done' then
        new.done_on := coalesce(new.done_on, current_date);
        new.done_by := auth.uid();
        if new.done_on > current_date then raise exception 'A visit cannot be done in the future'; end if;
        if new.done_on < c.start_date then raise exception 'A visit cannot be done before the contract starts'; end if;
      elsif old.status = 'scheduled' and new.status = 'skipped' then
        if coalesce(trim(new.notes), '') = '' then raise exception 'Say why the visit was skipped'; end if;
        new.done_on := null;
        new.done_by := null;
      elsif new.status = 'scheduled' and private.has_role('{super_admin,branch_manager}') then
        -- A manager reopens a visit marked done or skipped by mistake.
        new.done_on := null;
        new.done_by := null;
      else
        raise exception 'A visit cannot go from % to %', old.status, new.status;
      end if;
    elsif new.status = 'done' then
      new.done_on := old.done_on;
      new.done_by := old.done_by;
    end if;
    if new.due_on is distinct from old.due_on and (new.due_on < c.start_date or new.due_on > c.end_date) then
      raise exception 'Visits must fall within the contract (% to %)', c.start_date, c.end_date;
    end if;
  end if;
  if new.assigned_to is distinct from (case when tg_op = 'UPDATE' then old.assigned_to end)
     and not private.is_branch_member(new.assigned_to, new.branch_id) then
    raise exception 'Visits are assigned to active members of this branch';
  end if;
  return new;
end $$;
create trigger amc_visits_guard before insert or update on public.amc_visits
  for each row execute function private.guard_amc_visits();

-- -----------------------------------------------------------------------------
-- Row-level security
-- -----------------------------------------------------------------------------
alter table public.amc_contracts enable row level security;
alter table public.amc_visits    enable row level security;

-- Sales and support sell AMCs. Checked after the guard, so a linked project's branch is what counts.
create policy amc_select on public.amc_contracts for select to authenticated
  using ((select private.has_branch_access(branch_id)));
create policy amc_insert on public.amc_contracts for insert to authenticated
  with check ((select private.can_write(branch_id, '{branch_manager,sales_exec,support_agent}')));
create policy amc_update on public.amc_contracts for update to authenticated
  using ((select private.can_write(branch_id, '{branch_manager,sales_exec,support_agent}')))
  with check ((select private.can_write(branch_id, '{branch_manager,sales_exec,support_agent}')));
-- Only a mistaken contract with no completed visit can be deleted (managers).
create policy amc_delete on public.amc_contracts for delete to authenticated
  using (
    (select private.can_write(branch_id, '{branch_manager}'))
    and not exists (select 1 from public.amc_visits v where v.contract_id = amc_contracts.id and v.status = 'done')
  );

-- The service team runs visits.
create policy amc_visits_select on public.amc_visits for select to authenticated
  using ((select private.has_branch_access(branch_id)));
create policy amc_visits_insert on public.amc_visits for insert to authenticated
  with check ((select private.can_write((private.amc_row(contract_id)).branch_id, '{branch_manager,support_agent,engineer}')));
create policy amc_visits_update on public.amc_visits for update to authenticated
  using ((select private.can_write(branch_id, '{branch_manager,support_agent,engineer}')))
  with check ((select private.can_write(branch_id, '{branch_manager,support_agent,engineer}')));

revoke all on public.amc_contracts, public.amc_visits from anon;
grant select, insert, update, delete on public.amc_contracts to authenticated;
grant select, insert, update on public.amc_visits to authenticated;
revoke all on sequence public.amc_no_seq from anon;

revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;
