-- =============================================================================
-- AE Power (aepower.pk) — Solar EPC & Operations CRM
-- 001_initial_schema.sql : enums, tables, auth trigger, branch-scoped RLS,
--                          storage bucket, realtime, and Pakistani seed data.
-- =============================================================================

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. ENUMS
-- -----------------------------------------------------------------------------
create type public.app_role as enum (
  'super_admin', 'branch_manager', 'sales_exec', 'engineer', 'net_metering_coord', 'support_agent'
);

create type public.lead_stage as enum (
  'new_inquiry', 'site_survey_scheduled', 'survey_completed', 'proposal_sent',
  'negotiation', 'closed_won', 'lost'
);

create type public.disco as enum ('LESCO', 'IESCO', 'GEPCO', 'K-Electric');

create type public.connection_type as enum ('residential', 'commercial', 'industrial', 'agricultural');

create type public.roof_type as enum ('rcc_flat', 'metal_sheet', 'tile', 'ground_mount', 'carport');

create type public.survey_status as enum ('scheduled', 'completed', 'cancelled');

create type public.equipment_type as enum ('panel', 'inverter', 'battery');

create type public.proposal_status as enum ('draft', 'sent', 'accepted', 'rejected');

create type public.installation_stage as enum (
  'material_procurement', 'structure_installation', 'panel_mounting',
  'electrical_wiring', 'inverter_commissioning', 'handover'
);

create type public.net_metering_stage as enum (
  'application_submitted', 'technical_feasibility', 'demand_notice_paid',
  'agreement_license', 'green_meter_installed'
);

create type public.ticket_category as enum (
  'grid_over_voltage', 'inverter_error', 'zero_export', 'wifi_offline', 'amc_cleaning'
);

create type public.ticket_priority as enum ('low', 'medium', 'high', 'critical');

create type public.ticket_status as enum ('open', 'assigned', 'in_progress', 'resolved', 'closed');

-- -----------------------------------------------------------------------------
-- 2. TABLES
-- -----------------------------------------------------------------------------
create table public.branches (
  id          smallint primary key,
  code        text not null unique,
  name        text not null,
  city        text not null,
  disco       public.disco not null,
  address     text,
  phone       text,
  created_at  timestamptz not null default now()
);

create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  full_name   text not null default '',
  email       text,
  phone       text,
  role        public.app_role not null default 'sales_exec',
  branch_id   smallint references public.branches (id),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index profiles_branch_idx on public.profiles (branch_id);

create table public.leads (
  id                  uuid primary key default gen_random_uuid(),
  branch_id           smallint not null references public.branches (id),
  customer_name       text not null,
  phone               text not null,
  email               text,
  address             text,
  city                text,
  disco               public.disco not null,
  utility_ref         text check (utility_ref is null or utility_ref ~ '^[0-9]{14}$'),
  connection_type     public.connection_type not null default 'residential',
  sanctioned_load_kw  numeric(8,2),
  monthly_bill_pkr    numeric(12,2) check (monthly_bill_pkr is null or monthly_bill_pkr >= 0),
  estimated_value_pkr numeric(14,2) not null default 0,
  stage               public.lead_stage not null default 'new_inquiry',
  stage_changed_at    timestamptz not null default now(),
  source              text,
  lost_reason         text,
  notes               text,
  assigned_to         uuid references public.profiles (id) on delete set null,
  created_by          uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index leads_branch_stage_idx on public.leads (branch_id, stage);
create index leads_assigned_idx on public.leads (assigned_to);
create index leads_created_by_idx on public.leads (created_by);

create table public.site_surveys (
  id                  uuid primary key default gen_random_uuid(),
  lead_id             uuid not null references public.leads (id) on delete cascade,
  branch_id           smallint not null references public.branches (id),
  status              public.survey_status not null default 'scheduled',
  scheduled_at        timestamptz,
  surveyor_id         uuid references public.profiles (id) on delete set null,
  roof_type           public.roof_type,
  shadow_free_sqft    numeric(10,2) check (shadow_free_sqft is null or shadow_free_sqft >= 0),
  azimuth_deg         numeric(5,1) check (azimuth_deg is null or azimuth_deg between 0 and 360),
  tilt_deg            numeric(4,1) check (tilt_deg is null or tilt_deg between 0 and 90),
  dc_cable_run_m      numeric(8,1) check (dc_cable_run_m is null or dc_cable_run_m >= 0),
  earthing_feasible   boolean,
  earthing_notes      text,
  structure_notes     text,
  roof_photo_paths    text[] not null default '{}',
  sld_path            text,
  engineering_signoff boolean not null default false,
  signed_off_by       uuid references public.profiles (id) on delete set null,
  signed_off_at       timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index site_surveys_lead_idx on public.site_surveys (lead_id);
create index site_surveys_branch_idx on public.site_surveys (branch_id);
create index site_surveys_surveyor_idx on public.site_surveys (surveyor_id);
create index site_surveys_signed_off_by_idx on public.site_surveys (signed_off_by);

create table public.equipment_catalog (
  id              uuid primary key default gen_random_uuid(),
  type            public.equipment_type not null,
  brand           text not null,
  model           text not null,
  rated_w         integer,        -- panels: Wp per module
  capacity_kw     numeric(6,2),   -- inverters: AC kW
  capacity_kwh    numeric(6,2),   -- batteries: usable kWh
  is_hybrid       boolean not null default false,
  unit_price_pkr  numeric(12,2) not null check (unit_price_pkr >= 0),
  warranty_years  smallint not null,
  tier            text,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  unique (type, brand, model)
);

create sequence public.proposal_no_seq start 1001;
create table public.proposals (
  id                    uuid primary key default gen_random_uuid(),
  proposal_no           text not null unique default ('AEP-Q-' || to_char(now(), 'YYYY') || '-' || nextval('public.proposal_no_seq')),
  lead_id               uuid not null references public.leads (id) on delete cascade,
  branch_id             smallint not null references public.branches (id),
  status                public.proposal_status not null default 'draft',
  tariff_pkr_per_kwh    numeric(6,2) not null,
  monthly_units_kwh     numeric(10,2) not null,
  system_kw             numeric(8,2) not null,
  panel_id              uuid references public.equipment_catalog (id),
  panel_qty             integer not null default 0,
  inverter_id           uuid references public.equipment_catalog (id),
  inverter_qty          integer not null default 0,
  battery_id            uuid references public.equipment_catalog (id),
  battery_qty           integer not null default 0,
  structure_cost_pkr    numeric(12,2) not null default 0,
  bos_cost_pkr          numeric(12,2) not null default 0,
  installation_cost_pkr numeric(12,2) not null default 0,
  net_metering_cost_pkr numeric(12,2) not null default 0,
  discount_pkr          numeric(12,2) not null default 0,
  subtotal_pkr          numeric(14,2) not null,
  total_pkr             numeric(14,2) not null,
  annual_generation_kwh numeric(12,2) not null,
  annual_savings_pkr    numeric(14,2) not null,
  payback_years         numeric(5,2) not null,
  roi_25y_pct           numeric(8,2) not null,
  valid_until           date not null default (current_date + 15),
  notes                 text,
  created_by            uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at            timestamptz not null default now()
);
create index proposals_lead_idx on public.proposals (lead_id);
create index proposals_branch_idx on public.proposals (branch_id);
create index proposals_panel_idx on public.proposals (panel_id);
create index proposals_inverter_idx on public.proposals (inverter_id);
create index proposals_battery_idx on public.proposals (battery_id);
create index proposals_created_by_idx on public.proposals (created_by);

create sequence public.project_no_seq start 501;
create table public.projects (
  id                      uuid primary key default gen_random_uuid(),
  project_no              text not null unique default ('AEP-P-' || to_char(now(), 'YYYY') || '-' || nextval('public.project_no_seq')),
  lead_id                 uuid references public.leads (id) on delete set null,
  proposal_id             uuid references public.proposals (id) on delete set null,
  branch_id               smallint not null references public.branches (id),
  customer_name           text not null,
  phone                   text,
  site_address            text,
  disco                   public.disco not null,
  utility_ref             text check (utility_ref is null or utility_ref ~ '^[0-9]{14}$'),
  system_kw               numeric(8,2) not null,
  installation_stage      public.installation_stage not null default 'material_procurement',
  install_stage_entered_at timestamptz not null default now(),
  net_metering_stage      public.net_metering_stage,
  nm_stage_entered_at     timestamptz,
  engineer_id             uuid references public.profiles (id) on delete set null,
  coordinator_id          uuid references public.profiles (id) on delete set null,
  start_date              date not null default current_date,
  commissioned_at         timestamptz,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
create index projects_branch_idx on public.projects (branch_id);
create index projects_lead_idx on public.projects (lead_id);
create index projects_proposal_idx on public.projects (proposal_id);
create index projects_engineer_idx on public.projects (engineer_id);
create index projects_coordinator_idx on public.projects (coordinator_id);

create table public.project_stage_log (
  id          bigint generated always as identity primary key,
  project_id  uuid not null references public.projects (id) on delete cascade,
  branch_id   smallint not null references public.branches (id),
  track       text not null check (track in ('installation', 'net_metering')),
  stage       text not null,
  entered_at  timestamptz not null default now(),
  changed_by  uuid references public.profiles (id) on delete set null default auth.uid()
);
create index project_stage_log_project_idx on public.project_stage_log (project_id, entered_at);
create index project_stage_log_branch_idx on public.project_stage_log (branch_id);
create index project_stage_log_changed_by_idx on public.project_stage_log (changed_by);

create table public.equipment_units (
  id                  uuid primary key default gen_random_uuid(),
  project_id          uuid not null references public.projects (id) on delete cascade,
  branch_id           smallint not null references public.branches (id),
  equipment_id        uuid not null references public.equipment_catalog (id),
  serial_no           text not null unique,
  batch_no            text,
  installed_on        date not null default current_date,
  warranty_expires_on date not null,
  notes               text,
  created_at          timestamptz not null default now()
);
create index equipment_units_project_idx on public.equipment_units (project_id);
create index equipment_units_branch_idx on public.equipment_units (branch_id);
create index equipment_units_equipment_idx on public.equipment_units (equipment_id);
create index equipment_units_batch_idx on public.equipment_units (batch_no);

create sequence public.ticket_no_seq start 2001;
create table public.tickets (
  id                uuid primary key default gen_random_uuid(),
  ticket_no         text not null unique default ('AEP-T-' || nextval('public.ticket_no_seq')),
  branch_id         smallint not null references public.branches (id),
  project_id        uuid references public.projects (id) on delete set null,
  customer_name     text not null,
  phone             text,
  category          public.ticket_category not null,
  priority          public.ticket_priority not null default 'medium',
  status            public.ticket_status not null default 'open',
  description       text,
  assigned_to       uuid references public.profiles (id) on delete set null,
  sla_due_at        timestamptz not null default now(),
  resolved_at       timestamptz,
  resolution_notes  text,
  created_by        uuid references public.profiles (id) on delete set null default auth.uid(),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index tickets_branch_status_idx on public.tickets (branch_id, status);
create index tickets_project_idx on public.tickets (project_id);
create index tickets_assigned_idx on public.tickets (assigned_to);
create index tickets_created_by_idx on public.tickets (created_by);

-- -----------------------------------------------------------------------------
-- 3. PRIVATE HELPERS (unexposed schema; used by RLS)
-- -----------------------------------------------------------------------------
create schema if not exists private;
grant usage on schema private to authenticated;

create or replace function private.current_role()
returns public.app_role
language sql stable security definer set search_path = ''
as $$
  select p.role from public.profiles p where p.id = (select auth.uid()) and p.is_active
$$;

create or replace function private.current_branch()
returns smallint
language sql stable security definer set search_path = ''
as $$
  select p.branch_id from public.profiles p where p.id = (select auth.uid()) and p.is_active
$$;

create or replace function private.is_super_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select coalesce((select private.current_role()) = 'super_admin', false)
$$;

-- Can the current user see rows of this branch?
create or replace function private.has_branch_access(b smallint)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select (select private.is_super_admin())
      or (b is not null and b = (select private.current_branch()))
$$;

-- Can the current user write rows of this branch in one of the given roles?
create or replace function private.can_write(b smallint, roles public.app_role[])
returns boolean
language sql stable security definer set search_path = ''
as $$
  select (select private.is_super_admin())
      or (b = (select private.current_branch()) and (select private.current_role()) = any(roles))
$$;

-- Storage helper: first folder of an object path is the branch id.
create or replace function private.has_branch_folder_access(object_name text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select case
    when split_part(object_name, '/', 1) ~ '^[0-9]{1,4}$'
      then private.has_branch_access(split_part(object_name, '/', 1)::smallint)
    else false
  end
$$;

revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;

-- -----------------------------------------------------------------------------
-- 4. TRIGGERS
-- -----------------------------------------------------------------------------
create or replace function private.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create trigger profiles_touch before update on public.profiles for each row execute function private.touch_updated_at();
create trigger leads_touch before update on public.leads for each row execute function private.touch_updated_at();
create trigger site_surveys_touch before update on public.site_surveys for each row execute function private.touch_updated_at();
create trigger projects_touch before update on public.projects for each row execute function private.touch_updated_at();
create trigger tickets_touch before update on public.tickets for each row execute function private.touch_updated_at();

-- New auth user -> profile. Role/branch only from app_metadata (not user-editable).
create or replace function private.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_role public.app_role;
  v_branch smallint;
begin
  begin
    v_role := coalesce((new.raw_app_meta_data ->> 'role')::public.app_role, 'sales_exec');
  exception when others then
    v_role := 'sales_exec';
  end;
  begin
    v_branch := (new.raw_app_meta_data ->> 'branch_id')::smallint;
  exception when others then
    v_branch := null;
  end;

  insert into public.profiles (id, full_name, email, role, branch_id)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)),
    new.email,
    v_role,
    v_branch
  )
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Only super_admin may change role / branch / active flag (incl. their own row via RLS).
create or replace function private.guard_profile_privileges()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.role, new.branch_id, new.is_active) is distinct from (old.role, old.branch_id, old.is_active)
     and auth.uid() is not null
     and not private.is_super_admin() then
    raise exception 'Only a super admin can change role, branch or active status';
  end if;
  return new;
end $$;

create trigger profiles_guard before update on public.profiles
  for each row execute function private.guard_profile_privileges();

-- Lead stage timestamp
create or replace function private.lead_stage_changed()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.stage is distinct from old.stage then
    new.stage_changed_at := now();
  end if;
  return new;
end $$;

create trigger leads_stage_changed before update on public.leads
  for each row execute function private.lead_stage_changed();

-- SLA due time from priority (critical 8h, high 24h, medium 48h, low 72h)
create or replace function private.ticket_sla()
returns trigger language plpgsql set search_path = '' as $$
declare
  base timestamptz := coalesce(new.created_at, now());
begin
  if tg_op = 'INSERT' or new.priority is distinct from old.priority then
    new.sla_due_at := base + case new.priority
      when 'critical' then interval '8 hours'
      when 'high'     then interval '24 hours'
      when 'medium'   then interval '48 hours'
      else                 interval '72 hours'
    end;
  end if;
  if new.status in ('resolved', 'closed') and new.resolved_at is null then
    new.resolved_at := now();
  elsif new.status not in ('resolved', 'closed') then
    new.resolved_at := null;
  end if;
  if new.assigned_to is not null and new.status = 'open' then
    new.status := 'assigned';
  end if;
  return new;
end $$;

create trigger tickets_sla before insert or update on public.tickets
  for each row execute function private.ticket_sla();

-- Project stage timestamps + audit log
create or replace function private.project_stage_before()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.installation_stage is distinct from old.installation_stage then
    new.install_stage_entered_at := now();
    if new.installation_stage = 'handover' and new.commissioned_at is null then
      new.commissioned_at := now();
    end if;
  end if;
  if new.net_metering_stage is not null
     and (tg_op = 'INSERT' or new.net_metering_stage is distinct from old.net_metering_stage) then
    new.nm_stage_entered_at := coalesce(case when tg_op = 'INSERT' then new.nm_stage_entered_at end, now());
  end if;
  return new;
end $$;

create trigger projects_stage_before before insert or update on public.projects
  for each row execute function private.project_stage_before();

create or replace function private.project_stage_after()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.installation_stage is distinct from old.installation_stage then
    insert into public.project_stage_log (project_id, branch_id, track, stage, entered_at)
    values (new.id, new.branch_id, 'installation', new.installation_stage::text, new.install_stage_entered_at);
  end if;
  if new.net_metering_stage is not null
     and (tg_op = 'INSERT' or new.net_metering_stage is distinct from old.net_metering_stage) then
    insert into public.project_stage_log (project_id, branch_id, track, stage, entered_at)
    values (new.id, new.branch_id, 'net_metering', new.net_metering_stage::text, new.nm_stage_entered_at);
  end if;
  return null;
end $$;

create trigger projects_stage_after after insert or update on public.projects
  for each row execute function private.project_stage_after();

-- -----------------------------------------------------------------------------
-- 5. ROW-LEVEL SECURITY
-- -----------------------------------------------------------------------------
alter table public.branches          enable row level security;
alter table public.profiles          enable row level security;
alter table public.leads             enable row level security;
alter table public.site_surveys      enable row level security;
alter table public.equipment_catalog enable row level security;
alter table public.proposals         enable row level security;
alter table public.projects          enable row level security;
alter table public.project_stage_log enable row level security;
alter table public.equipment_units   enable row level security;
alter table public.tickets           enable row level security;

-- Branches: everyone signed in can read; only super_admin writes.
create policy branches_select on public.branches for select to authenticated using (true);
create policy branches_write on public.branches for all to authenticated
  using ((select private.is_super_admin())) with check ((select private.is_super_admin()));

-- Profiles
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select private.has_branch_access(branch_id)));
create policy profiles_update_self on public.profiles for update to authenticated
  using (id = (select auth.uid()) or (select private.is_super_admin()))
  with check (id = (select auth.uid()) or (select private.is_super_admin()));

-- Equipment catalog: all read; super_admin / branch_manager write.
create policy catalog_select on public.equipment_catalog for select to authenticated using (true);
create policy catalog_write on public.equipment_catalog for all to authenticated
  using ((select private.current_role()) in ('super_admin', 'branch_manager'))
  with check ((select private.current_role()) in ('super_admin', 'branch_manager'));

-- Generic branch-scoped policies
-- leads: sales + managers write
create policy leads_select on public.leads for select to authenticated
  using ((select private.has_branch_access(branch_id)));
create policy leads_insert on public.leads for insert to authenticated
  with check ((select private.can_write(branch_id, '{branch_manager,sales_exec}')));
create policy leads_update on public.leads for update to authenticated
  using ((select private.can_write(branch_id, '{branch_manager,sales_exec,engineer}')))
  with check ((select private.can_write(branch_id, '{branch_manager,sales_exec,engineer}')));
create policy leads_delete on public.leads for delete to authenticated
  using ((select private.can_write(branch_id, '{branch_manager}')));

-- site surveys: sales schedule, engineers complete
create policy surveys_select on public.site_surveys for select to authenticated
  using ((select private.has_branch_access(branch_id)));
create policy surveys_insert on public.site_surveys for insert to authenticated
  with check ((select private.can_write(branch_id, '{branch_manager,sales_exec,engineer}')));
create policy surveys_update on public.site_surveys for update to authenticated
  using ((select private.can_write(branch_id, '{branch_manager,sales_exec,engineer}')))
  with check ((select private.can_write(branch_id, '{branch_manager,sales_exec,engineer}')));
create policy surveys_delete on public.site_surveys for delete to authenticated
  using ((select private.can_write(branch_id, '{branch_manager}')));

-- proposals
create policy proposals_select on public.proposals for select to authenticated
  using ((select private.has_branch_access(branch_id)));
create policy proposals_insert on public.proposals for insert to authenticated
  with check ((select private.can_write(branch_id, '{branch_manager,sales_exec,engineer}')));
create policy proposals_update on public.proposals for update to authenticated
  using ((select private.can_write(branch_id, '{branch_manager,sales_exec,engineer}')))
  with check ((select private.can_write(branch_id, '{branch_manager,sales_exec,engineer}')));
create policy proposals_delete on public.proposals for delete to authenticated
  using ((select private.can_write(branch_id, '{branch_manager}')));

-- projects
create policy projects_select on public.projects for select to authenticated
  using ((select private.has_branch_access(branch_id)));
create policy projects_insert on public.projects for insert to authenticated
  with check ((select private.can_write(branch_id, '{branch_manager,sales_exec,engineer}')));
create policy projects_update on public.projects for update to authenticated
  using ((select private.can_write(branch_id, '{branch_manager,engineer,net_metering_coord}')))
  with check ((select private.can_write(branch_id, '{branch_manager,engineer,net_metering_coord}')));
create policy projects_delete on public.projects for delete to authenticated
  using ((select private.can_write(branch_id, '{branch_manager}')));

-- project stage log: read-only for users (written by trigger)
create policy stage_log_select on public.project_stage_log for select to authenticated
  using ((select private.has_branch_access(branch_id)));

-- equipment units (warranty vault)
create policy units_select on public.equipment_units for select to authenticated
  using ((select private.has_branch_access(branch_id)));
create policy units_insert on public.equipment_units for insert to authenticated
  with check ((select private.can_write(branch_id, '{branch_manager,engineer}')));
create policy units_update on public.equipment_units for update to authenticated
  using ((select private.can_write(branch_id, '{branch_manager,engineer}')))
  with check ((select private.can_write(branch_id, '{branch_manager,engineer}')));
create policy units_delete on public.equipment_units for delete to authenticated
  using ((select private.can_write(branch_id, '{branch_manager}')));

-- tickets
create policy tickets_select on public.tickets for select to authenticated
  using ((select private.has_branch_access(branch_id)));
create policy tickets_insert on public.tickets for insert to authenticated
  with check ((select private.can_write(branch_id, '{branch_manager,support_agent,engineer,sales_exec}')));
create policy tickets_update on public.tickets for update to authenticated
  using ((select private.can_write(branch_id, '{branch_manager,support_agent,engineer}')))
  with check ((select private.can_write(branch_id, '{branch_manager,support_agent,engineer}')));
create policy tickets_delete on public.tickets for delete to authenticated
  using ((select private.can_write(branch_id, '{branch_manager}')));

-- Data API grants (RLS above restricts rows). anon gets nothing.
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke all on public.project_stage_log from authenticated;
grant select on public.project_stage_log to authenticated;

-- -----------------------------------------------------------------------------
-- 6. STORAGE: private bucket for roof photos & SLDs, path = {branch_id}/{survey_id}/{file}
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('site-surveys', 'site-surveys', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do nothing;

create policy site_surveys_obj_select on storage.objects for select to authenticated
  using (bucket_id = 'site-surveys' and (select private.has_branch_folder_access(name)));
create policy site_surveys_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'site-surveys' and (select private.has_branch_folder_access(name)));
create policy site_surveys_obj_update on storage.objects for update to authenticated
  using (bucket_id = 'site-surveys' and (select private.has_branch_folder_access(name)))
  with check (bucket_id = 'site-surveys' and (select private.has_branch_folder_access(name)));
create policy site_surveys_obj_delete on storage.objects for delete to authenticated
  using (bucket_id = 'site-surveys' and (select private.has_branch_folder_access(name)));

-- -----------------------------------------------------------------------------
-- 7. REALTIME (RLS applies to postgres_changes)
-- -----------------------------------------------------------------------------
alter publication supabase_realtime add table public.leads, public.tickets;

-- -----------------------------------------------------------------------------
-- 8. SEED DATA
-- -----------------------------------------------------------------------------
insert into public.branches (id, code, name, city, disco, address, phone) values
  (1, 'LHR', 'AE Power Lahore',     'Lahore',     'LESCO',      '96-B, Main Boulevard, Gulberg III, Lahore',        '+92 42 3578 1100'),
  (2, 'ISB', 'AE Power Islamabad',  'Islamabad',  'IESCO',      'Office 12, Blue Area, Jinnah Avenue, Islamabad',  '+92 51 2870 4400'),
  (3, 'GRW', 'AE Power Gujranwala', 'Gujranwala', 'GEPCO',      'GT Road, Near Sheranwala Bagh, Gujranwala',       '+92 55 3820 900'),
  (4, 'KHI', 'AE Power Karachi',    'Karachi',    'K-Electric', 'Plot 34-C, Shahrah-e-Faisal, PECHS, Karachi',     '+92 21 3455 7700');

insert into public.equipment_catalog (type, brand, model, rated_w, capacity_kw, capacity_kwh, is_hybrid, unit_price_pkr, warranty_years, tier) values
  ('panel', 'Longi',          'Hi-MO 6 LR5-72HTH-585M',   585, null, null, false, 17550, 12, 'Tier-1'),
  ('panel', 'Longi',          'Hi-MO 7 LR7-72HGD-615M',   615, null, null, false, 18900, 12, 'Tier-1'),
  ('panel', 'Jinko',          'Tiger Neo JKM580N-72HL4',  580, null, null, false, 16820, 12, 'Tier-1'),
  ('panel', 'Jinko',          'Tiger Neo JKM620N-78HL4',  620, null, null, false, 18350, 12, 'Tier-1'),
  ('panel', 'Canadian Solar', 'TOPBiHiKu6 CS6.2-66TB-590', 590, null, null, false, 17100, 12, 'Tier-1'),
  ('inverter', 'Huawei',  'SUN2000-6KTL-L1 (Hybrid)',  null,  6, null, true,  295000, 10, 'Tier-1'),
  ('inverter', 'Huawei',  'SUN2000-10KTL-M1',          null, 10, null, false, 365000, 10, 'Tier-1'),
  ('inverter', 'Huawei',  'SUN2000-50KTL-M3',          null, 50, null, false, 985000, 10, 'Tier-1'),
  ('inverter', 'Sungrow', 'SG10RT',                    null, 10, null, false, 335000, 10, 'Tier-1'),
  ('inverter', 'Sungrow', 'SG25CX-P2',                 null, 25, null, false, 610000, 10, 'Tier-1'),
  ('inverter', 'Solis',   'S6-EH1P6K-L (Hybrid)',      null,  6, null, true,  245000,  5, 'Tier-1'),
  ('inverter', 'Solis',   'S5-GC15K',                  null, 15, null, false, 390000,  5, 'Tier-1'),
  ('inverter', 'GoodWe',  'GW10K-ET (Hybrid)',         null, 10, null, true,  465000, 10, 'Tier-1'),
  ('inverter', 'GoodWe',  'GW20K-SDT-20',              null, 20, null, false, 520000, 10, 'Tier-1'),
  ('battery', 'Huawei',   'LUNA2000-5-S0',             null, null,  5.00, false, 445000, 10, 'Tier-1'),
  ('battery', 'Pylontech','US5000 (4.8 kWh)',          null, null,  4.80, false, 365000, 10, 'Tier-1'),
  ('battery', 'Dyness',   'PowerBox Pro 10.24 kWh',    null, null, 10.24, false, 720000, 10, 'Tier-1');

-- Leads (realistic Pakistani customers, 14-digit reference numbers)
insert into public.leads (branch_id, customer_name, phone, email, address, city, disco, utility_ref, connection_type, sanctioned_load_kw, monthly_bill_pkr, estimated_value_pkr, stage, source, created_at, stage_changed_at) values
  (1, 'Muhammad Usman Tariq',      '+92 300 4412876', 'usman.tariq@gmail.com',    '45-C, Phase 5, DHA, Lahore',               'Lahore',     'LESCO', '04112345678901', 'residential', 15,  68000,  2150000, 'new_inquiry',            'Facebook Ads',  now() - interval '2 days',  now() - interval '2 days'),
  (1, 'Ayesha Rehman',             '+92 321 8890234', 'ayesha.r@outlook.com',     '12-K, Model Town, Lahore',                 'Lahore',     'LESCO', '04112345678902', 'residential', 10,  45000,  1480000, 'site_survey_scheduled',  'Website',       now() - interval '9 days',  now() - interval '3 days'),
  (1, 'Haji Abdul Ghaffar & Sons', '+92 333 4561209', 'ghaffar.textiles@gmail.com','Sundar Industrial Estate, Raiwind Road',  'Lahore',     'LESCO', '04112345678903', 'industrial',  250, 1850000, 42500000, 'proposal_sent',         'Referral',      now() - interval '25 days', now() - interval '6 days'),
  (1, 'Bilal Ahmed Chaudhry',      '+92 302 7718345', null,                       '78-A, Johar Town, Lahore',                 'Lahore',     'LESCO', '04112345678904', 'residential', 12,  52000,  1720000, 'negotiation',            'Walk-in',       now() - interval '30 days', now() - interval '4 days'),
  (1, 'Fatima Hospital Trust',     '+92 42 35761234', 'admin@fatimahospital.pk',  'Ferozepur Road, Lahore',                   'Lahore',     'LESCO', '04112345678905', 'commercial',  80,  620000, 11800000, 'closed_won',             'Referral',      now() - interval '70 days', now() - interval '48 days'),
  (1, 'Sana Iqbal',                '+92 345 1122987', null,                       'Bahria Town, Sector C, Lahore',            'Lahore',     'LESCO', '04112345678906', 'residential', 8,   38000,  1150000, 'lost',                   'Facebook Ads',  now() - interval '40 days', now() - interval '20 days'),
  (2, 'Col. (R) Javed Akhtar',     '+92 300 5009871', 'javed.akhtar@gmail.com',   'House 21, Street 14, F-7/2, Islamabad',    'Islamabad',  'IESCO', '14112345678901', 'residential', 20,  92000,  2950000, 'survey_completed',       'Referral',      now() - interval '14 days', now() - interval '2 days'),
  (2, 'Margalla Heights School',   '+92 51 2264590',  'principal@mhs.edu.pk',     'Sector E-11/3, Islamabad',                 'Islamabad',  'IESCO', '14112345678902', 'commercial',  60,  410000,  8400000, 'proposal_sent',          'Website',       now() - interval '21 days', now() - interval '5 days'),
  (2, 'Nadia Hussain',             '+92 331 6654321', null,                       'Bahria Enclave, Sector H, Islamabad',      'Islamabad',  'IESCO', '14112345678903', 'residential', 10,  41000,  1390000, 'new_inquiry',            'Google Ads',    now() - interval '1 day',   now() - interval '1 day'),
  (2, 'Raja Farm House',           '+92 312 9987123', null,                       'Chak Shahzad, Islamabad',                  'Islamabad',  'IESCO', '14112345678904', 'agricultural',25,  135000,  3650000, 'closed_won',             'Walk-in',       now() - interval '95 days', now() - interval '80 days'),
  (3, 'Gujranwala Fans Industries','+92 55 3256780',  'gfi.office@gmail.com',     'Small Industrial Estate, Gujranwala',      'Gujranwala', 'GEPCO', '24112345678901', 'industrial',  150, 1120000, 24800000, 'negotiation',            'Referral',      now() - interval '33 days', now() - interval '8 days'),
  (3, 'Imran Butt',                '+92 300 6431298', null,                       'Satellite Town, Block D, Gujranwala',      'Gujranwala', 'GEPCO', '24112345678902', 'residential', 10,  43000,  1420000, 'site_survey_scheduled',  'Facebook Ads',  now() - interval '6 days',  now() - interval '2 days'),
  (3, 'Rana Rice Mills',           '+92 321 7412589', null,                       'Kamoke Road, Gujranwala',                  'Gujranwala', 'GEPCO', '24112345678903', 'industrial',  120, 870000,  19500000, 'closed_won',             'Referral',      now() - interval '120 days',now() - interval '100 days'),
  (4, 'Syed Kamran Ali',           '+92 300 2223344', 'kamran.ali@yahoo.com',     'Block 13-D, Gulshan-e-Iqbal, Karachi',     'Karachi',    'K-Electric', '34112345678901', 'residential', 15, 76000,  2280000, 'proposal_sent',          'Website',       now() - interval '12 days', now() - interval '3 days'),
  (4, 'Clifton Marine Foods',      '+92 21 35871234', 'ops@cliftonmarine.pk',     'Korangi Industrial Area, Karachi',         'Karachi',    'K-Electric', '34112345678902', 'industrial', 200, 1540000, 33600000, 'closed_won',            'Referral',      now() - interval '85 days', now() - interval '60 days'),
  (4, 'Hina Siddiqui',             '+92 333 2145678', null,                       'DHA Phase 6, Karachi',                     'Karachi',    'K-Electric', '34112345678903', 'residential', 12, 58000,  1810000, 'new_inquiry',            'Instagram',     now() - interval '3 hours', now() - interval '3 hours'),
  (4, 'Al-Madina Super Store',     '+92 21 34567890', null,                       'Tariq Road, PECHS, Karachi',               'Karachi',    'K-Electric', '34112345678904', 'commercial', 40, 285000,  5700000, 'survey_completed',       'Walk-in',       now() - interval '16 days', now() - interval '4 days');

-- Site surveys
insert into public.site_surveys (lead_id, branch_id, status, scheduled_at, roof_type, shadow_free_sqft, azimuth_deg, tilt_deg, dc_cable_run_m, earthing_feasible, earthing_notes, structure_notes, engineering_signoff, signed_off_at)
select l.id, l.branch_id, v.status::public.survey_status, now() + v.sched, v.roof::public.roof_type, v.sqft, v.az, v.tilt, v.cable, v.earth, v.enotes, v.snotes, v.signoff, case when v.signoff then now() - interval '1 day' end
from (values
  ('04112345678902', 'scheduled', interval '2 days',  null,          null::numeric, null::numeric, null::numeric, null::numeric, null::boolean, null, null, false),
  ('24112345678902', 'scheduled', interval '1 day',   null,          null, null, null, null, null, null, null, false),
  ('14112345678901', 'completed', interval '-3 days', 'rcc_flat',    1450, 180, 25, 32, true,  'Chemical earthing pit feasible in rear lawn', 'Elevated GI structure 7 ft to keep roof usable', true),
  ('34112345678904', 'completed', interval '-5 days', 'metal_sheet', 3800, 175, 10, 48, true,  'Existing earthing grid, resistance 1.8 Ω',  'Purlin-mounted rails; check sheet gauge', false),
  ('04112345678903', 'completed', interval '-20 days','metal_sheet', 26500,180, 12, 85, true,  'Three new pits required near LT panel',     'Factory sheds A & B, mini-rail system', true),
  ('04112345678905', 'completed', interval '-55 days','rcc_flat',    8600, 180, 22, 60, true,  'Hospital earthing upgraded',                'Ballast-free elevated structure', true)
) as v(ref, status, sched, roof, sqft, az, tilt, cable, earth, enotes, snotes, signoff)
join public.leads l on l.utility_ref = v.ref;

-- Proposals for leads in proposal/negotiation/won stages
insert into public.proposals (lead_id, branch_id, status, tariff_pkr_per_kwh, monthly_units_kwh, system_kw, panel_id, panel_qty, inverter_id, inverter_qty,
  structure_cost_pkr, bos_cost_pkr, installation_cost_pkr, net_metering_cost_pkr, discount_pkr, subtotal_pkr, total_pkr,
  annual_generation_kwh, annual_savings_pkr, payback_years, roi_25y_pct, created_at)
select l.id, l.branch_id, v.status::public.proposal_status, 58, round(l.monthly_bill_pkr / 58), v.kw,
  (select id from public.equipment_catalog where model = v.panel), v.pqty,
  (select id from public.equipment_catalog where model = v.inv), v.iqty,
  v.kw * 11000, v.kw * 14000, v.kw * 7000, v.nm, v.disc, v.sub, v.sub - v.disc,
  v.kw * 1460, v.kw * 1460 * 58, round(((v.sub - v.disc) / (v.kw * 1460 * 58))::numeric, 2),
  round(((v.kw * 1460 * 58 * 23.5 - (v.sub - v.disc)) / (v.sub - v.disc) * 100)::numeric, 2),
  l.stage_changed_at
from (values
  ('04112345678903', 'sent',     250.25, 'Hi-MO 7 LR7-72HGD-615M',  407, 'SUN2000-50KTL-M3', 5, 450000, 1500000, 42150000),
  ('04112345678904', 'sent',      12.87, 'Hi-MO 6 LR5-72HTH-585M',   22, 'SUN2000-10KTL-M1', 1, 150000,   50000,  1735000),
  ('04112345678905', 'accepted',  80.24, 'Tiger Neo JKM580N-72HL4', 138, 'SG25CX-P2',        3, 300000,  300000, 11950000),
  ('14112345678902', 'sent',      60.18, 'TOPBiHiKu6 CS6.2-66TB-590',102,'GW20K-SDT-20',     3, 250000,       0,  8400000),
  ('14112345678904', 'accepted',  25.35, 'Hi-MO 6 LR5-72HTH-585M',   45, 'SG25CX-P2',        1, 175000,   60000,  3710000),
  ('24112345678901', 'sent',     150.04, 'Tiger Neo JKM620N-78HL4', 242, 'SUN2000-50KTL-M3', 3, 350000,  800000, 25600000),
  ('24112345678903', 'accepted', 120.12, 'Hi-MO 6 LR5-72HTH-585M',  205, 'SUN2000-50KTL-M3', 2, 350000,  500000, 20000000),
  ('34112345678901', 'sent',      15.34, 'TOPBiHiKu6 CS6.2-66TB-590', 26,'S5-GC15K',         1, 150000,       0,  2280000),
  ('34112345678902', 'accepted', 200.10, 'Tiger Neo JKM580N-72HL4', 345, 'SUN2000-50KTL-M3', 4, 450000, 1200000, 34800000)
) as v(ref, status, kw, panel, pqty, inv, iqty, nm, disc, sub)
join public.leads l on l.utility_ref = v.ref;

-- Projects for closed-won leads
insert into public.projects (lead_id, proposal_id, branch_id, customer_name, phone, site_address, disco, utility_ref, system_kw,
  installation_stage, net_metering_stage, nm_stage_entered_at, start_date, commissioned_at, created_at)
select l.id, p.id, l.branch_id, l.customer_name, l.phone, l.address, l.disco, l.utility_ref, p.system_kw,
  v.inst::public.installation_stage, v.nm::public.net_metering_stage, now() - v.nm_age, (now() - v.age)::date,
  case when v.inst = 'handover' then now() - v.comm end, now() - v.age
from (values
  ('04112345678905', 'handover',              'agreement_license',     interval '19 days', interval '45 days',  interval '30 days'),
  ('14112345678904', 'handover',              'green_meter_installed', interval '20 days', interval '78 days',  interval '62 days'),
  ('24112345678903', 'handover',              'green_meter_installed', interval '35 days', interval '98 days',  interval '75 days'),
  ('34112345678902', 'inverter_commissioning','technical_feasibility', interval '16 days', interval '58 days',  null)
) as v(ref, inst, nm, nm_age, age, comm)
join public.leads l on l.utility_ref = v.ref
join public.proposals p on p.lead_id = l.id;

-- Historical commissioned projects (capacity chart, warranty vault)
insert into public.projects (branch_id, customer_name, phone, site_address, disco, utility_ref, system_kw, installation_stage, net_metering_stage, nm_stage_entered_at, start_date, commissioned_at, created_at)
select v.b, v.name, v.phone, v.addr, v.disco::public.disco, v.ref, v.kw, 'handover', 'green_meter_installed', now() - v.comm + interval '25 days',
  (now() - v.comm - interval '20 days')::date, now() - v.comm, now() - v.comm - interval '20 days'
from (values
  (1::smallint, 'Packages Mall Food Court',  '+92 42 111 000 222', 'Walton Road, Lahore',          'LESCO',      '04199999000001',  95.0, interval '330 days'),
  (1::smallint, 'Dr. Khalid Mahmood',        '+92 300 8456712',    'Cantt, Lahore',                'LESCO',      '04199999000002',  15.2, interval '290 days'),
  (2::smallint, 'Serena Business Complex',   '+92 51 2870000',     'G-5, Islamabad',               'IESCO',      '14199999000001', 120.0, interval '260 days'),
  (3::smallint, 'Master Tiles Warehouse',    '+92 55 3891234',     'Sialkot Bypass, Gujranwala',   'GEPCO',      '24199999000001',  60.0, interval '230 days'),
  (4::smallint, 'Bahadurabad Residency',     '+92 21 34935678',    'Bahadurabad, Karachi',         'K-Electric', '34199999000001',  35.4, interval '200 days'),
  (1::smallint, 'Ali Raza Residence',        '+92 321 4567123',    'Wapda Town, Lahore',           'LESCO',      '04199999000003',  10.5, interval '170 days'),
  (2::smallint, 'Faisal Hills Villas',       '+92 333 5123456',    'Faisal Hills, Islamabad',      'IESCO',      '14199999000002',  45.0, interval '140 days'),
  (4::smallint, 'Saddar Pharma Distributors','+92 21 32723456',    'Saddar, Karachi',              'K-Electric', '34199999000002',  75.0, interval '110 days')
) as v(b, name, phone, addr, disco, ref, kw, comm);

-- Warranty vault: serialised equipment per project
insert into public.equipment_units (project_id, branch_id, equipment_id, serial_no, batch_no, installed_on, warranty_expires_on)
select pr.id, pr.branch_id, e.id,
  case e.type when 'panel' then 'LR' when 'inverter' then 'HW' else 'BT' end || to_char(pr.created_at, 'YYMM') || lpad((row_number() over ())::text, 6, '0'),
  case when e.type = 'panel' then 'BATCH-' || to_char(pr.created_at, 'YYYYMM') || '-' || substr(md5(pr.id::text), 1, 4) end,
  coalesce(pr.commissioned_at, pr.created_at)::date,
  (coalesce(pr.commissioned_at, pr.created_at) + make_interval(years => e.warranty_years))::date
from public.projects pr
cross join lateral (
  select * from public.equipment_catalog c
  where c.model in ('Hi-MO 6 LR5-72HTH-585M', 'SUN2000-10KTL-M1', 'LUNA2000-5-S0')
) e
cross join generate_series(1, case when e.type = 'panel' then 3 else 1 end) g;

-- Support tickets (SLA trigger computes due time from priority)
insert into public.tickets (branch_id, project_id, customer_name, phone, category, priority, status, description, created_at)
select pr.branch_id, pr.id, pr.customer_name, pr.phone, v.cat::public.ticket_category, v.pri::public.ticket_priority, v.st::public.ticket_status, v.descr, now() - v.age
from (values
  ('04112345678905', 'grid_over_voltage', 'critical', 'open',        'Inverter tripping at 258V on phase B during noon peak', interval '5 hours'),
  ('14112345678904', 'wifi_offline',      'low',      'open',        'FusionSolar app shows plant offline since yesterday', interval '20 hours'),
  ('24112345678903', 'zero_export',       'high',     'in_progress', 'Green meter shows zero export for 3 days', interval '30 hours'),
  ('34112345678902', 'inverter_error',    'high',     'open',        'SG25CX showing error 0x0021 PV insulation fault', interval '2 hours'),
  ('04199999000001', 'amc_cleaning',      'medium',   'assigned',    'Quarterly AMC panel cleaning due', interval '26 hours'),
  ('14199999000001', 'inverter_error',    'critical', 'open',        'One of three inverters not starting in the morning', interval '9 hours'),
  ('34199999000001', 'amc_cleaning',      'low',      'resolved',    'Monsoon post-cleaning completed', interval '4 days')
) as v(ref, cat, pri, st, descr, age)
join public.projects pr on pr.utility_ref = v.ref;
