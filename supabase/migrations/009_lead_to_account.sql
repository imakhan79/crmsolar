-- =============================================================================
-- 009: Convert a lead into a trade (dealer) account.
--
-- The account is created from the lead's details, keeps a link back to it, and
-- the lead is marked won: for trade buyers, becoming an account is the win (AE
-- Power leads are still won by accepting a proposal). Done in one function so
-- the account and the won stage can't get out of step.
-- =============================================================================

alter table public.accounts
  add column lead_id uuid unique references public.leads (id) on delete set null;

-- A converted lead stays: its account points back to it.
create or replace function private.guard_lead_delete()
returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.projects where lead_id = old.id)
     or exists (select 1 from public.proposals where lead_id = old.id and status = 'accepted') then
    raise exception 'Won leads with a project or accepted proposal cannot be deleted';
  end if;
  if exists (select 1 from public.accounts where lead_id = old.id) then
    raise exception 'This lead was converted to an account and cannot be deleted';
  end if;
  return old;
end $$;

create or replace function public.convert_lead_to_account(
  p_lead_id uuid,
  p_kind public.account_kind default 'dealer',
  p_name text default null,
  p_contact_person text default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  l public.leads;
  new_id uuid;
begin
  select * into l from public.leads where id = p_lead_id;
  -- Same people who may create accounts in the lead's branch (and who can see the lead).
  if l.id is null or not private.can_write(l.branch_id, '{branch_manager,sales_exec}') then
    raise exception 'Lead not found or your role cannot convert it';
  end if;
  if l.stage = 'lost' then raise exception 'Reopen this lost lead before converting it'; end if;
  if exists (select 1 from public.accounts where lead_id = l.id) then
    raise exception 'This lead already has an account';
  end if;
  if exists (select 1 from public.proposals where lead_id = l.id and status = 'accepted') then
    raise exception 'This lead was already won with a proposal';
  end if;

  insert into public.accounts
    (brand, branch_id, name, kind, contact_person, phone, email, city, address, notes, assigned_to, lead_id)
  values (
    l.brand, l.branch_id,
    coalesce(nullif(trim(p_name), ''), l.customer_name),
    coalesce(p_kind, 'dealer'),
    coalesce(nullif(trim(p_contact_person), ''), l.customer_name),
    l.phone, l.email, l.city, l.address, l.notes,
    -- Keep the lead's owner if they're still an active member of the branch.
    case when private.is_branch_member(l.assigned_to, l.branch_id) then l.assigned_to else auth.uid() end,
    l.id
  )
  returning id into new_id;

  perform set_config('app.bypass_guards', 'on', true);
  update public.leads set stage = 'closed_won' where id = l.id;
  perform set_config('app.bypass_guards', 'off', true);
  return new_id;
end $$;

revoke all on function public.convert_lead_to_account(uuid, public.account_kind, text, text) from public, anon;
grant execute on function public.convert_lead_to_account(uuid, public.account_kind, text, text) to authenticated;
revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;
