-- =============================================================================
-- 017: In-app notifications and an audit log.
--
--   notifications   one row per person per alert; only the recipient can read it
--                   (or mark it read / delete it). Written by triggers and by a
--                   pg_cron sweep every 15 minutes, never by users.
--     immediately:  ticket, lead or AMC visit assigned to you;
--                   stock of an item falls to its alert level (branch managers)
--     sweep:        ticket within 2 hours of its SLA; ticket past its SLA (in the
--                   last day); AMC visit that became overdue
--   audit_log       every insert, update and delete on the business tables: who,
--                   when, and old -> new for each changed column. Append-only;
--                   super admins see all, branch managers their branch.
-- =============================================================================

create extension if not exists pg_cron;

-- -----------------------------------------------------------------------------
-- Notifications
-- -----------------------------------------------------------------------------
create type public.notification_kind as enum (
  'ticket_assigned', 'lead_assigned', 'amc_visit_assigned', 'low_stock',
  'sla_warning', 'sla_breached', 'amc_visit_overdue'
);

create table public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles (id) on delete cascade,
  kind        public.notification_kind not null,
  title       text not null,
  body        text,
  href        text,
  dedupe_key  text,
  created_at  timestamptz not null default now(),
  read_at     timestamptz,
  unique (user_id, dedupe_key)
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_unread_idx on public.notifications (user_id) where read_at is null;

-- One alert to one active person; never to whoever caused it; repeats suppressed by key.
create or replace function private.notify(
  p_user uuid, p_kind public.notification_kind, p_title text, p_body text, p_href text, p_key text default null
) returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or p_user = auth.uid() then return; end if;
  if not exists (select 1 from public.profiles where id = p_user and is_active) then return; end if;
  insert into public.notifications (user_id, kind, title, body, href, dedupe_key)
  values (p_user, p_kind, left(p_title, 200), left(p_body, 500), p_href, p_key)
  on conflict (user_id, dedupe_key) do nothing;
end $$;

-- Branch managers of a branch (super admins when the branch has none).
create or replace function private.branch_managers(b smallint)
returns setof uuid language sql stable security definer set search_path = '' as $$
  select id from public.profiles where is_active and role = 'branch_manager' and branch_id = b
  union all
  select id from public.profiles where is_active and role = 'super_admin'
    and not exists (select 1 from public.profiles where is_active and role = 'branch_manager' and branch_id = b)
$$;

create or replace function private.on_ticket_assigned()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.assigned_to is not null and (tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to) then
    perform private.notify(new.assigned_to, 'ticket_assigned',
      'Ticket ' || new.ticket_no || ' assigned to you',
      new.customer_name || ' · ' || new.category::text || ' · ' || new.priority::text || ' priority',
      '/dashboard/support');
  end if;
  return null;
end $$;
create trigger tickets_notify after insert or update of assigned_to on public.tickets
  for each row execute function private.on_ticket_assigned();

create or replace function private.on_lead_assigned()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.assigned_to is not null and (tg_op = 'INSERT' or new.assigned_to is distinct from old.assigned_to) then
    perform private.notify(new.assigned_to, 'lead_assigned',
      'Lead assigned to you: ' || new.customer_name,
      new.phone || coalesce(' · ' || new.city, ''),
      '/dashboard/leads/' || new.id);
  end if;
  return null;
end $$;
create trigger leads_notify after insert or update of assigned_to on public.leads
  for each row execute function private.on_lead_assigned();

create or replace function private.on_amc_visit_assigned()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  c public.amc_contracts;
begin
  if new.assigned_to is not null and new.assigned_to is distinct from old.assigned_to and new.status = 'scheduled' then
    c := private.amc_row(new.contract_id);
    perform private.notify(new.assigned_to, 'amc_visit_assigned',
      'AMC visit assigned to you: ' || c.customer_name,
      'Visit ' || new.visit_no || ' on ' || to_char(new.due_on, 'DD Mon YYYY') || coalesce(' · ' || c.site_address, ''),
      '/dashboard/amc/' || c.id);
  end if;
  return null;
end $$;
create trigger amc_visits_notify after update of assigned_to on public.amc_visits
  for each row execute function private.on_amc_visit_assigned();

-- Stock crossing down to (or below) its alert level at a branch.
create or replace function private.on_stock_moved()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  lvl integer;
  after_qty integer;
  m uuid;
begin
  if new.qty_change >= 0 then return null; end if;
  select reorder_level into lvl from public.equipment_catalog where id = new.equipment_id;
  if coalesce(lvl, 0) <= 0 then return null; end if;
  after_qty := private.on_hand(new.branch_id, new.equipment_id);
  if after_qty <= lvl and after_qty - new.qty_change > lvl then
    for m in select private.branch_managers(new.branch_id) loop
      perform private.notify(m, 'low_stock',
        'Low stock: ' || private.item_label(new.equipment_id),
        after_qty || ' left at ' || (select city from public.branches where id = new.branch_id) || ' (alert level ' || lvl || ')',
        '/dashboard/stock');
    end loop;
  end if;
  return null;
end $$;
create trigger stock_movements_notify after insert on public.stock_movements
  for each row execute function private.on_stock_moved();

-- Time-based alerts, every 15 minutes.
create or replace function private.sweep_alerts()
returns void language plpgsql security definer set search_path = '' as $$
declare
  t record;
  v record;
  m uuid;
begin
  -- SLA within the next 2 hours: the assignee (or the branch managers if nobody has it).
  for t in
    select * from public.tickets
    where status in ('open', 'assigned', 'in_progress') and sla_due_at > now() and sla_due_at <= now() + interval '2 hours'
  loop
    for m in
      select t.assigned_to where t.assigned_to is not null
      union all
      select private.branch_managers(t.branch_id) where t.assigned_to is null
    loop
      perform private.notify(m, 'sla_warning', 'SLA due soon: ' || t.ticket_no,
        t.customer_name || ' · due ' || to_char(t.sla_due_at at time zone 'Asia/Karachi', 'HH24:MI DD Mon'),
        '/dashboard/support', 'sla_warn:' || t.id);
    end loop;
  end loop;
  -- SLA missed (in the last day): the assignee and the branch managers.
  for t in
    select * from public.tickets
    where status in ('open', 'assigned', 'in_progress') and sla_due_at <= now() and sla_due_at > now() - interval '1 day'
  loop
    perform private.notify(t.assigned_to, 'sla_breached', 'SLA missed: ' || t.ticket_no,
      t.customer_name || ' · was due ' || to_char(t.sla_due_at at time zone 'Asia/Karachi', 'HH24:MI DD Mon'),
      '/dashboard/support', 'sla_breach:' || t.id);
    for m in select private.branch_managers(t.branch_id) loop
      perform private.notify(m, 'sla_breached', 'SLA missed: ' || t.ticket_no,
        t.customer_name || ' · was due ' || to_char(t.sla_due_at at time zone 'Asia/Karachi', 'HH24:MI DD Mon'),
        '/dashboard/support', 'sla_breach:' || t.id);
    end loop;
  end loop;
  -- AMC visits that became overdue (due yesterday, still scheduled, contract active).
  for v in
    select vi.*, c.customer_name, c.id contract
    from public.amc_visits vi join public.amc_contracts c on c.id = vi.contract_id
    where vi.status = 'scheduled' and c.status = 'active'
      and vi.due_on = ((now() at time zone 'Asia/Karachi')::date - 1)
  loop
    if v.assigned_to is not null then
      perform private.notify(v.assigned_to, 'amc_visit_overdue', 'AMC visit overdue: ' || v.customer_name,
        'Visit ' || v.visit_no || ' was due ' || to_char(v.due_on, 'DD Mon YYYY'), '/dashboard/amc/' || v.contract, 'amc_overdue:' || v.id);
    else
      for m in select private.branch_managers(v.branch_id) loop
        perform private.notify(m, 'amc_visit_overdue', 'AMC visit overdue: ' || v.customer_name,
          'Visit ' || v.visit_no || ' was due ' || to_char(v.due_on, 'DD Mon YYYY') || ' · not assigned', '/dashboard/amc/' || v.contract, 'amc_overdue:' || v.id);
      end loop;
    end if;
  end loop;
end $$;

select cron.schedule('crm-alerts', '*/15 * * * *', 'select private.sweep_alerts()');

alter table public.notifications enable row level security;
create policy notifications_select on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy notifications_delete on public.notifications for delete to authenticated
  using (user_id = (select auth.uid()));
revoke all on public.notifications from anon, authenticated;
grant select, delete on public.notifications to authenticated;
-- The only thing a recipient can change is whether it has been read.
grant update (read_at) on public.notifications to authenticated;
alter publication supabase_realtime add table public.notifications;

-- -----------------------------------------------------------------------------
-- Audit log
-- -----------------------------------------------------------------------------
create table public.audit_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  actor       uuid references public.profiles (id) on delete set null,
  table_name  text not null,
  row_id      text,
  action      text not null check (action in ('insert', 'update', 'delete')),
  branch_id   smallint,
  label       text,
  changes     jsonb not null
);
create index audit_log_at_idx on public.audit_log (at desc);
create index audit_log_row_idx on public.audit_log (row_id, at desc);
create index audit_log_table_idx on public.audit_log (table_name, at desc);
create index audit_log_branch_idx on public.audit_log (branch_id, at desc);
create index audit_log_actor_idx on public.audit_log (actor, at desc);

-- Columns recomputed by the database from rows that are themselves logged.
create or replace function private.audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
  n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  r jsonb := coalesce(n, o);
  diff jsonb;
begin
  if tg_op = 'UPDATE' then
    select jsonb_object_agg(k, jsonb_build_array(o -> k, n -> k)) into diff
    from jsonb_object_keys(n) k
    where (o -> k) is distinct from (n -> k)
      and k not in ('updated_at', 'paid_pkr', 'returned_pkr', 'subtotal_pkr', 'total_pkr', 'stage_changed_at');
    if diff is null then return null; end if;
  else
    diff := r;
  end if;
  insert into public.audit_log (actor, table_name, row_id, action, branch_id, label, changes)
  values (
    auth.uid(), tg_table_name, r ->> 'id', lower(tg_op),
    case when r ? 'branch_id' then (r ->> 'branch_id')::smallint end,
    left(coalesce(r ->> 'order_no', r ->> 'proposal_no', r ->> 'project_no', r ->> 'ticket_no', r ->> 'contract_no', r ->> 'po_no',
                  r ->> 'receipt_no', r ->> 'serial_no', r ->> 'customer_name', r ->> 'full_name', r ->> 'name', r ->> 'model'), 200),
    diff);
  return null;
end $$;

do $$
declare
  t text;
begin
  foreach t in array array[
    'branches', 'profiles', 'leads', 'site_surveys', 'equipment_catalog', 'proposals', 'projects', 'project_payments',
    'equipment_units', 'tickets', 'accounts', 'sales_orders', 'sales_order_items', 'order_payments', 'order_returns',
    'suppliers', 'purchase_orders', 'purchase_order_items', 'amc_contracts', 'amc_visits'
  ] loop
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function private.audit()', t || '_audit', t);
  end loop;
end $$;

alter table public.audit_log enable row level security;
create policy audit_select on public.audit_log for select to authenticated
  using (
    (select private.is_super_admin())
    or ((select private.has_role('{branch_manager}')) and (branch_id is null or branch_id = (select private.current_branch())))
  );
revoke all on public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;

revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;
