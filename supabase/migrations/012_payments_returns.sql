-- =============================================================================
-- 012: Payment history, sales returns, AE Solar branch contacts, trade leads.
--
--   order_payments   each receipt (date, method, reference); orders.paid_pkr is
--                    always their sum
--   order_returns    goods coming back: stock goes back in, and the order gets a
--                    credit (orders.returned_pkr); a balance may go negative
--                    (the business owes the buyer a refund)
--   branches         AE Solar phone/address per branch (documents fall back to
--                    the company number)
--   leads            products_interest for AE Solar (trade) inquiries
-- =============================================================================

alter type public.stock_move_kind add value if not exists 'return';

alter table public.leads add column products_interest text check (products_interest is null or length(products_interest) <= 500);
alter table public.branches add column solar_phone text, add column solar_address text;
alter table public.sales_orders add column returned_pkr numeric(14,2) not null default 0;

-- -----------------------------------------------------------------------------
-- Payments
-- -----------------------------------------------------------------------------
create type public.payment_method as enum ('cash', 'bank_transfer', 'cheque', 'online');

create table public.order_payments (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references public.sales_orders (id) on delete cascade,
  branch_id   smallint not null references public.branches (id),
  amount_pkr  numeric(14,2) not null check (amount_pkr > 0),
  paid_on     date not null default current_date,
  method      public.payment_method not null default 'bank_transfer',
  reference   text check (reference is null or length(reference) <= 200),
  created_by  uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);
create index order_payments_order_idx on public.order_payments (order_id, paid_on);
create index order_payments_branch_idx on public.order_payments (branch_id, paid_on);
create index order_payments_created_by_idx on public.order_payments (created_by);


create or replace function private.guard_payments()
returns trigger language plpgsql set search_path = '' as $$
declare
  o public.sales_orders;
begin
  o := private.order_row(new.order_id);
  if o.id is null then raise exception 'Order not found'; end if;
  if o.status not in ('confirmed', 'dispatched', 'delivered') then
    raise exception 'Payments are recorded once the order is confirmed';
  end if;
  new.branch_id := o.branch_id;
  if not private.guards_off() then
    new.created_by := auth.uid();
    new.created_at := now();
  end if;
  if new.paid_on > current_date + 1 then raise exception 'Payment date cannot be in the future'; end if;
  if o.paid_pkr + new.amount_pkr > o.total_pkr - o.returned_pkr then
    raise exception 'This payment is more than the % still owed', o.total_pkr - o.returned_pkr - o.paid_pkr;
  end if;
  return new;
end $$;
create trigger order_payments_guard before insert on public.order_payments
  for each row execute function private.guard_payments();

-- -----------------------------------------------------------------------------
-- Returns
-- -----------------------------------------------------------------------------
create table public.order_returns (
  id             uuid primary key default gen_random_uuid(),
  order_id       uuid not null references public.sales_orders (id) on delete cascade,
  branch_id      smallint not null references public.branches (id),
  equipment_id   uuid not null references public.equipment_catalog (id),
  qty            integer not null check (qty > 0),
  unit_price_pkr numeric(12,2) not null,
  credit_pkr     numeric(14,2) generated always as (qty * unit_price_pkr) stored,
  reason         text not null check (length(trim(reason)) between 1 and 500),
  created_by     uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at     timestamptz not null default now()
);
create index order_returns_order_idx on public.order_returns (order_id);
create index order_returns_branch_idx on public.order_returns (branch_id, created_at);
create index order_returns_equipment_idx on public.order_returns (equipment_id);
create index order_returns_created_by_idx on public.order_returns (created_by);

create or replace function private.guard_returns()
returns trigger language plpgsql set search_path = '' as $$
declare
  o public.sales_orders;
  sold integer;
  back integer;
begin
  o := private.order_row(new.order_id);
  if o.id is null then raise exception 'Order not found'; end if;
  if o.status not in ('dispatched', 'delivered') then
    raise exception 'Only dispatched or delivered goods can be returned';
  end if;
  new.branch_id := o.branch_id;
  if not private.guards_off() then
    new.created_by := auth.uid();
    new.created_at := now();
  end if;
  select qty, unit_price_pkr into sold, new.unit_price_pkr
  from public.sales_order_items where order_id = new.order_id and equipment_id = new.equipment_id;
  if sold is null then raise exception 'That item is not on this order'; end if;
  back := (select coalesce(sum(qty), 0) from public.order_returns where order_id = new.order_id and equipment_id = new.equipment_id);
  if back + new.qty > sold then
    raise exception 'Only % of % can still be returned', sold - back, private.item_label(new.equipment_id);
  end if;
  return new;
end $$;
create trigger order_returns_guard before insert on public.order_returns
  for each row execute function private.guard_returns();

-- Returned goods go back into the branch's stock.
create or replace function private.on_order_return()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform set_config('app.bypass_guards', 'on', true);
  insert into public.stock_movements (branch_id, equipment_id, qty_change, kind, order_id, note, created_by)
  values (new.branch_id, new.equipment_id, new.qty, 'return', new.order_id, new.reason, auth.uid());
  perform set_config('app.bypass_guards', 'off', true);
  return null;
end $$;
create trigger order_returns_stock after insert on public.order_returns
  for each row execute function private.on_order_return();

-- Payments and returns refresh the order's running figures (the order guard sums them).
create or replace function private.order_money_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.sales_orders set updated_at = now()
  where id = (case when tg_op = 'DELETE' then old.order_id else new.order_id end);
  return null;
end $$;
create trigger order_payments_total after insert or delete on public.order_payments
  for each row execute function private.order_money_changed();
create trigger order_returns_total after insert on public.order_returns
  for each row execute function private.order_money_changed();

-- -----------------------------------------------------------------------------
-- Orders: paid and returned are derived; no reopening or cancelling once paid.
-- -----------------------------------------------------------------------------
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
      if new.status in ('quotation', 'cancelled') and exists (select 1 from public.order_payments where order_id = new.id) then
        raise exception 'This order has payments recorded; remove them before %',
          case new.status when 'cancelled' then 'cancelling' else 'editing it again' end;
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
  end if;

  new.subtotal_pkr := coalesce((select sum(i.line_total_pkr) from public.sales_order_items i where i.order_id = new.id), 0);
  if new.discount_pkr > new.subtotal_pkr then raise exception 'Discount cannot exceed the subtotal'; end if;
  new.total_pkr := new.subtotal_pkr - new.discount_pkr;
  new.paid_pkr := coalesce((select sum(p.amount_pkr) from public.order_payments p where p.order_id = new.id), 0);
  new.returned_pkr := coalesce((select sum(r.credit_pkr) from public.order_returns r where r.order_id = new.id), 0);
  if new.status = 'confirmed' and (tg_op = 'INSERT' or old.status = 'quotation') and new.total_pkr <= 0 then
    raise exception 'Add priced items before confirming';
  end if;
  return new;
end $$;

-- -----------------------------------------------------------------------------
-- Row-level security
-- -----------------------------------------------------------------------------
alter table public.order_payments enable row level security;
alter table public.order_returns  enable row level security;

create policy payments_select on public.order_payments for select to authenticated
  using ((select private.has_branch_access(branch_id)));
create policy payments_insert on public.order_payments for insert to authenticated
  with check ((select private.can_write((private.order_row(order_id)).branch_id, '{branch_manager,sales_exec}')));
-- Mistakes are corrected by a manager deleting the entry (payments are never edited).
create policy payments_delete on public.order_payments for delete to authenticated
  using ((select private.can_write(branch_id, '{branch_manager}')));

create policy returns_select on public.order_returns for select to authenticated
  using ((select private.has_branch_access(branch_id)));
create policy returns_insert on public.order_returns for insert to authenticated
  with check ((select private.can_write((private.order_row(order_id)).branch_id, '{branch_manager,sales_exec}')));

revoke all on public.order_payments, public.order_returns from anon;
grant select, insert, delete on public.order_payments to authenticated;
grant select, insert on public.order_returns to authenticated;
revoke update on public.order_payments, public.order_returns from authenticated;

revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;
