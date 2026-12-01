// Run an ad-hoc SQL query: node --env-file=.env.local scripts/sql.mjs "select 1"
import pg from "pg";
const c = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
await c.connect();
try {
  const r = await c.query(process.argv[2]);
  for (const res of [r].flat()) if (res.rows?.length) console.table(res.rows);
} catch (e) { console.error("ERROR:", e.message); process.exitCode = 1; }
await c.end();
