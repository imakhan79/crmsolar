-- =============================================================================
-- 005: Two brands in one CRM — AE Power (solar EPC) and AE Solar (Huawei trading).
--
-- Every customer-facing record carries a brand. Leads choose it; everything
-- downstream inherits it from its parent so a chain never mixes brands:
--   lead -> proposal -> project -> warranty serials, project -> ticket.
-- AE Solar documents are numbered AES-… instead of AEP-….
-- Existing rows all belong to AE Power (the column default).
-- =============================================================================

create type public.brand as enum ('ae_power', 'ae_solar');

alter table public.leads           add column brand public.brand not null default 'ae_power';
alter table public.proposals       add column brand public.brand not null default 'ae_power';
alter table public.projects        add column brand public.brand not null default 'ae_power';
alter table public.equipment_units add column brand public.brand not null default 'ae_power';
alter table public.tickets         add column brand public.brand not null default 'ae_power';

create index leads_brand_idx           on public.leads (brand, branch_id);
create index proposals_brand_idx       on public.proposals (brand, branch_id);
create index projects_brand_idx        on public.projects (brand, branch_id);
create index equipment_units_brand_idx on public.equipment_units (brand, branch_id);
create index tickets_brand_idx         on public.tickets (brand, branch_id);

-- -----------------------------------------------------------------------------
-- Helpers (same shape as private.lead_branch & co.)
-- -----------------------------------------------------------------------------
create or replace function private.lead_brand(l uuid)
returns public.brand language sql stable security definer set search_path = '' as $$
  select brand from public.leads where id = l
$$;

create or replace function private.proposal_brand(p uuid)
returns public.brand language sql stable security definer set search_path = '' as $$
  select brand from public.proposals where id = p
$$;

create or replace function private.project_brand(p uuid)
returns public.brand language sql stable security definer set search_path = '' as $$
  select brand from public.projects where id = p
$$;

-- AEP-Q-2026-1001 -> AES-Q-2026-1001 for AE Solar.
create or replace function private.brand_number(no text, b public.brand)
returns text language sql immutable set search_path = '' as $$
  select case when b = 'ae_solar' then regexp_replace(no, '^AEP-', 'AES-') else no end
$$;

-- -----------------------------------------------------------------------------
-- Inheritance triggers. These always run (even with guards bypassed, e.g. when
-- accepting a proposal opens its project) because they keep data consistent.
-- -----------------------------------------------------------------------------

-- Leads: brand is chosen at creation and can change only until a proposal exists.
create or replace function private.brand_leads()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.brand is distinct from old.brand
     and exists (select 1 from public.proposals where lead_id = new.id) then
    raise exception 'This lead already has a quotation; its company can no longer change';
  end if;
  return new;
end $$;
create trigger leads_brand before update of brand on public.leads
  for each row execute function private.brand_leads();

create or replace function private.brand_proposals()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.brand := coalesce(private.lead_brand(new.lead_id), new.brand);
  if tg_op = 'INSERT' then
    new.proposal_no := private.brand_number(new.proposal_no, new.brand);
  else
    new.proposal_no := old.proposal_no;
  end if;
  return new;
end $$;
create trigger proposals_brand before insert or update on public.proposals
  for each row execute function private.brand_proposals();

create or replace function private.brand_projects()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.brand := coalesce(private.proposal_brand(new.proposal_id), private.lead_brand(new.lead_id), new.brand);
    new.project_no := private.brand_number(new.project_no, new.brand);
  else
    new.brand := old.brand;
  end if;
  return new;
end $$;
create trigger projects_brand before insert or update on public.projects
  for each row execute function private.brand_projects();

create or replace function private.brand_units()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.brand := coalesce(private.project_brand(new.project_id), new.brand);
  return new;
end $$;
create trigger equipment_units_brand before insert or update on public.equipment_units
  for each row execute function private.brand_units();

-- Tickets: a linked project decides the brand; walk-ins keep the one chosen.
create or replace function private.brand_tickets()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.project_id is not null then
    new.brand := private.project_brand(new.project_id);
  elsif tg_op = 'UPDATE' then
    new.brand := old.brand;
  end if;
  if tg_op = 'INSERT' then
    new.ticket_no := private.brand_number(new.ticket_no, new.brand);
  end if;
  return new;
end $$;
create trigger tickets_brand before insert or update on public.tickets
  for each row execute function private.brand_tickets();

revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;
