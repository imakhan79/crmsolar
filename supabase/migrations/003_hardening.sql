-- =============================================================================
-- 003_hardening.sql — enforce role rules in the database, not just in app code.
--
-- Every signed-in browser holds the publishable key + a user JWT, so anything a
-- server action checks can be bypassed by calling the Data API directly. These
-- triggers make the database the source of truth for:
--   * per-column role rules (sign-off, stages, SLA, pricing)
--   * proposal pricing (recomputed from the catalog) and the 25% discount cap
--   * accepting a proposal -> lead won + project created, atomically
--   * same-branch links between leads/surveys/proposals/projects/tickets/people
--   * won leads cannot be deleted (would cascade away their quotations)
--   * storage writes limited to survey roles
--   * self-registered accounts start inactive; super admins create staff via RPC
--
-- Guards are skipped when there is no JWT (migrations, SQL editor, service role)
-- or inside the SECURITY DEFINER flows below (app.bypass_guards).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------
create or replace function private.guards_off()
returns boolean language sql stable set search_path = '' as $$
  select (select auth.uid()) is null or coalesce(current_setting('app.bypass_guards', true), '') = 'on'
$$;

create or replace function private.has_role(roles public.app_role[])
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select private.current_role()) = any(roles), false)
$$;

-- Is this person an active member of branch b (super admins belong to every branch)?
create or replace function private.is_branch_member(person uuid, b smallint)
returns boolean language sql stable security definer set search_path = '' as $$
  select person is null or exists (
    select 1 from public.profiles p
    where p.id = person and p.is_active and (p.branch_id = b or p.role = 'super_admin')
  )
$$;

create or replace function private.lead_branch(l uuid)
returns smallint language sql stable security definer set search_path = '' as $$
  select branch_id from public.leads where id = l
$$;

create or replace function private.project_branch(p uuid)
returns smallint language sql stable security definer set search_path = '' as $$
  select branch_id from public.projects where id = p
$$;

create or replace function private.proposal_branch(p uuid)
returns smallint language sql stable security definer set search_path = '' as $$
  select branch_id from public.proposals where id = p
$$;

-- Storage writes: branch folder + a role that works on surveys.
create or replace function private.can_write_branch_folder(object_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select (select private.has_branch_folder_access(object_name))
     and (select private.has_role('{super_admin,branch_manager,sales_exec,engineer}'))
$$;

-- -----------------------------------------------------------------------------
-- Profiles: only super admins change role, branch, active flag or email.
-- Self-registered accounts (no role in app_metadata) start inactive.
-- -----------------------------------------------------------------------------
create or replace function private.guard_profile_privileges()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.role, new.branch_id, new.is_active, new.email) is distinct from (old.role, old.branch_id, old.is_active, old.email)
     and auth.uid() is not null
     and not private.is_super_admin() then
    raise exception 'Only a super admin can change role, branch, email or active status';
  end if;
  return new;
end $$;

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

  insert into public.profiles (id, full_name, email, role, branch_id, is_active)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)),
    new.email,
    v_role,
    v_branch,
    -- Only accounts provisioned with a role (admin / create_staff) are active.
    new.raw_app_meta_data ? 'role'
  )
  on conflict (id) do nothing;
  return new;
end $$;

-- Deactivate any self-registered accounts that slipped in before this migration.
update public.profiles p set is_active = false
from auth.users u
where u.id = p.id and not (u.raw_app_meta_data ? 'role') and p.is_active;

-- Super admin creates a staff login (no service-role key needed in the app).
create or replace function public.create_staff(
  p_email text, p_full_name text, p_role public.app_role, p_branch_id smallint, p_password text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := gen_random_uuid();
  v_email text := lower(trim(p_email));
begin
  if not private.is_super_admin() then
    raise exception 'Only a super admin can create staff accounts' using errcode = '42501';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Invalid email address'; end if;
  if length(coalesce(p_password, '')) < 8 then raise exception 'Password must be at least 8 characters'; end if;
  if coalesce(trim(p_full_name), '') = '' then raise exception 'Full name is required'; end if;
  if p_role <> 'super_admin' and p_branch_id is null then raise exception 'Select a branch for this role'; end if;
  if p_branch_id is not null and not exists (select 1 from public.branches where id = p_branch_id) then
    raise exception 'Unknown branch';
  end if;
  if exists (select 1 from auth.users where lower(email) = v_email) then
    raise exception 'A user with this email already exists' using errcode = '23505';
  end if;

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change
  ) values (
    '00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', v_email,
    extensions.crypt(p_password, extensions.gen_salt('bf')), now(),
    jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', p_role, 'branch_id', p_branch_id),
    jsonb_build_object('full_name', trim(p_full_name)), now(), now(), '', '', '', ''
  );
  insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (v_id::text, v_id, jsonb_build_object('sub', v_id::text, 'email', v_email, 'email_verified', true), 'email', null, now(), now());
  return v_id;
end $$;
revoke all on function public.create_staff(text, text, public.app_role, smallint, text) from public, anon;
grant execute on function public.create_staff(text, text, public.app_role, smallint, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Leads
-- -----------------------------------------------------------------------------
create or replace function private.guard_leads()
returns trigger language plpgsql set search_path = '' as $$
begin
  if private.guards_off() then return new; end if;
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
    new.created_at := now();
    new.stage_changed_at := now();
    if new.stage in ('closed_won') then
      raise exception 'A lead is won by accepting a proposal';
    end if;
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    if new.stage = 'closed_won' and old.stage <> 'closed_won' and not exists (
      select 1 from public.proposals p where p.lead_id = new.id and p.status = 'accepted'
    ) then
      raise exception 'A lead is won by accepting a proposal';
    end if;
  end if;
  if new.assigned_to is distinct from (case when tg_op = 'UPDATE' then old.assigned_to end)
     and not private.is_branch_member(new.assigned_to, new.branch_id) then
    raise exception 'Owner must be an active member of this branch';
  end if;
  return new;
end $$;
create trigger leads_guard before insert or update on public.leads
  for each row execute function private.guard_leads();

create or replace function private.guard_lead_delete()
returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.projects where lead_id = old.id)
     or exists (select 1 from public.proposals where lead_id = old.id and status = 'accepted') then
    raise exception 'Won leads with a project or accepted proposal cannot be deleted';
  end if;
  return old;
end $$;
create trigger leads_guard_delete before delete on public.leads
  for each row execute function private.guard_lead_delete();

-- -----------------------------------------------------------------------------
-- Site surveys
-- -----------------------------------------------------------------------------
create or replace function private.guard_surveys()
returns trigger language plpgsql set search_path = '' as $$
declare
  signoff_changed boolean;
begin
  if private.guards_off() then return new; end if;
  if tg_op = 'UPDATE' then
    new.lead_id := old.lead_id;
    new.branch_id := old.branch_id;
    new.created_at := old.created_at;
  elsif private.lead_branch(new.lead_id) is distinct from new.branch_id then
    raise exception 'Survey must belong to the lead''s branch';
  end if;

  if new.surveyor_id is distinct from (case when tg_op = 'UPDATE' then old.surveyor_id end)
     and not private.is_branch_member(new.surveyor_id, new.branch_id) then
    raise exception 'Surveyor must be an active member of this branch';
  end if;

  signoff_changed := case when tg_op = 'INSERT' then new.engineering_signoff
                          else new.engineering_signoff is distinct from old.engineering_signoff end;
  if signoff_changed then
    if not private.has_role('{super_admin,branch_manager,engineer}') then
      raise exception 'Only an engineer or manager can sign off a survey';
    end if;
    if new.engineering_signoff and (new.roof_type is null or coalesce(new.shadow_free_sqft, 0) <= 0 or new.earthing_feasible is null) then
      raise exception 'Roof type, shadow-free area and earthing feasibility are required before sign-off';
    end if;
  end if;
  -- Sign-off identity always comes from the session, never the client.
  if new.engineering_signoff then
    if signoff_changed then
      new.signed_off_by := auth.uid();
      new.signed_off_at := now();
    else
      new.signed_off_by := old.signed_off_by;
      new.signed_off_at := old.signed_off_at;
    end if;
  else
    new.signed_off_by := null;
    new.signed_off_at := null;
  end if;
  return new;
end $$;
create trigger site_surveys_guard before insert or update on public.site_surveys
  for each row execute function private.guard_surveys();

-- -----------------------------------------------------------------------------
-- Proposals: pricing recomputed from the catalog; locked once created.
-- Mirrors calculateSizing() in src/lib/solar.ts.
-- -----------------------------------------------------------------------------
create or replace function private.price_proposal()
returns trigger language plpgsql set search_path = '' as $$
declare
  pnl public.equipment_catalog;
  inv public.equipment_catalog;
  bat public.equipment_catalog;
  equipment numeric := 0;
  s numeric; prev numeric; cumulative numeric; s25 numeric := 0; payback numeric := 0;
begin
  if private.guards_off() then return new; end if;

  if tg_op = 'UPDATE' then
    if (new.lead_id, new.branch_id, new.tariff_pkr_per_kwh, new.monthly_units_kwh, new.system_kw,
        new.panel_id, new.panel_qty, new.inverter_id, new.inverter_qty, new.battery_id, new.battery_qty,
        new.structure_cost_pkr, new.bos_cost_pkr, new.installation_cost_pkr, new.net_metering_cost_pkr,
        new.discount_pkr, new.subtotal_pkr, new.total_pkr, new.annual_generation_kwh, new.annual_savings_pkr,
        new.payback_years, new.roi_25y_pct, new.valid_until, new.proposal_no, new.created_by, new.created_at)
       is distinct from
       (old.lead_id, old.branch_id, old.tariff_pkr_per_kwh, old.monthly_units_kwh, old.system_kw,
        old.panel_id, old.panel_qty, old.inverter_id, old.inverter_qty, old.battery_id, old.battery_qty,
        old.structure_cost_pkr, old.bos_cost_pkr, old.installation_cost_pkr, old.net_metering_cost_pkr,
        old.discount_pkr, old.subtotal_pkr, old.total_pkr, old.annual_generation_kwh, old.annual_savings_pkr,
        old.payback_years, old.roi_25y_pct, old.valid_until, old.proposal_no, old.created_by, old.created_at) then
      raise exception 'Proposals are locked once issued; create a new proposal instead';
    end if;
    if old.status = 'accepted' and new.status <> 'accepted' and not private.is_super_admin() then
      raise exception 'An accepted proposal can only be reopened by a super admin';
    end if;
    return new;
  end if;

  -- INSERT
  if private.lead_branch(new.lead_id) is distinct from new.branch_id then
    raise exception 'Proposal must belong to the lead''s branch';
  end if;
  if new.status not in ('draft', 'sent') then raise exception 'New proposals start as draft or sent'; end if;
  if new.tariff_pkr_per_kwh <= 0 or new.tariff_pkr_per_kwh > 200 then raise exception 'Tariff must be between 0 and 200 PKR/kWh'; end if;
  if new.panel_qty < 1 or new.inverter_qty < 1 or new.battery_qty < 0 then raise exception 'Invalid equipment quantities'; end if;
  if new.discount_pkr < 0 then raise exception 'Discount cannot be negative'; end if;

  select * into pnl from public.equipment_catalog where id = new.panel_id and type = 'panel';
  select * into inv from public.equipment_catalog where id = new.inverter_id and type = 'inverter';
  if pnl.id is null or inv.id is null then raise exception 'Select a valid panel and inverter'; end if;
  if new.battery_id is not null then
    select * into bat from public.equipment_catalog where id = new.battery_id and type = 'battery';
    if bat.id is null then raise exception 'Invalid battery'; end if;
  else
    new.battery_qty := 0;
  end if;

  new.system_kw := round(new.panel_qty * pnl.rated_w / 1000.0, 2);
  equipment := new.panel_qty * pnl.unit_price_pkr + new.inverter_qty * inv.unit_price_pkr
             + coalesce(new.battery_qty * bat.unit_price_pkr, 0);
  new.structure_cost_pkr := round(new.system_kw * 11000);
  new.bos_cost_pkr := round(new.system_kw * 14000);
  new.installation_cost_pkr := round(new.system_kw * 7000);
  new.net_metering_cost_pkr := case when new.net_metering_cost_pkr > 0
                                    then case when new.system_kw > 25 then 350000 else 150000 end
                                    else 0 end;
  new.subtotal_pkr := equipment + new.structure_cost_pkr + new.bos_cost_pkr + new.installation_cost_pkr + new.net_metering_cost_pkr;
  if new.discount_pkr > new.subtotal_pkr * 0.25 and not private.has_role('{super_admin,branch_manager}') then
    raise exception 'Discount above 25%% needs a branch manager or super admin';
  end if;
  new.total_pkr := greatest(0, new.subtotal_pkr - new.discount_pkr);
  new.annual_generation_kwh := round(new.system_kw * 4.0 * 365);
  new.annual_savings_pkr := round(new.annual_generation_kwh * new.tariff_pkr_per_kwh);

  cumulative := -new.total_pkr;
  for y in 1..25 loop
    s := new.annual_savings_pkr * power(0.995::numeric, y - 1) * power(1.08::numeric, y - 1);
    prev := cumulative;
    cumulative := cumulative + s;
    s25 := s25 + s;
    if payback = 0 and cumulative >= 0 and s > 0 then payback := y - 1 + (-prev) / s; end if;
  end loop;
  if payback = 0 then
    payback := case when new.annual_savings_pkr > 0 then new.total_pkr / new.annual_savings_pkr else 0 end;
  end if;
  new.payback_years := least(round(payback, 2), 999.99);
  new.roi_25y_pct := case when new.total_pkr > 0 then round((s25 - new.total_pkr) / new.total_pkr * 100, 2) else 0 end;

  new.created_by := auth.uid();
  new.created_at := now();
  new.valid_until := current_date + 15;
  return new;
end $$;
create trigger proposals_price before insert or update on public.proposals
  for each row execute function private.price_proposal();

-- Accepting a proposal wins the lead and opens the installation project, atomically.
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
      insert into public.projects (lead_id, proposal_id, branch_id, customer_name, phone, site_address, disco, utility_ref, system_kw)
      values (l.id, new.id, new.branch_id, l.customer_name, l.phone, l.address, l.disco, l.utility_ref, new.system_kw);
    end if;
    perform set_config('app.bypass_guards', 'off', true);
  elsif new.status = 'rejected' and old.status is distinct from 'rejected' then
    perform set_config('app.bypass_guards', 'on', true);
    update public.leads set stage = 'negotiation' where id = new.lead_id and stage = 'proposal_sent';
    perform set_config('app.bypass_guards', 'off', true);
  end if;
  return null;
end $$;
create trigger proposals_accepted after update of status on public.proposals
  for each row execute function private.on_proposal_accepted();

-- -----------------------------------------------------------------------------
-- Projects: stage tracks per role; core details only by managers.
-- -----------------------------------------------------------------------------
create or replace function private.guard_projects()
returns trigger language plpgsql set search_path = '' as $$
begin
  if private.guards_off() then return new; end if;
  if tg_op = 'INSERT' then
    if new.lead_id is not null and private.lead_branch(new.lead_id) is distinct from new.branch_id
       or new.proposal_id is not null and private.proposal_branch(new.proposal_id) is distinct from new.branch_id then
      raise exception 'Project must belong to the lead''s branch';
    end if;
  else
    if (new.project_no, new.lead_id, new.proposal_id, new.branch_id, new.customer_name, new.phone, new.site_address,
        new.disco, new.utility_ref, new.system_kw, new.start_date, new.commissioned_at, new.created_at,
        new.install_stage_entered_at, new.nm_stage_entered_at)
       is distinct from
       (old.project_no, old.lead_id, old.proposal_id, old.branch_id, old.customer_name, old.phone, old.site_address,
        old.disco, old.utility_ref, old.system_kw, old.start_date, old.commissioned_at, old.created_at,
        old.install_stage_entered_at, old.nm_stage_entered_at)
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
create trigger projects_guard before insert or update on public.projects
  for each row execute function private.guard_projects();

-- Projects are opened by accepting a proposal (or by a manager directly).
drop policy projects_insert on public.projects;
create policy projects_insert on public.projects for insert to authenticated
  with check ((select private.can_write(branch_id, '{branch_manager}')));

-- -----------------------------------------------------------------------------
-- Warranty units: branch always follows the project.
-- -----------------------------------------------------------------------------
create or replace function private.guard_units()
returns trigger language plpgsql set search_path = '' as $$
begin
  if private.guards_off() then return new; end if;
  if private.project_branch(new.project_id) is distinct from new.branch_id then
    raise exception 'Equipment must belong to the project''s branch';
  end if;
  if new.warranty_expires_on < new.installed_on then
    raise exception 'Warranty expiry cannot be before installation';
  end if;
  return new;
end $$;
create trigger equipment_units_guard before insert or update on public.equipment_units
  for each row execute function private.guard_units();

-- -----------------------------------------------------------------------------
-- Tickets: SLA always derived from creation time + priority; links same-branch.
-- -----------------------------------------------------------------------------
create or replace function private.ticket_sla()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not private.guards_off() then
    if tg_op = 'INSERT' then
      new.created_at := now();
      new.created_by := auth.uid();
    else
      new.created_at := old.created_at;
      new.created_by := old.created_by;
      new.ticket_no := old.ticket_no;
      new.branch_id := old.branch_id;
    end if;
    if new.project_id is distinct from (case when tg_op = 'UPDATE' then old.project_id end)
       and new.project_id is not null and private.project_branch(new.project_id) is distinct from new.branch_id then
      raise exception 'Ticket project must belong to the same branch';
    end if;
    if new.assigned_to is distinct from (case when tg_op = 'UPDATE' then old.assigned_to end)
       and not private.is_branch_member(new.assigned_to, new.branch_id) then
      raise exception 'Technician must be an active member of this branch';
    end if;
  end if;

  new.sla_due_at := coalesce(new.created_at, now()) + case new.priority
    when 'critical' then interval '8 hours'
    when 'high'     then interval '24 hours'
    when 'medium'   then interval '48 hours'
    else                 interval '72 hours'
  end;
  if new.status in ('resolved', 'closed') then
    new.resolved_at := case when tg_op = 'UPDATE' and old.status in ('resolved', 'closed') then old.resolved_at else now() end;
  else
    new.resolved_at := null;
  end if;
  if new.assigned_to is not null and new.status = 'open' then
    new.status := 'assigned';
  end if;
  return new;
end $$;

-- -----------------------------------------------------------------------------
-- Catalog: global prices affect every branch -> super admin only.
-- -----------------------------------------------------------------------------
drop policy catalog_write on public.equipment_catalog;
create policy catalog_write on public.equipment_catalog for all to authenticated
  using ((select private.is_super_admin())) with check ((select private.is_super_admin()));

-- -----------------------------------------------------------------------------
-- Storage: everyone in the branch can view; only survey roles can write.
-- -----------------------------------------------------------------------------
drop policy site_surveys_obj_insert on storage.objects;
drop policy site_surveys_obj_update on storage.objects;
drop policy site_surveys_obj_delete on storage.objects;
create policy site_surveys_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'site-surveys' and (select private.can_write_branch_folder(name)));
create policy site_surveys_obj_update on storage.objects for update to authenticated
  using (bucket_id = 'site-surveys' and (select private.can_write_branch_folder(name)))
  with check (bucket_id = 'site-surveys' and (select private.can_write_branch_folder(name)));
create policy site_surveys_obj_delete on storage.objects for delete to authenticated
  using (bucket_id = 'site-surveys' and (select private.can_write_branch_folder(name)));

revoke all on all functions in schema private from public, anon;
grant execute on all functions in schema private to authenticated;
