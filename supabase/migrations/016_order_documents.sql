-- =============================================================================
-- 016: Document numbers for AE Solar order paperwork.
--
--   sales_orders.invoice_no   AES-INV-2026-1001, given when the order is dispatched
--   sales_orders.challan_no   AES-DC-2026-1001 (delivery challan), same moment
--   order_payments.receipt_no AES-RCP-2026-1001, given when a payment is recorded
--
-- Numbers are set by the database, never by the client, and never change.
-- Existing dispatched orders and payments are numbered in date order.
-- (AEP- for any AE Power order, following the order's company.)
-- =============================================================================

create sequence public.invoice_no_seq start 1001;
create sequence public.challan_no_seq start 1001;
create sequence public.receipt_no_seq start 1001;

alter table public.sales_orders
  add column invoice_no text unique,
  add column challan_no text unique;
alter table public.order_payments add column receipt_no text unique;

-- Existing paperwork, numbered oldest first (row_number fixes the order; the
-- sequences then continue after the numbers used). Runs before the triggers exist.
with o as (
  select id, brand, coalesce(dispatched_at, delivered_at, created_at) at_ts,
         row_number() over (order by coalesce(dispatched_at, delivered_at, created_at), order_no) rn
  from public.sales_orders
  where status in ('dispatched', 'delivered')
)
update public.sales_orders s
set invoice_no = private.brand_number('AEP-INV-' || to_char(o.at_ts, 'YYYY') || '-' || (1000 + o.rn), o.brand),
    challan_no = private.brand_number('AEP-DC-' || to_char(o.at_ts, 'YYYY') || '-' || (1000 + o.rn), o.brand)
from o where o.id = s.id;

with p as (
  select pay.id, so.brand, pay.paid_on, row_number() over (order by pay.paid_on, pay.created_at) rn
  from public.order_payments pay join public.sales_orders so on so.id = pay.order_id
)
update public.order_payments op
set receipt_no = private.brand_number('AEP-RCP-' || to_char(p.paid_on, 'YYYY') || '-' || (1000 + p.rn), p.brand)
from p where p.id = op.id;

select setval('public.invoice_no_seq', 1000 + n, true), setval('public.challan_no_seq', 1000 + n, true)
from (select count(*) n from public.sales_orders where invoice_no is not null) c where n > 0;
select setval('public.receipt_no_seq', 1000 + n, true)
from (select count(*) n from public.order_payments where receipt_no is not null) c where n > 0;

-- Dispatch numbers the invoice and challan; otherwise they are fixed.
-- Fires after sales_orders_guard (name order), so status is already validated.
create or replace function private.number_order_documents()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.invoice_no := null;
    new.challan_no := null;
    return new;
  end if;
  if private.guards_off() then return new; end if;
  new.invoice_no := old.invoice_no;
  new.challan_no := old.challan_no;
  if new.status = 'dispatched' and old.status is distinct from 'dispatched' and old.invoice_no is null then
    new.invoice_no := private.brand_number('AEP-INV-' || to_char(now(), 'YYYY') || '-' || nextval('public.invoice_no_seq'), new.brand);
    new.challan_no := private.brand_number('AEP-DC-' || to_char(now(), 'YYYY') || '-' || nextval('public.challan_no_seq'), new.brand);
  end if;
  return new;
end $$;
create trigger sales_orders_numbering before insert or update on public.sales_orders
  for each row execute function private.number_order_documents();

-- Every payment gets a receipt number (after order_payments_guard, by name).
create or replace function private.number_receipt()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.receipt_no := private.brand_number(
    'AEP-RCP-' || to_char(new.paid_on, 'YYYY') || '-' || nextval('public.receipt_no_seq'),
    (private.order_row(new.order_id)).brand);
  return new;
end $$;
create trigger order_payments_receipt before insert on public.order_payments
  for each row execute function private.number_receipt();

revoke all on sequence public.invoice_no_seq, public.challan_no_seq, public.receipt_no_seq from anon;
revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;
