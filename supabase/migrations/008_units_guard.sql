-- =============================================================================
-- 008: Serials recorded against a sales order are checked for every writer
-- (branch, dispatched status, no more serials than units sold), not only for
-- signed-in users. Project serials keep the existing bypass for system writes.
-- =============================================================================

create or replace function private.guard_units()
returns trigger language plpgsql set search_path = '' as $$
declare
  o public.sales_orders;
  sold integer;
  recorded integer;
begin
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
  elsif not private.guards_off() and private.project_branch(new.project_id) is distinct from new.branch_id then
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
