-- =============================================================================
-- 006: AE Solar trading — accounts, sales orders, branch stock, serials at
-- dispatch, warranty extension, and Huawei support categories.
--
--   accounts            dealers, installers, EPC firms and end customers
--   sales_orders        quotation -> confirmed -> dispatched -> delivered (or cancelled)
--   sales_order_items   one line per catalog item; editable only while a quotation
--   stock_movements     append-only ledger per branch; stock_levels sums it
--   equipment_units     serials now belong to a project OR a sales order
--
-- New enum values are added here and first used in 007 (Postgres can't use a
-- new enum value in the transaction that adds it).
-- =============================================================================

alter type public.equipment_type add value if not exists 'ev_charger';
alter type public.equipment_type add value if not exists 'accessory';
alter type public.ticket_category add value if not exists 'fusionsolar_alarm';
alter type public.ticket_category add value if not exists 'warranty_rma';

-- Low-stock alert threshold per catalog item (0 = no alert).
alter table public.equipment_catalog
  add column reorder_level integer not null default 0 check (reorder_level >= 0);

-- -----------------------------------------------------------------------------
-- Accounts
-- -----------------------------------------------------------------------------
create type public.account_kind as enum ('dealer', 'installer', 'epc', 'end_user');

create table public.accounts (
  id               uuid primary key default gen_random_uuid(),
  brand            public.brand not null default 'ae_solar',
  branch_id        smallint not null references public.branches (id),
  name             text not null check (length(name) between 1 and 200),
  kind             public.account_kind not null default 'dealer',
  contact_person   text,
  phone            text,
  email            text,
  city             text,
  address          text,
  ntn              text,
  credit_days      smallint not null default 0 check (credit_days between 0 and 365),
  credit_limit_pkr numeric(14,2) not null default 0 check (credit_limit_pkr >= 0),
  notes            text check (notes is null or length(notes) <= 2000),
  assigned_to      uuid references public.profiles (id) on delete set null default auth.uid(),
  is_active        boolean not null default true,
  created_by       uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index accounts_branch_brand_idx on public.accounts (branch_id, brand);
create index accounts_assigned_idx on public.accounts (assigned_to);
create index accounts_created_by_idx on public.accounts (created_by);

-- -----------------------------------------------------------------------------
-- Sales orders
-- -----------------------------------------------------------------------------
create type public.order_status as enum ('quotation', 'confirmed', 'dispatched', 'delivered', 'cancelled');
create sequence public.sales_order_no_seq start 1001;

create table public.sales_orders (
  id            uuid primary key default gen_random_uuid(),
  order_no      text not null unique,               -- set by trigger: AES-SO-2026-1001
  brand         public.brand not null default 'ae_solar',
  branch_id     smallint not null references public.branches (id),
  account_id    uuid not null references public.accounts (id) on delete restrict,
  status        public.order_status not null default 'quotation',
  subtotal_pkr  numeric(14,2) not null default 0,
  discount_pkr  numeric(14,2) not null default 0 check (discount_pkr >= 0),
  total_pkr     numeric(14,2) not null default 0,
  paid_pkr      numeric(14,2) not null default 0 check (paid_pkr >= 0),
  valid_until   date not null default (current_date + 15),
  notes         text check (notes is null or length(notes) <= 2000),
  cancel_reason text,
  confirmed_at  timestamptz,
  dispatched_at timestamptz,
  delivered_at  timestamptz,
  cancelled_at  timestamptz,
  created_by    uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index sales_orders_branch_status_idx on public.sales_orders (branch_id, brand, status);
create index sales_orders_account_idx on public.sales_orders (account_id);
create index sales_orders_created_by_idx on public.sales_orders (created_by);

create table public.sales_order_items (
  id             uuid primary key default gen_random_uuid(),
  order_id       uuid not null references public.sales_orders (id) on delete cascade,
  branch_id      smallint not null references public.branches (id),
  equipment_id   uuid not null references public.equipment_catalog (id),
  qty            integer not null check (qty between 1 and 100000),
  unit_price_pkr numeric(12,2) not null check (unit_price_pkr >= 0),
  line_total_pkr numeric(14,2) generated always as (qty * unit_price_pkr) stored,
  created_at     timestamptz not null default now(),
  unique (order_id, equipment_id)
);
create index sales_order_items_branch_idx on public.sales_order_items (branch_id);
create index sales_order_items_equipment_idx on public.sales_order_items (equipment_id);

-- -----------------------------------------------------------------------------
-- Stock ledger
-- -----------------------------------------------------------------------------
create type public.stock_move_kind as enum ('receipt', 'sale', 'adjustment', 'transfer_in', 'transfer_out');

create table public.stock_movements (
  id           bigint generated always as identity primary key,
  branch_id    smallint not null references public.branches (id),
  equipment_id uuid not null references public.equipment_catalog (id),
  qty_change   integer not null check (qty_change <> 0),
  kind         public.stock_move_kind not null,
  order_id     uuid references public.sales_orders (id) on delete set null,
  transfer_id  uuid,                 -- pairs the two legs of a branch transfer
  note         text check (note is null or length(note) <= 500),
  created_by   uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at   timestamptz not null default now()
);
create index stock_movements_branch_item_idx on public.stock_movements (branch_id, equipment_id);
create index stock_movements_item_idx on public.stock_movements (equipment_id);
create index stock_movements_order_idx on public.stock_movements (order_id);
create index stock_movements_created_by_idx on public.stock_movements (created_by);
create index stock_movements_created_at_idx on public.stock_movements (branch_id, created_at desc);

-- On-hand quantity per branch and item. security_invoker: callers only see their branches.
create view public.stock_levels with (security_invoker = true) as
  select branch_id, equipment_id, sum(qty_change)::integer as on_hand
  from public.stock_movements
  group by branch_id, equipment_id;

-- -----------------------------------------------------------------------------
-- Serials from trade sales + 5 -> 10 year warranty extension
-- -----------------------------------------------------------------------------
alter table public.equipment_units
  alter column project_id drop not null,
  add column sales_order_id uuid references public.sales_orders (id) on delete cascade,
  add column warranty_extended boolean not null default false,
  add constraint equipment_units_one_parent check (num_nonnulls(project_id, sales_order_id) = 1);
create index equipment_units_order_idx on public.equipment_units (sales_order_id);

-- Tickets can point at the exact serial (FusionSolar alarm, RMA).
alter table public.tickets add column unit_id uuid references public.equipment_units (id) on delete set null;
create index tickets_unit_idx on public.tickets (unit_id);

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------
create or replace function private.account_row(a uuid)
returns public.accounts language sql stable security definer set search_path = '' as $$
  select * from public.accounts where id = a
$$;

create or replace function private.order_row(o uuid)
returns public.sales_orders language sql stable security definer set search_path = '' as $$
  select * from public.sales_orders where id = o
$$;

create or replace function private.unit_row(u uuid)
returns public.equipment_units language sql stable security definer set search_path = '' as $$
  select * from public.equipment_units where id = u
$$;

create or replace function private.on_hand(b smallint, e uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce(sum(qty_change), 0)::integer from public.stock_movements where branch_id = b and equipment_id = e
$$;

create or replace function private.item_label(e uuid)
returns text language sql stable security definer set search_path = '' as $$
  select brand || ' ' || model from public.equipment_catalog where id = e
$$;

-- -----------------------------------------------------------------------------
-- Guards
-- -----------------------------------------------------------------------------
create or replace function private.guard_accounts()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not private.guards_off() then
    if tg_op = 'INSERT' then
      new.created_by := auth.uid();
      new.created_at := now();
    else
      new.created_by := old.created_by;
      new.created_at := old.created_at;
      new.branch_id := old.branch_id;
      if new.brand is distinct from old.brand
         and exists (select 1 from public.sales_orders where account_id = new.id) then
        raise exception 'This account already has orders; its company can no longer change';
      end if;
    end if;
    if new.assigned_to is distinct from (case when tg_op = 'UPDATE' then old.assigned_to end)
       and not private.is_branch_member(new.assigned_to, new.branch_id) then
      raise exception 'Account owner must be an active member of this branch';
    end if;
  end if;
  return new;
end $$;
create trigger accounts_guard before insert or update on public.accounts
  for each row execute function private.guard_accounts();
create trigger accounts_touch before update on public.accounts
  for each row execute function private.touch_updated_at();

-- Orders: branch/brand from the account, numbering, totals and the status flow.
create or replace function private.guard_sales_orders()
returns trigger language plpgsql set search_path = '' as $$
declare
  acc public.accounts;
  allowed boolean;
begin
  if tg_op = 'INSERT' then
    acc := private.account_row(new.account_id);
    if acc.id is null then raise exception 'Account not found'; end if;
    if not acc.is_active then raise exception 'This account is inactive'; end if;
    new.branch_id := acc.branch_id;
    new.brand := acc.brand;
    new.order_no := (case new.brand when 'ae_solar' then 'AES' else 'AEP' end)
      || '-SO-' || to_char(now(), 'YYYY') || '-' || nextval('public.sales_order_no_seq');
    new.status := 'quotation';
    new.paid_pkr := 0;
    new.confirmed_at := null; new.dispatched_at := null; new.delivered_at := null; new.cancelled_at := null;
    if not private.guards_off() then
      new.created_by := auth.uid();
      new.created_at := now();
    end if;
  else
    new.order_no := old.order_no;
    new.brand := old.brand;
    new.branch_id := old.branch_id;
    new.account_id := old.account_id;
    new.created_by := old.created_by;
    new.created_at := old.created_at;

    if new.status is distinct from old.status then
      allowed := case old.status
        when 'quotation'  then new.status in ('confirmed', 'cancelled')
        when 'confirmed'  then new.status in ('quotation', 'dispatched', 'cancelled')
        when 'dispatched' then new.status = 'delivered'
        else false
      end;
      if not allowed then
        raise exception 'An order cannot go from % to %', old.status, new.status;
      end if;
      if new.status = 'confirmed' then new.confirmed_at := now(); end if;
      if new.status = 'quotation' then new.confirmed_at := null; end if;
      if new.status = 'dispatched' then new.dispatched_at := now(); end if;
      if new.status = 'delivered' then new.delivered_at := now(); end if;
      if new.status = 'cancelled' then
        new.cancelled_at := now();
        if coalesce(trim(new.cancel_reason), '') = '' then raise exception 'Give a reason for cancelling'; end if;
      end if;
    else
      new.confirmed_at := old.confirmed_at;
      new.dispatched_at := old.dispatched_at;
      new.delivered_at := old.delivered_at;
      new.cancelled_at := old.cancelled_at;
    end if;

    if old.status <> 'quotation' and new.status <> 'quotation'
       and (new.discount_pkr, new.valid_until) is distinct from (old.discount_pkr, old.valid_until) then
      raise exception 'Discount and validity can only change while the order is a quotation';
    end if;
    if old.status = 'cancelled' and new.paid_pkr is distinct from old.paid_pkr then
      raise exception 'A cancelled order cannot take payments';
    end if;
  end if;

  new.subtotal_pkr := coalesce((select sum(i.line_total_pkr) from public.sales_order_items i where i.order_id = new.id), 0);
  if new.discount_pkr > new.subtotal_pkr then raise exception 'Discount cannot exceed the subtotal'; end if;
  new.total_pkr := new.subtotal_pkr - new.discount_pkr;
  if new.paid_pkr > new.total_pkr then raise exception 'Payment received cannot exceed the order total'; end if;
  if new.status = 'confirmed' and (tg_op = 'INSERT' or old.status = 'quotation') and new.total_pkr <= 0 then
    raise exception 'Add priced items before confirming';
  end if;
  return new;
end $$;
create trigger sales_orders_guard before insert or update on public.sales_orders
  for each row execute function private.guard_sales_orders();
create trigger sales_orders_touch before update on public.sales_orders
  for each row execute function private.touch_updated_at();

-- Dispatch takes the goods out of the branch's stock, atomically.
create or replace function private.on_order_dispatched()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'dispatched' and old.status is distinct from 'dispatched' then
    perform set_config('app.bypass_guards', 'on', true);
    insert into public.stock_movements (branch_id, equipment_id, qty_change, kind, order_id, note, created_by)
    select new.branch_id, i.equipment_id, -i.qty, 'sale', new.id, new.order_no, auth.uid()
    from public.sales_order_items i where i.order_id = new.id;
    perform set_config('app.bypass_guards', 'off', true);
  end if;
  return null;
end $$;
create trigger sales_orders_dispatched after update of status on public.sales_orders
  for each row execute function private.on_order_dispatched();

create or replace function private.guard_order_items()
returns trigger language plpgsql set search_path = '' as $$
declare
  o public.sales_orders;
begin
  o := private.order_row(case when tg_op = 'DELETE' then old.order_id else new.order_id end);
  -- Lines of a cancelled order may go (deleting the order cascades to them); otherwise
  -- lines change only while the order is still a quotation.
  if o.id is not null and o.status <> 'quotation' and not (tg_op = 'DELETE' and o.status = 'cancelled') then
    raise exception 'Items can only change while the order is a quotation';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  if tg_op = 'UPDATE' then
    new.order_id := old.order_id;
  end if;
  new.branch_id := o.branch_id;
  if new.unit_price_pkr is null then
    new.unit_price_pkr := (select unit_price_pkr from public.equipment_catalog where id = new.equipment_id);
  end if;
  return new;
end $$;
create trigger sales_order_items_guard before insert or update or delete on public.sales_order_items
  for each row execute function private.guard_order_items();

-- Keep order totals in step with its lines (the order guard recomputes them).
create or replace function private.order_items_changed()
returns trigger language plpgsql set search_path = '' as $$
begin
  update public.sales_orders set updated_at = now()
  where id = (case when tg_op = 'DELETE' then old.order_id else new.order_id end);
  return null;
end $$;
create trigger sales_order_items_total after insert or update or delete on public.sales_order_items
  for each row execute function private.order_items_changed();

-- Ledger rows are stamped, and no branch may go below zero.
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
create trigger stock_movements_guard before insert on public.stock_movements
  for each row execute function private.guard_stock();

-- Serials: one parent (project or dispatched order), same branch, and an order's
-- serials must be items on that order, no more than the quantity sold.
create or replace function private.guard_units()
returns trigger language plpgsql set search_path = '' as $$
declare
  o public.sales_orders;
  sold integer;
  recorded integer;
begin
  if private.guards_off() then return new; end if;
  if new.sales_order_id is not null then
    o := private.order_row(new.sales_order_id);
    if o.id is null or o.branch_id is distinct from new.branch_id then
      raise exception 'Equipment must belong to the order''s branch';
    end if;
    if o.status not in ('dispatched', 'delivered') then
      raise exception 'Record serials once the order is dispatched';
    end if;
    sold := (select coalesce(sum(qty), 0) from public.sales_order_items
             where order_id = new.sales_order_id and equipment_id = new.equipment_id);
    recorded := (select count(*) from public.equipment_units
                 where sales_order_id = new.sales_order_id and equipment_id = new.equipment_id
                   and id is distinct from new.id);
    if recorded + 1 > sold then
      raise exception 'More serials than units of % sold on this order (%)', private.item_label(new.equipment_id), sold;
    end if;
  elsif private.project_branch(new.project_id) is distinct from new.branch_id then
    raise exception 'Equipment must belong to the project''s branch';
  end if;
  if new.warranty_expires_on < new.installed_on then
    raise exception 'Warranty expiry cannot be before installation';
  end if;
  if tg_op = 'UPDATE' and old.warranty_extended and not new.warranty_extended then
    raise exception 'A warranty extension cannot be undone';
  end if;
  return new;
end $$;

create or replace function private.order_brand(o uuid)
returns public.brand language sql stable security definer set search_path = '' as $$
  select brand from public.sales_orders where id = o
$$;

create or replace function private.brand_units()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.brand := coalesce(private.project_brand(new.project_id), private.order_brand(new.sales_order_id), new.brand);
  return new;
end $$;

-- Tickets: a linked project decides the brand, else a linked serial, else the one chosen.
create or replace function private.brand_tickets()
returns trigger language plpgsql set search_path = '' as $$
declare
  u public.equipment_units;
begin
  if new.unit_id is not null then
    u := private.unit_row(new.unit_id);
    if u.branch_id is distinct from new.branch_id then
      raise exception 'The serial belongs to another branch';
    end if;
  end if;
  if new.project_id is not null then
    new.brand := private.project_brand(new.project_id);
  elsif u.id is not null then
    new.brand := u.brand;
  elsif tg_op = 'UPDATE' then
    new.brand := old.brand;
  end if;
  if tg_op = 'INSERT' then
    new.ticket_no := private.brand_number(new.ticket_no, new.brand);
  end if;
  return new;
end $$;

-- -----------------------------------------------------------------------------
-- Branch transfers (both legs at once): super admin, or the sending branch's manager.
-- -----------------------------------------------------------------------------
create or replace function public.transfer_stock(
  p_equipment_id uuid, p_from smallint, p_to smallint, p_qty integer, p_note text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  t uuid := gen_random_uuid();
begin
  if not (private.is_super_admin() or private.can_write(p_from, '{branch_manager}')) then
    raise exception 'Only the sending branch''s manager can transfer stock';
  end if;
  if p_from = p_to then raise exception 'Choose two different branches'; end if;
  if p_qty is null or p_qty <= 0 then raise exception 'Quantity must be positive'; end if;
  if not exists (select 1 from public.branches where id = p_to) then raise exception 'Unknown branch'; end if;
  perform set_config('app.bypass_guards', 'on', true);
  insert into public.stock_movements (branch_id, equipment_id, qty_change, kind, transfer_id, note, created_by)
  values (p_from, p_equipment_id, -p_qty, 'transfer_out', t, p_note, auth.uid()),
         (p_to,   p_equipment_id,  p_qty, 'transfer_in',  t, p_note, auth.uid());
  perform set_config('app.bypass_guards', 'off', true);
  return t;
end $$;

-- -----------------------------------------------------------------------------
-- Row-level security
-- -----------------------------------------------------------------------------
alter table public.accounts          enable row level security;
alter table public.sales_orders      enable row level security;
alter table public.sales_order_items enable row level security;
alter table public.stock_movements   enable row level security;

create policy accounts_select on public.accounts for select to authenticated
  using ((select private.has_branch_access(branch_id)));
create policy accounts_insert on public.accounts for insert to authenticated
  with check ((select private.can_write(branch_id, '{branch_manager,sales_exec}')));
create policy accounts_update on public.accounts for update to authenticated
  using ((select private.can_write(branch_id, '{branch_manager,sales_exec}')))
  with check ((select private.can_write(branch_id, '{branch_manager,sales_exec}')));
create policy accounts_delete on public.accounts for delete to authenticated
  using ((select private.can_write(branch_id, '{branch_manager}')));

create policy orders_select on public.sales_orders for select to authenticated
  using ((select private.has_branch_access(branch_id)));
create policy orders_insert on public.sales_orders for insert to authenticated
  with check ((select private.can_write((private.account_row(account_id)).branch_id, '{branch_manager,sales_exec}')));
create policy orders_update on public.sales_orders for update to authenticated
  using ((select private.can_write(branch_id, '{branch_manager,sales_exec}')))
  with check ((select private.can_write(branch_id, '{branch_manager,sales_exec}')));
create policy orders_delete on public.sales_orders for delete to authenticated
  using (status in ('quotation', 'cancelled') and (select private.can_write(branch_id, '{branch_manager}')));

create policy order_items_select on public.sales_order_items for select to authenticated
  using ((select private.has_branch_access(branch_id)));
create policy order_items_insert on public.sales_order_items for insert to authenticated
  with check ((select private.can_write((private.order_row(order_id)).branch_id, '{branch_manager,sales_exec}')));
create policy order_items_update on public.sales_order_items for update to authenticated
  using ((select private.can_write(branch_id, '{branch_manager,sales_exec}')))
  with check ((select private.can_write(branch_id, '{branch_manager,sales_exec}')));
create policy order_items_delete on public.sales_order_items for delete to authenticated
  using ((select private.can_write(branch_id, '{branch_manager,sales_exec}')));

-- The ledger is append-only: managers record receipts and adjustments; sales and
-- transfers are written by the functions above.
create policy stock_select on public.stock_movements for select to authenticated
  using ((select private.has_branch_access(branch_id)));
create policy stock_insert on public.stock_movements for insert to authenticated
  with check ((select private.can_write(branch_id, '{branch_manager}')));

-- Serials from a sale can also be recorded by the sales team.
drop policy units_insert on public.equipment_units;
drop policy units_update on public.equipment_units;
create policy units_insert on public.equipment_units for insert to authenticated
  with check (
    (select private.can_write(branch_id, '{branch_manager,engineer}'))
    or (sales_order_id is not null and (select private.can_write(branch_id, '{branch_manager,sales_exec}')))
  );
create policy units_update on public.equipment_units for update to authenticated
  using (
    (select private.can_write(branch_id, '{branch_manager,engineer}'))
    or (sales_order_id is not null and (select private.can_write(branch_id, '{branch_manager,sales_exec}')))
  )
  with check (
    (select private.can_write(branch_id, '{branch_manager,engineer}'))
    or (sales_order_id is not null and (select private.can_write(branch_id, '{branch_manager,sales_exec}')))
  );

-- Data API grants (RLS restricts rows). anon gets nothing.
revoke all on public.accounts, public.sales_orders, public.sales_order_items, public.stock_movements, public.stock_levels from anon;
grant select, insert, update, delete on public.accounts, public.sales_orders, public.sales_order_items to authenticated;
grant select, insert on public.stock_movements to authenticated;
grant select on public.stock_levels to authenticated;
revoke all on sequence public.sales_order_no_seq from anon;

revoke all on function public.transfer_stock(uuid, smallint, smallint, integer, text) from public, anon;
grant execute on function public.transfer_stock(uuid, smallint, smallint, integer, text) to authenticated;
revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;
