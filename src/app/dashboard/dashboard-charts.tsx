"use client";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis, LabelList } from "recharts";

/** Validated categorical slots 1–4 (fixed order: branch id 1→4). Contrast WARN → legend + table view provided. */
const BRANCH_COLORS: Record<string, string> = {
  LHR: "#e02b2d",
  ISB: "#27272a",
  GRW: "#f2a600",
  KHI: "#94979e",
};

const axis = { stroke: "var(--muted-foreground)", fontSize: 12, tickLine: false, axisLine: false } as const;

export function CapacityChart({
  data,
  branches,
}: {
  data: Record<string, string | number>[];
  branches: { code: string; city: string }[];
}) {
  const single = branches.length === 1;
  const total = (row: Record<string, string | number>) => branches.reduce((s, b) => s + Number(row[b.code] ?? 0), 0);
  return (
    <div className="space-y-3">
      <div className="h-72">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 8, left: -12, bottom: 0 }} barCategoryGap="25%">
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="month" {...axis} />
            <YAxis {...axis} width={48} />
            <Tooltip
              cursor={{ fill: "var(--muted)", opacity: 0.6 }}
              contentStyle={{ borderRadius: 8, border: "1px solid var(--border)", fontSize: 12 }}
              formatter={(v, name) => [`${v} kW`, branches.find((b) => b.code === name)?.city ?? name]}
            />
            {!single && (
              <Legend
                iconType="circle"
                iconSize={8}
                formatter={(v) => <span className="text-xs text-foreground">{branches.find((b) => b.code === v)?.city}</span>}
              />
            )}
            {branches.map((b, i) => (
              <Bar
                key={b.code}
                dataKey={b.code}
                stackId="kw"
                fill={single ? "var(--chart-1)" : BRANCH_COLORS[b.code]}
                stroke="var(--card)"
                strokeWidth={2}
                radius={i === branches.length - 1 ? [4, 4, 0, 0] : 0}
                maxBarSize={36}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-muted-foreground">View as table</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-xs tabular-nums">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="py-1 pr-3 font-medium">Month</th>
                {branches.map((b) => (
                  <th key={b.code} className="py-1 pr-3 text-right font-medium">{b.city}</th>
                ))}
                {!single && <th className="py-1 text-right font-medium">Total</th>}
              </tr>
            </thead>
            <tbody>
              {data.map((row) => (
                <tr key={String(row.month)} className="border-t">
                  <td className="py-1 pr-3">{row.month}</td>
                  {branches.map((b) => (
                    <td key={b.code} className="py-1 pr-3 text-right">{Number(row[b.code]) || "—"}</td>
                  ))}
                  {!single && <td className="py-1 text-right font-medium">{total(row) || "—"}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

export function FunnelChart({ data }: { data: { stage: string; count: number }[] }) {
  const top = data[0]?.count || 1;
  const rows = data.map((d) => ({ ...d, label: `${d.count} · ${Math.round((d.count / top) * 100)}%` }));
  return (
    <div className="h-72">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 72, left: 8, bottom: 0 }} barCategoryGap="22%">
          <XAxis type="number" hide domain={[0, top]} />
          <YAxis type="category" dataKey="stage" {...axis} width={140} />
          <Tooltip
            cursor={{ fill: "var(--muted)", opacity: 0.6 }}
            contentStyle={{ borderRadius: 8, border: "1px solid var(--border)", fontSize: 12 }}
            formatter={(v) => [`${v} leads`, "Reached stage"]}
          />
          <Bar dataKey="count" fill="var(--chart-1)" radius={[0, 4, 4, 0]} maxBarSize={28}>
            <LabelList dataKey="label" position="right" className="fill-foreground text-xs tabular-nums" />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
