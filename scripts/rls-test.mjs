// Verifies branch-scoped RLS by impersonating users. node --env-file=.env.local scripts/rls-test.mjs
import pg from "pg";
const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
const users = (await c.query("select id, email, role, branch_id from profiles order by email")).rows;
async function as(email, sql) {
  const u = users.find((x) => x.email === email);
  await c.query("begin");
  try {
    await c.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: u.id, role: "authenticated" })]);
    await c.query("set local role authenticated");
    return (await c.query(sql)).rows;
  } catch (e) { return [{ error: e.message }]; }
  finally { await c.query("rollback"); }
}
const q = "select (select count(*) from leads) leads, (select count(distinct branch_id) from leads) branches, (select count(*) from tickets) tickets, (select count(*) from profiles) profiles";
for (const e of ["admin@aepower.pk", "lhr.sales@aepower.pk", "khi.support@aepower.pk"]) console.log(e, (await as(e, q))[0]);
console.log("lhr.sales insert KHI lead ->", (await as("lhr.sales@aepower.pk", "insert into leads(branch_id,customer_name,phone,disco) values (4,'x','1','K-Electric') returning id"))[0]);
console.log("lhr.sales escalate own role ->", (await as("lhr.sales@aepower.pk", "update profiles set role='super_admin' where id=auth.uid() returning role"))[0]);
console.log("khi.support update LHR ticket ->", (await as("khi.support@aepower.pk", "with u as (update tickets set status='closed' where branch_id=1 returning 1) select count(*) n from u"))[0]);
console.log("anon leads ->", await (async()=>{await c.query("begin");await c.query("set local role anon");try{return (await c.query("select count(*) from leads")).rows[0]}catch(e){return e.message}finally{await c.query("rollback")}})());
await c.end();
