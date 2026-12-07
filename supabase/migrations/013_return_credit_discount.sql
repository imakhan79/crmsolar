-- =============================================================================
-- 013: Returns are credited at the price actually charged.
--
-- 012 credited a return at the line's list price, so on a discounted order a
-- full return credited more than the order total. The order discount is now
-- spread across the lines in proportion to their value.
-- =============================================================================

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
  -- Credit what was actually charged: the order discount is spread across every line.
  if o.subtotal_pkr > 0 and o.discount_pkr > 0 then
    new.unit_price_pkr := round(new.unit_price_pkr * o.total_pkr / o.subtotal_pkr, 2);
  end if;
  back := (select coalesce(sum(qty), 0) from public.order_returns where order_id = new.order_id and equipment_id = new.equipment_id);
  if back + new.qty > sold then
    raise exception 'Only % of % can still be returned', sold - back, private.item_label(new.equipment_id);
  end if;
  return new;
end $$;
