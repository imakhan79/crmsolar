-- =============================================================================
-- 014: Project payments, proposal revisions, suppliers and purchase orders.
--
--   projects.contract_value_pkr   the accepted proposal's total; managers may adjust
--   project_payments              customer receipts against a project (advance,
--                                 on installation, on net metering, final);
--                                 projects.paid_pkr is always their sum
--   proposals.revision_of         a revision copies a sent/rejected quotation into a
--                                 new one (AEP-Q-2026-1001-R1); the old one is marked
--                                 superseded and can no longer be accepted
--   suppliers                     who AE Solar buys from (shared by all branches)
--   purchase_orders (+ items)     draft -> ordered -> partially_received -> received
--                                 (or cancelled); receiving puts goods into the
--                                 branch's stock ledger against the PO
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Project payments
-- -----------------------------------------------------------------------------
alter table public.projects
  add column contract_value_pkr numeric(14,2) not null default 0 check (contract_value_pkr >= 0),
  add column paid_pkr numeric(14,2) not null default 0;

-- Existing projects take the value of the proposal that opened them.
update public.projects p set contract_value_pkr = pr.total_pkr
from public.proposals pr where pr.id = p.proposal_id;

create type public.project_payment_stage as enum ('advance', 'installation', 'net_metering', 'final', 'other');

create table public.project_payments (
  id          uuid primary key default gen_random_uuid(),
  project_id  uuid not null references public.projects (id) on delete cascade,
  branch_id   smallint not null references public.branches (id),
  brand       public.brand not null default 'ae_power',
  amount_pkr  numeric(14,2) not null check (amount_pkr > 0),
  paid_on     date not null default current_date,
  method      public.payment_method not null default 'bank_transfer',
  stage       public.project_payment_stage not null default 'other',
  reference   text check (reference is null or length(reference) <= 200),
  created_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create index project_payments_project_idx on public.project_payments (project_id, paid_on);
create index project_payments_branch_idx on public.project_payments (branch_id, paid_on);
create index project_payments_created_by_idx on public.project_payments (created_by);

create or replace function private.project_row(p uuid)
returns public.projects language sql stable security definer set search_path = '' as $$
  select * from public.projects where id = p
$$;

create or replace function private.guard_project_payments()
returns trigger language plpgsql set search_path = '' as $$
declare
  pj public.projects;
begin
  pj := private.project_row(new.project_id);
  if pj.id is null then raise exception 'Project not found'; end if;
  new.branch_id := pj.branch_id;
  new.brand := pj.brand;
  if not private.guards_off() then
    new.created_by := auth.uid();
    new.created_at := now();
  end if;
  if new.paid_on > current_date + 1 then raise exception 'Payment date cannot be in the future'; end if;
  if pj.contract_value_pkr <= 0 then raise exception 'Set the project''s contract value before recording payments'; end if;
  if pj.paid_pkr + new.amount_pkr > pj.contract_value_pkr then
    raise exception 'This payment is more than the % still owed', pj.contract_value_pkr - pj.paid_pkr;
  end if;
  return new;
end $$;
create trigger project_payments_guard before insert on public.project_payments
  for each row execute function private.guard_project_payments();

-- Payments refresh the project's running total (the project guard sums them).
create or replace function private.project_money_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.projects set updated_at = now()
  where id = (case when tg_op = 'DELETE' then old.project_id else new.project_id end);
  return null;
end $$;
create trigger project_payments_total after insert or delete on public.project_payments
  for each row execute function private.project_money_changed();

-- Projects: paid is derived; the contract value is a manager-only detail and
-- cannot drop below what has been received.
create or replace function private.guard_projects()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.paid_pkr := case when tg_op = 'UPDATE'
    then coalesce((select sum(amount_pkr) from public.project_payments where project_id = new.id), 0)
    else 0 end;
  if new.contract_value_pkr < new.paid_pkr then
    raise exception 'Contract value cannot be less than the % already received', new.paid_pkr;
  end if;
  if private.guards_off() then return new; end if;
  if tg_op = 'INSERT' then
    if new.lead_id is not null and private.lead_branch(new.lead_id) is distinct from new.branch_id
       or new.proposal_id is not null and private.proposal_branch(new.proposal_id) is distinct from new.branch_id then
      raise exception 'Project must belong to the lead''s branch';
    end if;
  else
    if (new.project_no, new.lead_id, new.proposal_id, new.branch_id, new.customer_name, new.phone, new.site_address,
        new.disco, new.utility_ref, new.system_kw, new.start_date, new.commissioned_at, new.created_at,
        new.install_stage_entered_at, new.nm_stage_entered_at, new.contract_value_pkr)
       is distinct from
       (old.project_no, old.lead_id, old.proposal_id, old.branch_id, old.customer_name, old.phone, old.site_address,
        old.disco, old.utility_ref, old.system_kw, old.start_date, old.commissioned_at, old.created_at,
        old.install_stage_entered_at, old.nm_stage_entered_at, old.contract_value_pkr)
       and not private.has_role('{super_admin,branch_manager}') then
      raise exception 'Only a branch manager can change project details';
    end if;
    if new.installation_stage is distinct from old.installation_stage
       and not private.has_role('{super_admin,branch_manager,engineer}') then
      raise exception 'Only an engineer or manager can change installation milestones';
    end if;
    if new.net_metering_stage is distinct from old.net_metering_stage
       and not private.has_role('{super_admin,branch_manager,net_metering_coord}') then
      raise exception 'Only the net-metering coordinator or a manager can change net-metering stages';
    end if;
  end if;
  if new.engineer_id is distinct from (case when tg_op = 'UPDATE' then old.engineer_id end)
     and not private.is_branch_member(new.engineer_id, new.branch_id)
     or new.coordinator_id is distinct from (case when tg_op = 'UPDATE' then old.coordinator_id end)
     and not private.is_branch_member(new.coordinator_id, new.branch_id) then
    raise exception 'Team members must be active members of this branch';
  end if;
  return new;
end $$;

-- Accepting a proposal opens its project at the proposal's total.
create or replace function private.on_proposal_accepted()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  l public.leads;
begin
  if new.status = 'accepted' and old.status is distinct from 'accepted' then
    perform set_config('app.bypass_guards', 'on', true);
    update public.leads set stage = 'closed_won', estimated_value_pkr = new.total_pkr where id = new.lead_id
      returning * into l;
    if not exists (select 1 from public.projects where proposal_id = new.id) then
      insert into public.projects (lead_id, proposal_id, branch_id, customer_name, phone, site_address, disco, utility_ref, system_kw, contract_value_pkr)
      values (l.id, new.id, new.branch_id, l.customer_name, l.phone, l.address, l.disco, l.utility_ref, new.system_kw, new.total_pkr);
    end if;
    perform set_config('app.bypass_guards', 'off', true);
  elsif new.status = 'rejected' and old.status is distinct from 'rejected' then
    perform set_config('app.bypass_guards', 'on', true);
    update public.leads set stage = 'negotiation' where id = new.lead_id and stage = 'proposal_sent';
    perform set_config('app.bypass_guards', 'off', true);
  end if;
  return null;
end $$;

alter table public.project_payments enable row level security;
create policy project_payments_select on public.project_payments for select to authenticated
  using ((select private.has_branch_access(branch_id)));
create policy project_payments_insert on public.project_payments for insert to authenticated
  with check ((select private.can_write((private.project_row(project_id)).branch_id, '{branch_manager,sales_exec}')));
-- Mistakes are corrected by a manager deleting the entry (payments are never edited).
create policy project_payments_delete on public.project_payments for delete to authenticated
  using ((select private.can_write(branch_id, '{branch_manager}')));

revoke all on public.project_payments from anon;
grant select, insert, delete on public.project_payments to authenticated;
revoke update on public.project_payments from authenticated;

-- -----------------------------------------------------------------------------
-- 2. Proposal revisions
-- -----------------------------------------------------------------------------
alter table public.proposals
  add column revision_of   uuid references public.proposals (id) on delete set null,
  add column revision      smallint not null default 0,
  add column superseded_at timestamptz;
create index proposals_revision_of_idx on public.proposals (revision_of);
-- A quotation is revised once; later changes revise the revision (a straight chain).
create unique index proposals_one_revision on public.proposals (revision_of) where revision_of is not null;

-- Runs after proposals_brand and proposals_price (triggers fire in name order).
create or replace function private.revise_proposals()
returns trigger language plpgsql set search_path = '' as $$
declare
  parent public.proposals;
begin
  if tg_op = 'INSERT' then
    new.superseded_at := null;
    if new.revision_of is null then
      new.revision := 0;
      return new;
    end if;
    select * into parent from public.proposals where id = new.revision_of;
    if parent.id is null then raise exception 'The quotation being revised was not found'; end if;
    if parent.lead_id <> new.lead_id then raise exception 'A revision must be for the same lead'; end if;
    if parent.status = 'accepted' then raise exception 'An accepted quotation cannot be revised'; end if;
    if parent.superseded_at is not null then raise exception 'This quotation has already been revised; revise the latest one'; end if;
    new.revision := parent.revision + 1;
    new.proposal_no := regexp_replace(parent.proposal_no, '-R[0-9]+$', '') || '-R' || new.revision;
    return new;
  end if;

  -- UPDATE: the chain is fixed; only the revision itself marks its parent superseded.
  if not private.guards_off() then
    if (new.revision_of, new.revision, new.superseded_at) is distinct from (old.revision_of, old.revision, old.superseded_at) then
      raise exception 'Revision details cannot be changed';
    end if;
  end if;
  if new.status = 'accepted' and old.status is distinct from 'accepted' and new.superseded_at is not null then
    raise exception 'This quotation was replaced by a revision; accept the latest one';
  end if;
  return new;
end $$;
create trigger proposals_revision before insert or update on public.proposals
  for each row execute function private.revise_proposals();

create or replace function private.on_proposal_revised()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('app.bypass_guards', 'on', true);
  update public.proposals set superseded_at = now() where id = new.revision_of;
  perform set_config('app.bypass_guards', 'off', true);
  return null;
end $$;
create trigger proposals_revised after insert on public.proposals
  for each row when (new.revision_of is not null) execute function private.on_proposal_revised();

-- -----------------------------------------------------------------------------
-- 3. Suppliers and purchase orders
-- -----------------------------------------------------------------------------
create table public.suppliers (
  id              uuid primary key default gen_random_uuid(),
  name            text not null check (length(trim(name)) between 1 and 200),
  contact_person  text check (contact_person is null or length(contact_person) <= 200),
  phone           text check (phone is null or length(phone) <= 50),
  email           text check (email is null or length(email) <= 200),
  ntn             text check (ntn is null or length(ntn) <= 50),
  address         text check (address is null or length(address) <= 500),
  notes           text check (notes is null or length(notes) <= 2000),
  is_active       boolean not null default true,
  created_by      uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at      timestamptz not null default now()
);
create unique index suppliers_name_key on public.suppliers (lower(trim(name)));
create index suppliers_created_by_idx on public.suppliers (created_by);

create type public.po_status as enum ('draft', 'ordered', 'partially_received', 'received', 'cancelled');
create sequence public.purchase_order_no_seq start 1001;

create table public.purchase_orders (
  id            uuid primary key default gen_random_uuid(),
  po_no         text not null unique,
  supplier_id   uuid not null references public.suppliers (id),
  branch_id     smallint not null references public.branches (id),
  status        public.po_status not null default 'draft',
  supplier_ref  text check (supplier_ref is null or length(supplier_ref) <= 200),
  expected_on   date,
  notes         text check (notes is null or length(notes) <= 2000),
  total_pkr     numeric(14,2) not null default 0,
  close_reason  text check (close_reason is null or length(close_reason) <= 500),
  ordered_at    timestamptz,
  received_at   timestamptz,
  cancelled_at  timestamptz,
  created_by    uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index purchase_orders_branch_idx on public.purchase_orders (branch_id, status);
create index purchase_orders_supplier_idx on public.purchase_orders (supplier_id);
create index purchase_orders_created_by_idx on public.purchase_orders (created_by);

create table public.purchase_order_items (
  id             uuid primary key default gen_random_uuid(),
  po_id          uuid not null references public.purchase_orders (id) on delete cascade,
  branch_id      smallint not null references public.branches (id),
  equipment_id   uuid not null references public.equipment_catalog (id),
  qty            integer not null check (qty > 0),
  unit_cost_pkr  numeric(12,2) not null check (unit_cost_pkr >= 0),
  line_total_pkr numeric(14,2) generated always as (qty * unit_cost_pkr) stored,
  received_qty   integer not null default 0 check (received_qty >= 0 and received_qty <= qty),
  created_at     timestamptz not null default now(),
  unique (po_id, equipment_id)
);
create index purchase_order_items_branch_idx on public.purchase_order_items (branch_id);
create index purchase_order_items_equipment_idx on public.purchase_order_items (equipment_id);

-- Receipts made against a PO point back at it.
alter table public.stock_movements
  add column purchase_order_id uuid references public.purchase_orders (id) on delete set null;
create index stock_movements_po_idx on public.stock_movements (purchase_order_id);

create or replace function private.po_row(p uuid)
returns public.purchase_orders language sql stable security definer set search_path = '' as $$
  select * from public.purchase_orders where id = p
$$;

create or replace function private.guard_purchase_orders()
returns trigger language plpgsql set search_path = '' as $$
declare
  allowed boolean;
begin
  if tg_op = 'INSERT' then
    if not exists (select 1 from public.suppliers where id = new.supplier_id and is_active) then
      raise exception 'Choose an active supplier';
    end if;
    new.po_no := 'AES-PO-' || to_char(now(), 'YYYY') || '-' || nextval('public.purchase_order_no_seq');
    new.status := 'draft';
    new.ordered_at := null; new.received_at := null; new.cancelled_at := null; new.close_reason := null;
    if not private.guards_off() then
      new.created_by := auth.uid();
      new.created_at := now();
    end if;
  else
    new.po_no := old.po_no;
    new.branch_id := old.branch_id;
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    if new.supplier_id is distinct from old.supplier_id then
      if old.status <> 'draft' then raise exception 'The supplier can only change while the PO is a draft'; end if;
      if not exists (select 1 from public.suppliers where id = new.supplier_id and is_active) then
        raise exception 'Choose an active supplier';
      end if;
    end if;

    if new.status is distinct from old.status then
      -- Receiving (partially_received / received from ordered) is done by receive_purchase_order().
      allowed := case old.status
        when 'draft'   then new.status in ('ordered', 'cancelled')
        when 'ordered' then new.status in ('draft', 'cancelled')
                         or (private.guards_off() and new.status in ('partially_received', 'received'))
        when 'partially_received' then new.status = 'received'
                         or (private.guards_off() and new.status = 'partially_received')
        else false
      end;
      if not allowed then
        raise exception 'A purchase order cannot go from % to %', old.status, new.status;
      end if;
      if new.status in ('draft', 'cancelled')
         and exists (select 1 from public.purchase_order_items where po_id = new.id and received_qty > 0) then
        raise exception 'Goods have already been received on this PO';
      end if;
      if new.status = 'ordered' then
        if not exists (select 1 from public.purchase_order_items where po_id = new.id) then
          raise exception 'Add items before placing the order';
        end if;
        new.ordered_at := now();
      end if;
      if new.status = 'draft' then new.ordered_at := null; end if;
      if new.status = 'cancelled' then
        new.cancelled_at := now();
        if coalesce(trim(new.close_reason), '') = '' then raise exception 'Give a reason for cancelling'; end if;
      end if;
      if new.status = 'received' then
        new.received_at := now();
        -- Closing short: the rest will not come.
        if old.status = 'partially_received' and not private.guards_off()
           and coalesce(trim(new.close_reason), '') = '' then
          raise exception 'Say why the rest will not be delivered';
        end if;
      end if;
    else
      new.ordered_at := old.ordered_at;
      new.received_at := old.received_at;
      new.cancelled_at := old.cancelled_at;
      new.close_reason := old.close_reason;
    end if;
    if old.status in ('received', 'cancelled') and new.status = old.status
       and (new.supplier_ref, new.expected_on, new.notes) is distinct from (old.supplier_ref, old.expected_on, old.notes) then
      raise exception 'This purchase order is closed';
    end if;
  end if;
  new.total_pkr := coalesce((select sum(line_total_pkr) from public.purchase_order_items where po_id = new.id), 0);
  return new;
end $$;
create trigger purchase_orders_guard before insert or update on public.purchase_orders
  for each row execute function private.guard_purchase_orders();
create trigger purchase_orders_touch before update on public.purchase_orders
  for each row execute function private.touch_updated_at();

create or replace function private.guard_po_items()
returns trigger language plpgsql set search_path = '' as $$
declare
  po public.purchase_orders;
begin
  po := private.po_row(case when tg_op = 'DELETE' then old.po_id else new.po_id end);
  if not private.guards_off() and po.id is not null and po.status <> 'draft'
     and not (tg_op = 'DELETE' and po.status = 'cancelled') then
    raise exception 'Items can only change while the purchase order is a draft';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if tg_op = 'UPDATE' then
    new.po_id := old.po_id;
    new.equipment_id := old.equipment_id;
    if not private.guards_off() then new.received_qty := old.received_qty; end if;
  else
    new.received_qty := 0;
    new.created_at := now();
  end if;
  new.branch_id := po.branch_id;
  return new;
end $$;
create trigger purchase_order_items_guard before insert or update or delete on public.purchase_order_items
  for each row execute function private.guard_po_items();

create or replace function private.po_items_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.purchase_orders set updated_at = now()
  where id = (case when tg_op = 'DELETE' then old.po_id else new.po_id end);
  return null;
end $$;
create trigger purchase_order_items_total after insert or update or delete on public.purchase_order_items
  for each row execute function private.po_items_changed();

-- Only receiving sets a movement's purchase order.
create or replace function private.guard_stock()
returns trigger language plpgsql set search_path = '' as $$
declare
  have integer;
begin
  if not private.guards_off() then
    new.created_by := auth.uid();
    new.created_at := now();
    if new.kind not in ('receipt', 'adjustment') then
      raise exception 'Sales and transfers move stock automatically';
    end if;
    new.order_id := null;
    new.transfer_id := null;
    new.purchase_order_id := null;
  end if;
  if new.kind = 'receipt' and new.qty_change < 0 then
    raise exception 'A receipt must add stock';
  end if;
  if new.qty_change < 0 then
    have := private.on_hand(new.branch_id, new.equipment_id);
    if have + new.qty_change < 0 then
      raise exception 'Not enough stock of % at this branch (% on hand, % needed)',
        private.item_label(new.equipment_id), have, -new.qty_change;
    end if;
  end if;
  return new;
end $$;

-- Goods arriving against a PO: [{"item_id": "...", "qty": 3}, ...]. Each line adds
-- to the branch's stock and the PO moves to partially_received or received.
create or replace function public.receive_purchase_order(p_po uuid, p_lines jsonb, p_reference text default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  po public.purchase_orders;
  line jsonb;
  it public.purchase_order_items;
  q integer;
  n integer := 0;
  note text;
begin
  select * into po from public.purchase_orders where id = p_po for update;
  if po.id is null then raise exception 'Purchase order not found'; end if;
  if not private.can_write(po.branch_id, '{branch_manager}') then
    raise exception 'Only the receiving branch''s manager can receive goods';
  end if;
  if po.status not in ('ordered', 'partially_received') then
    raise exception 'Goods can only be received on an ordered PO';
  end if;
  if jsonb_typeof(p_lines) is distinct from 'array' then raise exception 'Nothing to receive'; end if;
  if p_reference is not null and length(p_reference) > 200 then raise exception 'Reference is too long'; end if;
  note := po.po_no || coalesce(' · ' || nullif(trim(p_reference), ''), '');

  perform set_config('app.bypass_guards', 'on', true);
  for line in select * from jsonb_array_elements(p_lines) loop
    q := (line ->> 'qty')::integer;
    if q is null or q = 0 then continue; end if;
    if q < 0 then raise exception 'Quantities must be positive'; end if;
    select * into it from public.purchase_order_items where id = (line ->> 'item_id')::uuid and po_id = po.id for update;
    if it.id is null then raise exception 'That item is not on this purchase order'; end if;
    if it.received_qty + q > it.qty then
      raise exception 'Only % more of % are due on this PO', it.qty - it.received_qty, private.item_label(it.equipment_id);
    end if;
    update public.purchase_order_items set received_qty = received_qty + q where id = it.id;
    insert into public.stock_movements (branch_id, equipment_id, qty_change, kind, purchase_order_id, note, created_by)
    values (po.branch_id, it.equipment_id, q, 'receipt', po.id, note, auth.uid());
    n := n + 1;
  end loop;
  if n = 0 then
    perform set_config('app.bypass_guards', 'off', true);
    raise exception 'Enter at least one quantity received';
  end if;
  update public.purchase_orders
  set status = case when exists (select 1 from public.purchase_order_items where po_id = po.id and received_qty < qty)
                    then 'partially_received'::public.po_status else 'received'::public.po_status end
  where id = po.id;
  perform set_config('app.bypass_guards', 'off', true);
  return n;
end $$;

alter table public.suppliers            enable row level security;
alter table public.purchase_orders      enable row level security;
alter table public.purchase_order_items enable row level security;

-- Purchasing (supplier costs) is for managers; suppliers are shared by every branch.
create policy suppliers_select on public.suppliers for select to authenticated
  using ((select private.has_role('{super_admin,branch_manager}')));
create policy suppliers_insert on public.suppliers for insert to authenticated
  with check ((select private.has_role('{super_admin,branch_manager}')));
create policy suppliers_update on public.suppliers for update to authenticated
  using ((select private.has_role('{super_admin,branch_manager}')))
  with check ((select private.has_role('{super_admin,branch_manager}')));

create policy po_select on public.purchase_orders for select to authenticated
  using ((select private.can_write(branch_id, '{branch_manager}')));
create policy po_insert on public.purchase_orders for insert to authenticated
  with check ((select private.can_write(branch_id, '{branch_manager}')));
create policy po_update on public.purchase_orders for update to authenticated
  using ((select private.can_write(branch_id, '{branch_manager}')))
  with check ((select private.can_write(branch_id, '{branch_manager}')));
create policy po_delete on public.purchase_orders for delete to authenticated
  using (status in ('draft', 'cancelled') and (select private.can_write(branch_id, '{branch_manager}')));

create policy po_items_select on public.purchase_order_items for select to authenticated
  using ((select private.can_write(branch_id, '{branch_manager}')));
create policy po_items_insert on public.purchase_order_items for insert to authenticated
  with check ((select private.can_write((private.po_row(po_id)).branch_id, '{branch_manager}')));
create policy po_items_update on public.purchase_order_items for update to authenticated
  using ((select private.can_write(branch_id, '{branch_manager}')))
  with check ((select private.can_write(branch_id, '{branch_manager}')));
create policy po_items_delete on public.purchase_order_items for delete to authenticated
  using ((select private.can_write(branch_id, '{branch_manager}')));

revoke all on public.suppliers, public.purchase_orders, public.purchase_order_items from anon;
grant select, insert, update on public.suppliers to authenticated;
grant select, insert, update, delete on public.purchase_orders, public.purchase_order_items to authenticated;
revoke all on sequence public.purchase_order_no_seq from anon;

revoke all on function public.receive_purchase_order(uuid, jsonb, text) from public, anon;
grant execute on function public.receive_purchase_order(uuid, jsonb, text) to authenticated;
revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;
