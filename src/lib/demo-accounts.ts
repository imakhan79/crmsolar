// Demo staff seeded by supabase/migrations/002_demo_users.sql.
// Set DISABLE_DEMO_LOGIN=1 to hide the one-click buttons and reject demo sign-ins.
export const DEMO_ACCOUNTS = [
  { email: "admin@aepower.pk", label: "Super Admin", detail: "CEO · all branches" },
  { email: "lhr.manager@aepower.pk", label: "Branch Manager", detail: "Lahore" },
  { email: "lhr.sales@aepower.pk", label: "Sales Executive", detail: "Lahore" },
  { email: "lhr.engineer@aepower.pk", label: "Engineer", detail: "Lahore" },
  { email: "lhr.netmeter@aepower.pk", label: "Net Metering", detail: "Lahore" },
  { email: "lhr.support@aepower.pk", label: "Support Agent", detail: "Lahore" },
] as const;

// Requires server-only DEMO_PASSWORD; the buttons are hidden when it is unset.
export const demoLoginEnabled = () => !!process.env.DEMO_PASSWORD && process.env.DISABLE_DEMO_LOGIN !== "1";
