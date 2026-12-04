# AE Power — Solar EPC & Operations CRM

Next.js 16 (App Router, TypeScript, Tailwind v4, shadcn/ui, Recharts) + Supabase (Postgres, Auth, RLS, Storage, Realtime) for **AE Power (aepower.pk)** across Lahore, Islamabad, Gujranwala and Karachi.

## Modules
| Route | Module |
|---|---|
| `/dashboard` | Executive & regional dashboard — branch filter, KPIs, monthly kW, lead funnel, NM bottlenecks, SLA breaches |
| `/dashboard/leads` | Drag-and-drop Kanban + list, 14-digit bill reference, monthly bill, DISCO tagging, realtime |
| `/dashboard/surveys` | Roof type, shadow-free sq ft, azimuth/tilt, DC cable run, earthing, roof photos & SLD uploads, engineering sign-off |
| `/dashboard/proposals` | Bill-based sizing, Tier-1 panels/inverters/batteries, ROI & payback, print-ready quotation |
| `/dashboard/projects` | Installation milestones + 5-step DISCO green-meter workflow with >14-day bottleneck alerts |
| `/dashboard/warranty` | Searchable serial registry with warranty countdowns |
| `/dashboard/support` | Realtime O&M ticketing with live SLA timers and technician assignment |
| `/dashboard/catalog` | Super admin: panels, inverters, batteries and prices |
| `/dashboard/team` | Super admin: add staff logins, roles, branches, activation |

## Roles (enforced by RLS)
`super_admin` (all branches) · `branch_manager` · `sales_exec` · `engineer` · `net_metering_coord` · `support_agent` — all scoped to their branch.

## Security model
Role rules live in the database (`003_hardening.sql`), not only in server actions, because every browser holds the publishable key and a user JWT:
- per-column role checks (engineering sign-off, installation vs net-metering stages, project details)
- proposal pricing recomputed from the catalog; proposals locked once issued; >25% discount needs a branch manager
- accepting a proposal wins the lead and opens the project atomically; won leads cannot be deleted
- SLA deadlines always derived from creation time + priority
- same-branch links for leads, surveys, proposals, projects, tickets and assignees
- staff can sign up at `/signup`; they must confirm their email, and the account stays **inactive** until a super admin assigns a branch and switches it on in Team & Roles (super admins can also create staff there directly)

**Sign-up email setup (Supabase → Authentication):** under URL Configuration set the Site URL to the production URL and add `https://<your-domain>/auth/confirm` (and `http://localhost:3000/auth/confirm` for local work) to Redirect URLs; under Emails configure custom SMTP, because Supabase's built-in mailer only delivers to members of your Supabase team and only a few emails per hour.

**Before go-live:** set `DISABLE_DEMO_LOGIN=1` on Vercel, and delete or re-password the `002_demo_users.sql` accounts.

## Setup
```bash
cp .env.example .env.local    # fill URL, publishable key, DATABASE_URL (session pooler)
npm install
npm run db:migrate            # applies supabase/migrations/*.sql
npm run db:test-rls           # impersonates users to verify branch isolation
npm run db:test-security      # tries known role bypasses + full workflow (rolled back)
npm run dev
```
`002_demo_users.sql` creates demo staff logins (`admin@aepower.pk`, `lhr.sales@aepower.pk`, …). **Rotate or delete them before production.**

> On Windows, build from the path casing git reports (`C:\Users\CZ\CRMSOLAR`), otherwise React may be bundled twice.
