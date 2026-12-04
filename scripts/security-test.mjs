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

console.log("--- brands (005)");
const solarLead = await q("sales creates AE Solar lead", "lhr.sales", "insert into leads(branch_id,customer_name,phone,disco,brand,assigned_to) values(1,'Solar Audit','0300','LESCO','ae_solar',auth.uid()) returning id, brand", [], (r) => r.brand === "ae_solar");
const solarProp = await q("   proposal inherits AE Solar + AES-Q no.", "lhr.sales", `insert into proposals(${propCols},brand) values($1,1,'draft',58,1000,0,${PANEL},16,${INV10},1,0,0,0,0,0,0,0,0,'ae_power') returning id, brand, proposal_no`, [solarLead.id], (r) => r.brand === "ae_solar" && r.proposal_no.startsWith("AES-Q-"));
await q("lead company locked once quoted", "lhr.sales", n("update leads set brand='ae_power' where id=$1"), [solarLead.id], "deny");
void solarProp;

console.log("--- trading (006)");
const INV5 = "(select id from equipment_catalog where model='SUN2000-5KTL-L1')";
await q("support agent creates account", "lhr.support", "insert into accounts(branch_id,name) values(1,'x') returning id", [], "deny");
await q("sales creates KHI account", "lhr.sales", "insert into accounts(branch_id,name) values(4,'x') returning id", [], "deny");
const acc = await q("sales creates dealer account", "lhr.sales", "insert into accounts(branch_id,name,kind) values(1,'Audit Dealer','dealer') returning id, brand, created_by = auth.uid() as mine", [], (r) => r.brand === "ae_solar" && r.mine === true);
await q("KHI manager can't see LHR account", "khi.manager", "select count(*) n from accounts where id=$1", [acc.id], (r) => r.n === "0");
await q("sales moves account to KHI", "lhr.sales", "update accounts set branch_id=4 where id=$1 returning branch_id", [acc.id], (r) => r.branch_id === 1);
const so = await q("sales opens order (branch from account)", "lhr.sales", "insert into sales_orders(account_id,branch_id,status,paid_pkr) values($1,4,'delivered',999) returning id, branch_id, status, paid_pkr::int paid, order_no", [acc.id], (r) => r.branch_id === 1 && r.status === "quotation" && r.paid === 0 && r.order_no.startsWith("AES-SO-"));
await q("KHI manager adds line to LHR order", "khi.manager", `insert into sales_order_items(order_id,branch_id,equipment_id,qty,unit_price_pkr) values($1,4,${INV5},1,1) returning id`, [so.id], "deny");
await q("sales adds priced line", "lhr.sales", `insert into sales_order_items(order_id,branch_id,equipment_id,qty,unit_price_pkr) values($1,0,${INV5},2,300000) returning branch_id`, [so.id], (r) => r.branch_id === 1);
await q("   order total recomputed", "lhr.sales", "select total_pkr::int t from sales_orders where id=$1", [so.id], (r) => r.t === 600000);
await q("sales forges order total", "lhr.sales", "update sales_orders set total_pkr=1 where id=$1 returning total_pkr::int t", [so.id], (r) => r.t === 600000);
await q("sales confirms", "lhr.sales", "update sales_orders set status='confirmed' where id=$1 returning status", [so.id], (r) => r.status === "confirmed");
await q("sales edits line after confirm", "lhr.sales", n("update sales_order_items set unit_price_pkr=1 where order_id=$1"), [so.id], "deny");
await q("sales records stock receipt", "lhr.sales", `insert into stock_movements(branch_id,equipment_id,qty_change,kind) values(1,${INV5},5,'receipt') returning id`, [], "deny");
await q("manager forges a sale movement", "lhr.manager", `insert into stock_movements(branch_id,equipment_id,qty_change,kind) values(1,${INV5},50,'sale') returning id`, [], "deny");
await q("sales dispatches without stock", "lhr.sales", n("update sales_orders set status='dispatched' where id=$1"), [so.id], "deny");
await q("manager receives 3", "lhr.manager", `insert into stock_movements(branch_id,equipment_id,qty_change,kind,note) values(1,${INV5},3,'receipt','GRN-1') returning id`, [], (r) => !!r.id);
await q("manager edits the ledger", "lhr.manager", n(`update stock_movements set qty_change=999 where branch_id=1`), [], "deny");
await q("sales dispatches (stock taken)", "lhr.sales", "update sales_orders set status='dispatched' where id=$1 returning status", [so.id], (r) => r.status === "dispatched");
await q(`   on hand now 1`, "lhr.sales", `select on_hand from stock_levels where branch_id=1 and equipment_id=${INV5}`, [], (r) => r.on_hand === 1);
await q("sales records 2 serials", "lhr.sales", `insert into equipment_units(sales_order_id,branch_id,equipment_id,serial_no,warranty_expires_on) values($1,1,${INV5},'AUD-S-1',current_date+1826),($1,1,${INV5},'AUD-S-2',current_date+1826) returning brand`, [so.id], (r) => r.brand === "ae_solar");
await q("sales records a 3rd serial", "lhr.sales", `insert into equipment_units(sales_order_id,branch_id,equipment_id,serial_no,warranty_expires_on) values($1,1,${INV5},'AUD-S-3',current_date+1826) returning id`, [so.id], "deny");
await q("sales overpays", "lhr.sales", n("update sales_orders set paid_pkr=700000 where id=$1"), [so.id], "deny");
await q("sales takes full payment", "lhr.sales", "update sales_orders set paid_pkr=600000 where id=$1 returning paid_pkr::int p", [so.id], (r) => r.p === 600000);
await q("sales transfers stock via RPC", "lhr.sales", `select public.transfer_stock(${INV5},1::smallint,2::smallint,1) t`, [], "deny");
await q("KHI manager transfers from LHR", "khi.manager", `select public.transfer_stock(${INV5},1::smallint,4::smallint,1) t`, [], "deny");
await q("LHR manager transfers 1 to ISB", "lhr.manager", `select public.transfer_stock(${INV5},1::smallint,2::smallint,1) t`, [], (r) => !!r.t);
await q("manager deletes dispatched order", "lhr.manager", n("delete from sales_orders where id=$1"), [so.id], "deny");
const t2 = await q("support logs ticket by serial (brand)", "lhr.support", "insert into tickets(branch_id,customer_name,category,unit_id) select 1,'Audit Dealer','fusionsolar_alarm',id from equipment_units where serial_no='AUD-S-1' returning brand, ticket_no", [], (r) => r.brand === "ae_solar" && r.ticket_no.startsWith("AES-T-"));
void t2;

console.log("--- lead to account (009)");
const tl = await q("sales creates trade lead", "lhr.sales", "insert into leads(branch_id,customer_name,phone,disco,brand,city,assigned_to) values(1,'Convert Me','0301','LESCO','ae_solar','Lahore',auth.uid()) returning id", [], (r) => !!r.id);
await q("support agent converts lead", "lhr.support", "select public.convert_lead_to_account($1) id", [tl.id], "deny");
await q("KHI manager converts LHR lead", "khi.manager", "select public.convert_lead_to_account($1) id", [tl.id], "deny");
const ca = await q("sales converts lead", "lhr.sales", "select public.convert_lead_to_account($1,'installer','Convert Traders','Mr Convert') id", [tl.id], (r) => !!r.id);
await q("   account copies lead + links back", "lhr.sales", "select name, kind, contact_person, city, brand, branch_id, lead_id = $2 linked, assigned_to = auth.uid() mine from accounts where id=$1", [ca.id, tl.id], (r) => r.name === "Convert Traders" && r.kind === "installer" && r.city === "Lahore" && r.brand === "ae_solar" && r.linked === true && r.mine === true);
await q("   lead is now closed_won", "lhr.sales", "select stage from leads where id=$1", [tl.id], (r) => r.stage === "closed_won");
await q("convert the same lead twice", "lhr.sales", "select public.convert_lead_to_account($1) id", [tl.id], "deny");
await q("manager deletes converted lead", "lhr.manager", n("delete from leads where id=$1"), [tl.id], "deny");
const lost = await q("sales loses a lead", "lhr.sales", "insert into leads(branch_id,customer_name,phone,disco,assigned_to) values(1,'Gone','0302','LESCO',auth.uid()) returning id", [], (r) => !!r.id);
await q("   mark it lost", "lhr.sales", "update leads set stage='lost', lost_reason='price' where id=$1 returning stage", [lost.id], (r) => r.stage === "lost");
await q("convert a lost lead", "lhr.sales", "select public.convert_lead_to_account($1) id", [lost.id], "deny");

console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
await c.query("rollback");
await c.end();
