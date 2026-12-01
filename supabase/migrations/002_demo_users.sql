-- =============================================================================
-- 002_demo_users.sql — DEMO ONLY. Creates staff logins (password: AEPower@2026)
-- across all roles and 4 branches, then assigns seed records to them.
-- Delete these users / change passwords before going live.
-- =============================================================================

with staff(email, full_name, role, branch_id) as (
  values
    ('admin@aepower.pk',          'Imran Khan (CEO)',      'super_admin',        null::smallint),
    ('lhr.manager@aepower.pk',    'Asad Mehmood',          'branch_manager',     1::smallint),
    ('lhr.sales@aepower.pk',      'Hamza Sheikh',          'sales_exec',         1::smallint),
    ('lhr.engineer@aepower.pk',   'Engr. Waqas Anjum',     'engineer',           1::smallint),
    ('lhr.netmeter@aepower.pk',   'Zubair Hassan',         'net_metering_coord', 1::smallint),
    ('lhr.support@aepower.pk',    'Mehwish Akram',         'support_agent',      1::smallint),
    ('isb.manager@aepower.pk',    'Faisal Qureshi',        'branch_manager',     2::smallint),
    ('isb.engineer@aepower.pk',   'Engr. Saad Abbasi',     'engineer',           2::smallint),
    ('grw.manager@aepower.pk',    'Tahir Mahmood Cheema',  'branch_manager',     3::smallint),
    ('grw.sales@aepower.pk',      'Usama Ghuman',          'sales_exec',         3::smallint),
    ('khi.manager@aepower.pk',    'Adnan Siddiqui',        'branch_manager',     4::smallint),
    ('khi.support@aepower.pk',    'Rabia Memon',           'support_agent',      4::smallint)
), ins as (
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change
  )
  select '00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated',
    s.email, extensions.crypt('AEPower@2026', extensions.gen_salt('bf')), now(),
    jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'), 'role', s.role, 'branch_id', s.branch_id),
    jsonb_build_object('full_name', s.full_name), now(), now(), '', '', '', ''
  from staff s
  returning id, email
)
insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select ins.id::text, ins.id, jsonb_build_object('sub', ins.id::text, 'email', ins.email, 'email_verified', true), 'email', now(), now(), now()
from ins;

-- Assign seed records to branch staff
update public.leads l set assigned_to = p.id, created_by = p.id
from public.profiles p
where p.role = 'sales_exec' and p.branch_id = l.branch_id;

update public.leads l set assigned_to = p.id, created_by = p.id
from public.profiles p
where l.assigned_to is null and p.role = 'branch_manager' and p.branch_id = l.branch_id;

update public.site_surveys s set surveyor_id = p.id,
  signed_off_by = case when s.engineering_signoff then p.id end
from public.profiles p
where p.role in ('engineer', 'branch_manager') and p.branch_id = s.branch_id
  and p.id = (select id from public.profiles x where x.branch_id = s.branch_id and x.role in ('engineer', 'branch_manager') order by x.role desc limit 1);

update public.proposals pr set created_by = l.assigned_to from public.leads l where l.id = pr.lead_id;

update public.projects pj set
  engineer_id    = (select id from public.profiles x where x.branch_id = pj.branch_id and x.role in ('engineer', 'branch_manager') order by x.role desc limit 1),
  coordinator_id = (select id from public.profiles x where x.branch_id = pj.branch_id and x.role in ('net_metering_coord', 'branch_manager') order by x.role desc limit 1);

update public.tickets t set
  assigned_to = (select id from public.profiles x where x.branch_id = t.branch_id and x.role in ('engineer', 'support_agent') order by x.role limit 1)
where t.status <> 'open';
