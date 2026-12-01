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
| `/dashboard/team` | Super admin: roles, branches, activation |

## Roles (enforced by RLS)
`super_admin` (all branches) · `branch_manager` · `sales_exec` · `engineer` · `net_metering_coord` · `support_agent` — all scoped to their branch.

## Setup
```bash
cp .env.example .env.local    # fill URL, publishable key, DATABASE_URL (session pooler)
npm install
npm run db:migrate            # applies supabase/migrations/*.sql
npm run db:test-rls           # impersonates users to verify branch isolation
npm run dev
```
`002_demo_users.sql` creates demo staff logins (`admin@aepower.pk`, `lhr.sales@aepower.pk`, …). **Rotate or delete them before production.**

> On Windows, build from the path casing git reports (`C:\Users\CZ\CRMSOLAR`), otherwise React may be bundled twice.
