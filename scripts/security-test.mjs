// Role/permission regression suite: tries known bypasses as demo users, then runs the full
// lead-to-ticket workflow. Usage: npm run db:test-security [-- --apply-003] (dry-runs 003 first).
import pg from "pg";
import { readFile } from "node:fs/promises";

const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, statement_timeout: 20000, connectionTimeoutMillis: 20000 });
await c.connect();
await c.query("begin");
if (process.argv.includes("--apply-003")) await c.query(await readFile("supabase/migrations/003_hardening.sql", "utf8"));
await c.query("savepoint sp");
const U = Object.fromEntries((await c.query("select email, id from profiles")).rows.map((r) => [r.email.split("@")[0], r.id]));
let fails = 0;

async function q(label, u, sql, p = [], expect) {
  let res, ok;
  try {
    await c.query("reset role");
    await c.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: U[u], role: "authenticated" })]);
    await c.query("set local role authenticated");
    const r = await c.query(sql, p);
    res = r.rows[0] ?? {};
    ok = true;
    await c.query("release savepoint sp");
  } catch (e) {
    res = e.message;
    ok = false;
    await c.query("rollback to savepoint sp");
  }
  await c.query("reset role");
  await c.query("savepoint sp");
  const pass = expect === undefined ? true : expect === "deny" ? !ok || res.n === "0" : ok && (typeof expect === "function" ? expect(res) : true);
  if (!pass) fails++;
  console.log(pass ? "PASS" : "FAIL", label.padEnd(44), typeof res === "string" ? res : JSON.stringify(res));
  return typeof res === "string" ? {} : res;
}
const n = (sql) => `with u as (${sql} returning 1) select count(*) n from u`;
const PANEL = "(select id from equipment_catalog where model='Hi-MO 6 LR5-72HTH-585M')";
const INV10 = "(select id from equipment_catalog where model='SUN2000-10KTL-M1')";
const propCols = "lead_id,branch_id,status,tariff_pkr_per_kwh,monthly_units_kwh,system_kw,panel_id,panel_qty,inverter_id,inverter_qty,net_metering_cost_pkr,discount_pkr,subtotal_pkr,total_pkr,annual_generation_kwh,annual_savings_pkr,payback_years,roi_25y_pct";
const propFor = (discount) => `insert into proposals(${propCols}) select l.id,1,'sent',58,1000,0,${PANEL},18,${INV10},1,1,${discount},1,1,1,1,1,1 from leads l where branch_id=1 and stage not in ('closed_won','lost') limit 1`;

console.log("--- bypass attempts (must be denied or neutralised)");
await q("sales signs off engineering", "lhr.sales", n("update site_surveys set engineering_signoff=true where branch_id=1 and not engineering_signoff"), [], "deny");
await q("sales rewrites proposal total", "lhr.sales", n("update proposals set total_pkr=1 where branch_id=1"), [], "deny");
await q("sales forged totals are repriced", "lhr.sales", propFor(0) + " returning total_pkr::int > 1000000 as repriced, system_kw, total_pkr", [], (r) => r.repriced === true);
await q("sales 50% discount", "lhr.sales", propFor(1500000) + " returning id", [], "deny");
await q("manager 50% discount allowed", "lhr.manager", propFor(1500000) + " returning id", [], (r) => !!r.id);
await q("netmeter changes install stage", "lhr.netmeter", n("update projects set installation_stage='panel_mounting' where branch_id=1"), [], "deny");
await q("netmeter changes system_kw", "lhr.netmeter", n("update projects set system_kw=999 where branch_id=1"), [], "deny");
await q("engineer changes NM stage", "lhr.engineer", n("update projects set net_metering_stage='application_submitted' where branch_id=1"), [], "deny");
await q("support pushes SLA deadline", "lhr.support", "update tickets set sla_due_at=now()+interval '1 year' where branch_id=1 returning sla_due_at < now()+interval '4 days' as unchanged", [], (r) => r.unchanged === true);
await q("support future-dates new ticket", "lhr.support", "insert into tickets(branch_id,customer_name,category,created_at) values(1,'x','amc_cleaning',now()+interval '1 year') returning created_at <= now() as fixed", [], (r) => r.fixed === true);
await q("manager edits global catalog price", "lhr.manager", n("update equipment_catalog set unit_price_pkr=1"), [], "deny");
const khiLead = (await c.query("select id from leads where branch_id=4 limit 1")).rows[0].id;
await q("sales survey on KHI lead (known id)", "lhr.sales", "insert into site_surveys(lead_id,branch_id) values($1,1) returning id", [khiLead], "deny");
await q("sales assigns lead to KHI staff", "lhr.sales", n(`update leads set assigned_to='${U["khi.support"]}' where branch_id=1`), [], "deny");
await q("sales drags lead to closed_won", "lhr.sales", n("update leads set stage='closed_won' where branch_id=1 and stage='negotiation'"), [], "deny");
await q("sales edits own email", "lhr.sales", n("update profiles set email='x@evil.com' where id=auth.uid()"), [], "deny");
await q("sales creates project directly", "lhr.sales", "insert into projects(branch_id,customer_name,disco,system_kw) values(1,'x','LESCO',5) returning id", [], "deny");
await q("manager deletes won lead", "lhr.manager", n("delete from leads where stage='closed_won' and branch_id=1"), [], "deny");
await q("sales creates staff via RPC", "lhr.sales", "select public.create_staff('a@b.pk','A','super_admin',null,'password123') id", [], "deny");
await q("support uploads survey file", "lhr.support", "insert into storage.objects(bucket_id,name) values('site-surveys','1/x/y.jpg') returning id", [], "deny");

console.log("--- normal workflow (must work)");
const lead = await q("sales creates lead", "lhr.sales", "insert into leads(branch_id,customer_name,phone,disco,monthly_bill_pkr,assigned_to) values(1,'Audit','0300','LESCO',60000,auth.uid()) returning id", [], (r) => !!r.id);
const sv = await q("sales schedules survey", "lhr.sales", "insert into site_surveys(lead_id,branch_id,scheduled_at,surveyor_id) values($1,1,now(),$2) returning id", [lead.id, U["lhr.engineer"]], (r) => !!r.id);
await q("sales records measurements", "lhr.sales", "update site_surveys set roof_type='rcc_flat',shadow_free_sqft=900,earthing_feasible=true,status='completed' where id=$1 returning status", [sv.id], (r) => r.status === "completed");
await q("engineer signs off (identity forced)", "lhr.engineer", "update site_surveys set engineering_signoff=true, signed_off_by=$2 where id=$1 returning signed_off_by = auth.uid() as me", [sv.id, U["admin"]], (r) => r.me === true);
await q("sales uploads survey file", "lhr.sales", "insert into storage.objects(bucket_id,name) values('site-surveys','1/x/y.jpg') returning id", [], (r) => !!r.id);
const pr = await q("sales creates proposal (DB-priced)", "lhr.sales", `insert into proposals(${propCols}) values($1,1,'sent',58,1034,0,${PANEL},16,${INV10},1,1,50000,0,0,0,0,0,0) returning id, system_kw, subtotal_pkr, total_pkr, payback_years, roi_25y_pct`, [lead.id], (r) => !!r.id);
await q("sales accepts proposal", "lhr.sales", "update proposals set status='accepted' where id=$1 returning status", [pr.id], (r) => r.status === "accepted");
await q("   lead is now closed_won", "lhr.sales", "select stage from leads where id=$1", [lead.id], (r) => r.stage === "closed_won");
await q("   exactly one project", "lhr.sales", "select count(*) n, max(project_no) no from projects where proposal_id=$1", [pr.id], (r) => r.n === "1");
await q("sales cannot un-accept", "lhr.sales", n("update proposals set status='sent' where id=$1"), [pr.id], "deny");
const pj = (await c.query("select id from projects where proposal_id=$1", [pr.id])).rows[0] ?? {};
await q("engineer -> handover + assigns self", "lhr.engineer", "update projects set installation_stage='handover', engineer_id=auth.uid() where id=$1 returning commissioned_at is not null c", [pj.id], (r) => r.c === true);
await q("netmeter -> NM submitted", "lhr.netmeter", "update projects set net_metering_stage='application_submitted' where id=$1 returning net_metering_stage", [pj.id], (r) => !!r.net_metering_stage);
await q("engineer registers serial", "lhr.engineer", "insert into equipment_units(project_id,branch_id,equipment_id,serial_no,warranty_expires_on) select $1,1,id,'AUDIT-SN-9',current_date+3650 from equipment_catalog limit 1 returning serial_no", [pj.id], (r) => !!r.serial_no);
const tk = await q("support opens critical ticket (8h SLA)", "lhr.support", "insert into tickets(branch_id,project_id,customer_name,category,priority) values(1,$1,'Audit','inverter_error','critical') returning id, round(extract(epoch from sla_due_at-created_at)/3600) h", [pj.id], (r) => r.h === "8");
await q("support assigns engineer -> assigned", "lhr.support", "update tickets set assigned_to=$2 where id=$1 returning status", [tk.id, U["lhr.engineer"]], (r) => r.status === "assigned");
await q("support raises priority -> SLA 24h", "lhr.support", "update tickets set priority='high' where id=$1 returning round(extract(epoch from sla_due_at-created_at)/3600) h", [tk.id], (r) => r.h === "24");
await q("engineer resolves", "lhr.engineer", "update tickets set status='resolved' where id=$1 returning resolved_at is not null r", [tk.id], (r) => r.r === true);
await q("manager deletes open lead", "lhr.manager", n("delete from leads where id=(select id from leads where stage='new_inquiry' and branch_id=1 limit 1)"), [], (r) => r.n === "1");
await q("manager edits lead + reassigns", "lhr.manager", "update leads set notes='x', assigned_to=$1 where id=$2 returning id", [U["lhr.sales"], lead.id], (r) => !!r.id);
await q("sales updates own name", "lhr.sales", n("update profiles set full_name='Hamza S.' where id=auth.uid()"), [], (r) => r.n === "1");
await q("admin creates staff via RPC", "admin", "select public.create_staff('audit.new@aepower.pk','Audit New','sales_exec',2::smallint,'TempPass#2026') id", [], (r) => !!r.id);
await q("   new staff active in ISB", "admin", "select role, branch_id, is_active from profiles where email='audit.new@aepower.pk'", [], (r) => r.is_active === true && r.branch_id === 2);
await q("admin edits catalog price", "admin", n("update equipment_catalog set unit_price_pkr=unit_price_pkr where type='battery'"), [], (r) => r.n !== "0");
await q("admin moves project to manager stage", "admin", n("update projects set system_kw=system_kw+0 where branch_id=1"), [], (r) => r.n !== "0");

console.log("--- follow-ups (004)");
const lhrLead = (await c.query("select id from leads where branch_id=1 and stage not in ('closed_won','lost') limit 1")).rows[0].id;
const fuCols = "lead_id,branch_id,kind,due_at,note";
await q("sales follow-up on KHI lead (known id)", "lhr.sales", `insert into follow_ups(${fuCols}) values($1,1,'call',now(),'x') returning id`, [khiLead], "deny");
await q("support agent schedules follow-up", "lhr.support", `insert into follow_ups(${fuCols}) values($1,1,'call',now(),'x') returning id`, [lhrLead], "deny");
await q("sales assigns follow-up to KHI staff", "lhr.sales", `insert into follow_ups(${fuCols},assigned_to) values($1,1,'call',now(),'x',$2) returning id`, [lhrLead, U["khi.support"]], "deny");
const fu = await q("sales schedules (branch from lead)", "lhr.sales", `insert into follow_ups(${fuCols}) values($1,4,'call',now()+interval '1 day','x') returning id, branch_id, assigned_to = auth.uid() as mine`, [lhrLead], (r) => r.branch_id === 1 && r.mine === true);
await q("KHI manager can't see LHR follow-up", "khi.manager", "select count(*) n from follow_ups where id=$1", [fu.id], (r) => r.n === "0");
await q("sales completes (stamp forced)", "lhr.sales", "update follow_ups set done_at='2000-01-01', done_by=$2, outcome='Spoke, sending bill' where id=$1 returning done_at > now()-interval '1 minute' as now_ts, done_by = auth.uid() as me", [fu.id, U["admin"]], (r) => r.now_ts === true && r.me === true);
await q("completed history is frozen", "lhr.manager", "update follow_ups set due_at=now()+interval '9 days', kind='visit', outcome='fixed typo' where id=$1 returning kind, outcome", [fu.id], (r) => r.kind === "call" && r.outcome === "fixed typo");
await q("completed history can't be deleted", "lhr.manager", n("delete from follow_ups where id=$1"), [fu.id], "deny");
const fu2 = await q("sales schedules another", "lhr.sales", `insert into follow_ups(${fuCols}) values($1,1,'whatsapp',now()+interval '2 days','y') returning id`, [lhrLead], (r) => !!r.id);
await q("other sales can't delete it", "lhr.engineer", n("delete from follow_ups where id=$1"), [fu2.id], "deny");
await q("manager deletes open follow-up", "lhr.manager", n("delete from follow_ups where id=$1"), [fu2.id], (r) => r.n === "1");

console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
await c.query("rollback");
await c.end();
