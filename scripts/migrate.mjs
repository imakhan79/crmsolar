// Applies supabase/migrations/*.sql in order, tracking applied files in public._app_migrations.
// Usage: node --env-file=.env.local scripts/migrate.mjs [--check]
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const client = new pg.Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
await client.connect();

if (process.argv.includes("--check")) {
  const { rows } = await client.query("select current_database() db, version()");
  console.log(rows[0]);
  await client.end();
  process.exit(0);
}

await client.query(
  "create table if not exists public._app_migrations (name text primary key, applied_at timestamptz default now())"
);
await client.query("alter table public._app_migrations enable row level security");
const dir = path.resolve("supabase/migrations");
const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
const { rows } = await client.query("select name from public._app_migrations");
const done = new Set(rows.map((r) => r.name));

for (const f of files) {
  if (done.has(f)) { console.log(`skip  ${f}`); continue; }
  const sql = await readFile(path.join(dir, f), "utf8");
  try {
    await client.query("begin");
    await client.query(sql);
    await client.query("insert into public._app_migrations(name) values ($1)", [f]);
    await client.query("commit");
    console.log(`apply ${f}`);
  } catch (e) {
    await client.query("rollback");
    console.error(`FAIL  ${f}: ${e.message}`);
    if (e.position) console.error("at position", e.position, JSON.stringify(sql.slice(Number(e.position) - 120, Number(e.position) + 60)));
    process.exit(1);
  }
}
await client.end();
